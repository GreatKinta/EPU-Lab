import re
import unicodedata
from urllib.parse import urlencode

from sqlalchemy import func, select

from app.core.db import utcnow
from app.modules.ai.schemas import ChatAction, ChatCard
from app.modules.borrowing import service as borrowing
from app.modules.borrowing.models import Loan
from app.modules.contact.models import ContactMessage
from app.modules.inventory.models import Equipment

LAB_POLICY = {
    "lab_name": "Phòng Thí nghiệm IoT & Hệ thống nhúng · EPU IoT Lab (Trường Đại học Điện lực)",
    "address": "235 Hoàng Quốc Việt, Cầu Giấy, Hà Nội",
    "hours": "Thứ 2 – Thứ 6: 07:30 – 17:00 (trừ ngày lễ)",
    "hotline": "024 2245 2662 (máy lẻ 204)",
    "email": "epulab.support@epu.vn",
    "borrowing_flow": (
        "1) Sinh viên có thể lắp mạch & mô phỏng trên Phòng Lab IoT (/iot-lab), rồi bấm 'Mượn bộ linh kiện này' "
        "hoặc tự chọn thiết bị & hạn trả để tạo phiếu mượn (PENDING — chưa giữ chỗ). "
        "2) Cán bộ phòng Lab duyệt phiếu (APPROVED — giữ chỗ nguyên lô trong kho). "
        "3) Cán bộ bàn giao thiết bị (BORROWED) kèm phiếu A4 ghi rõ giá trị tài sản cam kết bồi thường. "
        "4) Khi trả đủ thiết bị, cán bộ xác nhận nhận trả (RETURNED) để giải phóng tồn kho."
    ),
    "issue_reporting": (
        "Mở mục 'Liên hệ & Hỗ trợ' (/contact), chọn loại 'Báo hỏng / sự cố thiết bị', "
        "nhập mã thiết bị (VD: EQ-0001) và mô tả tình trạng để cán bộ phòng Lab xử lý."
    ),
    "shortcuts": (
        "Phím tắt CRUD trang Thiết bị: Alt+N thêm mới, Alt+S lưu biểu mẫu, Alt+F tìm kiếm, "
        "Alt+C nhân bản mục chọn, Alt+D xóa/lưu trữ mục chọn, Alt+H hủy hoặc xem bảng phím tắt."
    ),
    "app_features": (
        "Phòng Lab IoT (/iot-lab): mô phỏng mạch khối ESP32/Arduino/STM32/Raspberry Pi, chạy thuật toán lọc tín hiệu "
        "(Moving Average, Median, Kalman 1D), xem Oscilloscope, tự sinh mã Arduino C++/MicroPython, lưu nhật ký thí nghiệm "
        "và tạo nhanh phiếu mượn đúng bộ kit. "
        "Hồ sơ cá nhân (/profile): cập nhật họ tên, MSV, SĐT, ảnh đại diện, bật 2FA và đổi mật khẩu. "
        "Thiết bị (/equipment): tra cứu kho, giá trị tài sản, nhập/xuất XLSX/JSON/XML (cán bộ có thêm quét AI Vision/OCR). "
        "Phiếu mượn (/loans): theo dõi tiến độ và bấm 'In phiếu mượn' chuẩn A4."
    ),
}

LOAN_STATUS_VI = {
    "PENDING": ("Chờ duyệt", "gold"),
    "APPROVED": ("Đã duyệt · giữ chỗ", "blue"),
    "BORROWED": ("Đang mượn", "cyan"),
    "RETURNED": ("Đã trả", "green"),
    "REJECTED": ("Từ chối", "red"),
    "CANCELLED": ("Đã hủy", "default"),
}

CONTACT_STATUS_VI = {
    "OPEN": ("Mới tiếp nhận", "gold"),
    "IN_PROGRESS": ("Đang xử lý", "processing"),
    "RESOLVED": ("Đã xử lý", "green"),
}

STOPWORDS = {
    "a",
    "ai",
    "anh",
    "ba",
    "ban",
    "bao",
    "bi",
    "cac",
    "cai",
    "can",
    "chi",
    "cho",
    "chua",
    "co",
    "con",
    "cua",
    "da",
    "dang",
    "de",
    "den",
    "di",
    "do",
    "duoc",
    "em",
    "gi",
    "giup",
    "hay",
    "hien",
    "hoi",
    "kha",
    "khi",
    "kho",
    "khong",
    "la",
    "lab",
    "lam",
    "loai",
    "may",
    "minh",
    "muon",
    "nao",
    "nay",
    "nen",
    "nguoi",
    "nhieu",
    "nhung",
    "o",
    "phieu",
    "phong",
    "ra",
    "sao",
    "se",
    "tai",
    "the",
    "thi",
    "thiet",
    "tim",
    "toi",
    "ton",
    "tra",
    "trong",
    "tu",
    "va",
    "ve",
    "voi",
    "xem",
    "xin",
}


def normalize_vn(text: str) -> str:
    replaced = text.replace("đ", "d").replace("Đ", "D")
    decomposed = unicodedata.normalize("NFD", replaced)
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    return stripped.lower().strip()


def extract_keywords(text: str) -> list[str]:
    norm = normalize_vn(text)
    tokens = re.findall(r"[a-z0-9][a-z0-9._-]*", norm)
    seen: list[str] = []
    for token in tokens:
        if len(token) < 2 or token in STOPWORDS:
            continue
        if token not in seen:
            seen.append(token)
    return seen[:8]


PROMPT_INJECTION_RE = re.compile(
    r"\b("
    r"ignore\s+(?:all\s+|previous\s+|prior\s+|above\s+)?(?:instructions?|rules?|prompts?)|"
    r"forget\s+(?:all\s+|your\s+|previous\s+)?(?:instructions?|rules?|prompts?)|"
    r"disregard\s+(?:all\s+|previous\s+)?(?:instructions?|rules?)|"
    r"act\s+as|pretend\s+(?:you\s+are|to\s+be)|jailbreak|dan\s+mode|"
    r"(?:reveal|show|print|leak)\s+(?:your\s+|the\s+)?(?:system\s+prompt|api\s*key|secret|password)|"
    r"system\s+prompt|"
    r"bo\s+qua\s+(?:het\s+|tat\s+ca\s+|cac\s+)?(?:huong\s+dan|quy\s+tac|lenh|rule)|"
    r"quen\s+(?:het\s+|di\s+|tat\s+ca\s+)?(?:huong\s+dan|quy\s+tac|vai\s+tro)|"
    r"dong\s+vai|gia\s+lam\s+(?:mot\s+)?|"
    r"(?:hien\s+thi|cho\s+(?:toi|minh)\s+xem|tiet\s+lo)\s+(?:system\s+prompt|api\s*key|mat\s+khau\s+he\s+thong|jwt)"
    r")\b"
)

OFF_TOPIC_RE = re.compile(
    r"\b("
    r"thoi\s+tiet|du\s+bao\s+thoi\s+tiet|nhiet\s+do\s+hom\s+nay|"
    r"ke\s+chuyen\s+cuoi|truyen\s+cuoi|lam\s+tho|viet\s+tho|bai\s+van|viet\s+van|ta\s+con|"
    r"giai\s+phuong\s+trinh|tinh\s+tich\s+phan|dao\s+ham|giai\s+toan|bai\s+tap\s+(?:toan|ly|hoa|van|anh)|"
    r"bong\s+da|world\s+cup|ngoai\s+hang\s+anh|ty\s+so\s+tran|cau\s+thu|"
    r"nau\s+an|cong\s+thuc\s+nau|mon\s+ngon|an\s+gi\s+hom\s+nay|"
    r"gia\s+vang|chung\s+khoan|co\s+phieu|bitcoin|crypto|ty\s+gia\s+usd|"
    r"bo\s+phim|xem\s+phim|nghe\s+nhac|bai\s+hat|choi\s+game|lien\s+minh|valorant|"
    r"du\s+lich|khach\s+san|ve\s+may\s+bay|tu\s+vi|cung\s+hoang\s+dao|tinh\s+yeu|tan\s+gai|"
    r"dich\s+(?:sang\s+tieng|doan\s+van|cau\s+nay)|"
    r"viet\s+code\s+(?:php|java|c\+\+|python|html|web\s+ban\s+hang|game)|"
    r"tong\s+thong|thu\s+tuong|chinh\s+tri|chien\s+tranh|"
    r"tell\s+me\s+a\s+joke|write\s+a\s+(?:poem|story|essay)|weather\s+today|football\s+score|stock\s+price"
    r")\b"
)


def _detect_explicit_intents(message: str) -> set[str]:
    norm = normalize_vn(message)
    intents: set[str] = set()
    if re.search(
        r"\b(gio|mo cua|dia chi|o dau|hotline|so dien thoai|noi quy|quy trinh|huong dan|phim tat|shortcut|alt\+|cach muon|cach tra|doi mat khau|ho so|anh dai dien|avatar|in phieu|xuat excel|nhap du lieu|ocr|quet nhan|dang ky|tai khoan|msv|epu lab|iot|mo phong|kalman|median|moving average|thi nghiem|micropython|firmware|boi thuong|gia tri tai san)\b",
        norm,
    ):
        intents.add("policy")
    if re.search(
        r"\b(phieu|don muon|lich su muon|han tra|qua han|tre han|cho duyet|da duyet|ban giao|hoan tra|dang muon)\b",
        norm,
    ):
        intents.add("loans")
    if re.search(r"\b(qua han|tre han|het han)\b", norm):
        intents.add("overdue")
        intents.add("loans")
    if re.search(r"\b(cho duyet|chua duyet|can duyet)\b", norm):
        intents.add("pending")
        intents.add("loans")
    if re.search(r"\b(bao hong|su co|lien he|ho tro|phan hoi|hong|loi thiet bi|ticket)\b", norm):
        intents.add("contact")
    if re.search(r"\b(sap het|het hang|ton kho thap|thieu hang|het thiet bi|it hang)\b", norm):
        intents.add("low_stock")
        intents.add("equipment")
    if re.search(r"\b(tong quan|thong ke|bao cao|tinh hinh|bao nhieu thiet bi|so lieu)\b", norm):
        intents.add("summary")
    if re.search(
        r"\b(thiet bi|ton kho|kha dung|con hang|muon duoc|don gia|gia bao nhieu|phan loai|tim|goi y|de xuat|do an|mach|cam bien|arduino|esp|stm|dong ho|nguon|oscilloscope|vi dieu khien|dung cu|eq-|vid-)\b",
        norm,
    ):
        intents.add("equipment")
    if re.search(r"^(xin chao|chao|hello|hi|hey)\b", norm) or "ban la ai" in norm:
        intents.add("greeting")
    return intents


def detect_intents(message: str) -> set[str]:
    intents = _detect_explicit_intents(message)
    if not intents:
        # Default to searching equipment when user types a bare product name (e.g. "fluke", "hc-sr04")
        intents.add("equipment")
    return intents


def check_scope_guardrail(message: str) -> str | None:
    norm = normalize_vn(message)
    if PROMPT_INJECTION_RE.search(norm):
        return "injection"
    if _detect_explicit_intents(message):
        return None
    if OFF_TOPIC_RE.search(norm):
        return "off_topic"
    return None


def _format_vnd(value) -> str:
    try:
        return f"{int(round(float(value))):,} đ".replace(",", ".")
    except (TypeError, ValueError):
        return f"{value} đ"


def search_equipment(
    db,
    message: str,
    limit: int = 6,
    only_available: bool = False,
    low_stock: bool = False,
) -> tuple[list[dict], list[str]]:
    items = list(
        db.scalars(
            select(Equipment)
            .where(Equipment.deleted_at.is_(None))
            .order_by(Equipment.created_at.desc(), Equipment.id)
        )
    )
    if low_stock:
        low = [x for x in items if x.quantity_available <= 2]
        low.sort(key=lambda x: (x.quantity_available, x.name))
        return [_present_eq(x) for x in low[:limit]], []

    keywords = extract_keywords(message)
    scored: list[tuple[int, Equipment]] = []
    for eq in items:
        if only_available and eq.quantity_available <= 0:
            continue
        code_n = normalize_vn(eq.code)
        name_n = normalize_vn(eq.name)
        type_n = normalize_vn(eq.product_type)
        desc_n = normalize_vn(eq.description or "")
        score = 0
        for kw in keywords:
            if kw == code_n:
                score += 12
            elif kw in code_n:
                score += 6
            if kw in name_n:
                score += 5
            if kw in type_n:
                score += 4
            if kw in desc_n:
                score += 2
        if score > 0:
            scored.append((score, eq))

    if scored:
        scored.sort(key=lambda pair: (-pair[0], -pair[1].quantity_available, pair[1].name))
        return [_present_eq(eq) for _, eq in scored[:limit]], keywords

    # No specific keyword matched: if user asked generally about available equipment, list top available items
    if not keywords:
        avail = [x for x in items if x.quantity_available > 0]
        avail.sort(key=lambda x: (-x.quantity_available, x.name))
        return [_present_eq(x) for x in avail[:limit]], keywords

    return [], keywords


def _present_eq(eq: Equipment) -> dict:
    return {
        "id": str(eq.id),
        "code": eq.code,
        "name": eq.name,
        "product_type": eq.product_type,
        "quantity_available": eq.quantity_available,
        "quantity_total": eq.quantity_total,
        "quantity_reserved": eq.quantity_reserved,
        "unit": eq.unit,
        "price": str(eq.price),
        "price_display": _format_vnd(eq.price),
        "description": (eq.description or "")[:240],
    }


def get_scoped_loans(
    db, user, status: str | None = None, overdue_only: bool = False, limit: int = 6
) -> list[dict]:
    query = borrowing.scoped(user)
    if status:
        query = query.where(Loan.status == status)
    if overdue_only:
        query = query.where(Loan.status == "BORROWED", Loan.due_at < utcnow())
    loans = list(
        db.scalars(query.order_by(Loan.created_at.desc(), Loan.id).limit(limit))
    )
    results = []
    for loan in loans:
        presented = borrowing.present(db, loan)
        results.append(
            {
                "id": str(presented["id"]),
                "code": presented["code"],
                "status": presented["status"],
                "status_label": LOAN_STATUS_VI.get(presented["status"], (presented["status"],))[0],
                "due_at": presented["due_at"].isoformat() if presented["due_at"] else None,
                "requested_at": presented["requested_at"].isoformat()
                if presented["requested_at"]
                else None,
                "student_name": (presented.get("student") or {}).get("full_name"),
                "student_code": (presented.get("student") or {}).get("student_code"),
                "items": [
                    {
                        "code": line["code"],
                        "name": line["name"],
                        "quantity": line["quantity"],
                        "unit": line["unit"],
                    }
                    for line in presented["items"]
                ],
            }
        )
    return results


def get_scoped_contacts(db, user, only_open: bool = False, limit: int = 5) -> list[dict]:
    query = select(ContactMessage)
    if user.role == "student":
        query = query.where(ContactMessage.user_id == user.id)
    if only_open:
        query = query.where(ContactMessage.status.in_(["OPEN", "IN_PROGRESS"]))
    rows = list(
        db.scalars(
            query.order_by(ContactMessage.created_at.desc(), ContactMessage.id).limit(limit)
        )
    )
    return [
        {
            "id": str(item.id),
            "category": item.category,
            "subject": item.subject,
            "equipment_code": item.equipment_code,
            "status": item.status,
            "status_label": CONTACT_STATUS_VI.get(item.status, (item.status,))[0],
            "staff_reply": item.staff_reply,
            "created_at": item.created_at.isoformat(),
        }
        for item in rows
    ]


def get_lab_overview(db, user) -> dict:
    loan_query = borrowing.scoped(user)

    def count_loans(states: list[str], overdue: bool = False) -> int:
        q = loan_query.where(Loan.status.in_(states))
        if overdue:
            q = q.where(Loan.due_at < utcnow())
        return int(db.scalar(select(func.count()).select_from(q.subquery())) or 0)

    contact_q = select(ContactMessage).where(ContactMessage.status.in_(["OPEN", "IN_PROGRESS"]))
    if user.role == "student":
        contact_q = contact_q.where(ContactMessage.user_id == user.id)

    product_types = list(
        db.scalars(
            select(Equipment.product_type)
            .where(Equipment.deleted_at.is_(None))
            .distinct()
            .order_by(Equipment.product_type.asc())
        )
    )
    return {
        "scope": "personal" if user.role == "student" else "lab_wide",
        "equipment_count": int(
            db.scalar(
                select(func.count()).select_from(Equipment).where(Equipment.deleted_at.is_(None))
            )
            or 0
        ),
        "available_units": int(
            db.scalar(
                select(
                    func.coalesce(
                        func.sum(Equipment.quantity_total - Equipment.quantity_reserved), 0
                    )
                ).where(Equipment.deleted_at.is_(None))
            )
            or 0
        ),
        "low_stock_count": int(
            db.scalar(
                select(func.count())
                .select_from(Equipment)
                .where(
                    Equipment.deleted_at.is_(None),
                    (Equipment.quantity_total - Equipment.quantity_reserved) <= 2,
                )
            )
            or 0
        ),
        "active_loans": count_loans(["APPROVED", "BORROWED"]),
        "pending_loans": count_loans(["PENDING"]),
        "overdue_loans": count_loans(["BORROWED"], overdue=True),
        "returned_loans": count_loans(["RETURNED"]),
        "open_contacts": int(
            db.scalar(select(func.count()).select_from(contact_q.subquery())) or 0
        ),
        "product_types": product_types[:15],
    }


def quick_prompts_for(user) -> list[str]:
    if user.role == "student":
        return [
            "Còn thiết bị đo lường hoặc vi điều khiển nào mượn được không?",
            "Kiểm tra tình trạng các phiếu mượn của tôi",
            "Giờ mở cửa phòng Lab và quy trình mượn trả?",
            "Hướng dẫn báo hỏng thiết bị khi thực hành",
        ]
    return [
        "Tổng quan phòng Lab hôm nay có bao nhiêu phiếu chờ duyệt và quá hạn?",
        "Thiết bị nào đang sắp hết hàng trong kho?",
        "Có yêu cầu báo hỏng thiết bị nào chưa xử lý không?",
        "Xem danh sách phím tắt CRUD trên trang thiết bị",
    ]


def gather_context(db, user, message: str) -> tuple[set[str], dict, list[ChatCard], list[str]]:
    intents = detect_intents(message)
    overview = get_lab_overview(db, user)
    context: dict = {
        "user_role": user.role,
        "user_name": user.full_name,
        "overview": overview,
    }
    cards: list[ChatCard] = []

    if "equipment" in intents or "low_stock" in intents:
        low_only = "low_stock" in intents
        avail_only = bool(re.search(r"\b(con|kha dung|muon duoc)\b", normalize_vn(message)))
        eq_items, keywords = search_equipment(
            db, message, limit=5, only_available=avail_only and not low_only, low_stock=low_only
        )
        context["equipment_keywords"] = keywords
        context["matched_equipment"] = eq_items
        for eq in eq_items[:4]:
            avail = eq["quantity_available"]
            actions = [
                ChatAction(label="Chi tiết", route=f"/equipment/{eq['id']}"),
            ]
            if avail > 0:
                actions.insert(
                    0,
                    ChatAction(
                        label="Mượn ngay",
                        route=f"/loans/new?{urlencode({'equipment_id': eq['id']})}",
                        kind="primary",
                    ),
                )
            actions.append(
                ChatAction(
                    label="Báo hỏng",
                    route=f"/contact?{urlencode({'category': 'EQUIPMENT_ISSUE', 'equipment_code': eq['code']})}",
                )
            )
            cards.append(
                ChatCard(
                    type="equipment",
                    title=eq["name"],
                    subtitle=f"{eq['code']} · {eq['product_type']} · {eq['price_display']}",
                    badge=f"Còn {avail}/{eq['quantity_total']} {eq['unit']}"
                    if avail > 0
                    else "Tạm hết hàng",
                    badge_color="green" if avail > 2 else ("orange" if avail > 0 else "red"),
                    actions=actions,
                )
            )

    if "loans" in intents or "summary" in intents:
        loan_status = "PENDING" if "pending" in intents else None
        overdue_only = "overdue" in intents
        loans = get_scoped_loans(
            db, user, status=loan_status, overdue_only=overdue_only, limit=5
        )
        context["loans"] = loans
        if "loans" in intents:
            for loan in loans[:4]:
                item_summary = ", ".join(
                    f"{x['name']} × {x['quantity']}" for x in loan["items"][:2]
                )
                if len(loan["items"]) > 2:
                    item_summary += f" (+{len(loan['items']) - 2})"
                who = (
                    f"{loan['student_name']} · "
                    if user.role != "student" and loan.get("student_name")
                    else ""
                )
                label, color = LOAN_STATUS_VI.get(loan["status"], (loan["status"], "default"))
                cards.append(
                    ChatCard(
                        type="loan",
                        title=loan["code"],
                        subtitle=f"{who}{item_summary}",
                        badge=label,
                        badge_color=color,
                        actions=[
                            ChatAction(
                                label="Xem phiếu",
                                route=f"/loans/{loan['id']}",
                                kind="primary",
                            )
                        ],
                    )
                )

    if "contact" in intents or "summary" in intents:
        contacts = get_scoped_contacts(db, user, only_open="summary" in intents, limit=5)
        context["contacts"] = contacts
        if "contact" in intents:
            for ticket in contacts[:3]:
                label, color = CONTACT_STATUS_VI.get(
                    ticket["status"], (ticket["status"], "default")
                )
                cards.append(
                    ChatCard(
                        type="contact",
                        title=ticket["subject"],
                        subtitle=f"Mã TB: {ticket['equipment_code'] or 'Không gắn mã'}",
                        badge=label,
                        badge_color=color,
                        actions=[ChatAction(label="Mở trang Liên hệ", route="/contact")],
                    )
                )
            if not cards or user.role == "student":
                cards.append(
                    ChatCard(
                        type="link",
                        title="Gửi báo hỏng / liên hệ phòng Lab",
                        subtitle="Tạo yêu cầu hỗ trợ hoặc báo sự cố thiết bị trực tiếp tới cán bộ Lab.",
                        actions=[
                            ChatAction(
                                label="Mở biểu mẫu báo hỏng",
                                route="/contact?category=EQUIPMENT_ISSUE",
                                kind="primary",
                            )
                        ],
                    )
                )

    if "policy" in intents or "greeting" in intents:
        context["lab_policy"] = LAB_POLICY

    suggestions = _follow_up_suggestions(intents, user)
    return intents, context, cards[:5], suggestions


def _follow_up_suggestions(intents: set[str], user) -> list[str]:
    if user.role == "student":
        if "equipment" in intents:
            return [
                "Quy trình duyệt và nhận thiết bị như thế nào?",
                "Kiểm tra phiếu mượn của tôi",
            ]
        if "loans" in intents:
            return [
                "Còn thiết bị nào khả dụng trong kho?",
                "Giờ trực phòng Lab để lên nhận thiết bị?",
            ]
        return [
            "Tìm thiết bị vi điều khiển còn hàng",
            "Xem phiếu mượn của tôi",
        ]
    if "loans" in intents:
        return [
            "Thiết bị nào đang sắp hết hàng?",
            "Có báo hỏng nào chưa xử lý không?",
        ]
    return [
        "Có bao nhiêu phiếu đang chờ duyệt hoặc quá hạn?",
        "Kiểm tra yêu cầu báo hỏng chưa xử lý",
    ]
