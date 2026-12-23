"""Idempotent realistic scale seeder (360+ accounts, loans, and genuine E2EE chat/image/video).

Development-only script demonstrating university-scale operation (360+ accounts) and
Zero-Knowledge E2EE (Web Crypto compatible ECDH P-256 + HKDF-SHA256 + AES-256-GCM).
Never overwrites existing account passwords or existing user E2EE keys.
"""

import argparse
import random
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path
from uuid import UUID

from sqlalchemy import func, select

from app.core.config import get_settings
from app.core.db import SessionLocal, utcnow
from app.core.security import password_hash
from app.modules.borrowing.models import Loan, LoanItem
from app.modules.e2ee.crypto_compat import (
    IdentityBundle,
    derive_conversation_key,
    encrypt_message_and_media,
    generate_identity_bundle,
    unlock_private_key_vault,
)
from app.modules.e2ee.models import E2eeConversation, E2eeMedia, E2eeMessage, E2eeUserKey
from app.modules.e2ee.storage import save_encrypted_blob
from app.modules.identity.models import User
from app.modules.inventory.models import Equipment

ASSETS_DIR = Path(__file__).resolve().parent / "assets"

SURNAMES = [
    "Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Huỳnh", "Phan", "Vũ", "Võ", "Đặng",
    "Bùi", "Đỗ", "Hồ", "Ngô", "Dương", "Lý", "Đinh", "Trịnh", "Đào", "Mai",
]
MIDDLE_NAMES = [
    "Văn", "Thị", "Minh", "Hoàng", "Đức", "Ngọc", "Quang", "Thu", "Hải", "Thanh",
    "Gia", "Bảo", "Tuấn", "Khánh", "Phương", "Anh", "Xuân", "Nhật", "Trung", "Thảo",
]
GIVEN_NAMES = [
    "An", "Bình", "Chi", "Dũng", "Duy", "Giang", "Hà", "Hải", "Hiếu", "Hùng",
    "Hương", "Huy", "Khanh", "Khoa", "Khôi", "Lan", "Linh", "Long", "Mai", "Nam",
    "Nga", "Nghĩa", "Ngọc", "Nhi", "Phong", "Phúc", "Quân", "Quỳnh", "Sơn", "Tâm",
    "Tân", "Thảo", "Thành", "Thịnh", "Trang", "Trí", "Trung", "Tú", "Tuấn", "Vy",
]

SAMPLE_LAB_DIALOGS = [
    (
        "Chào bạn, nhóm mình đăng ký mượn bộ ESP32-S3 với cảm biến nhiệt độ chiều nay ở phòng Lab 302 nhé.",
        "Ok bạn, mình đã tạo phiếu mượn trên hệ thống rồi. Lát nhận thiết bị xong mình gửi ảnh kiểm tra chân cắm qua kênh E2EE này.",
        "Nhớ kiểm tra cáp USB-C truyền dữ liệu nhé, hôm trước nhóm mình bị nhầm dây chỉ sạc.",
        "Chuẩn rồi, cảm ơn bạn! Mình vừa test kết nối Serial 115200 chạy ổn định.",
    ),
    (
        "Thầy/cô ơi cho em hỏi lịch trực phòng Lab chiều thứ 5 để nhóm em đo sóng PWM bằng máy Rigol ạ.",
        "Phòng Lab mở cửa từ 13h30 đến 17h00 nhé em. Nhóm em nhớ tạo phiếu mượn trước trên EPU Lab để cán bộ giữ máy.",
        "Dạ vâng em đã đặt trước trên hệ thống rồi ạ. Lát đo xong em gửi kết quả ảnh và báo cáo qua đây để đảm bảo riêng tư dữ liệu nhóm.",
        "Tốt lắm em, toàn bộ trao đổi ở đây đều mã hóa đầu-cuối nên dữ liệu thực hành của nhóm được bảo vệ an toàn.",
    ),
    (
        "Mình vừa gửi ảnh sơ đồ mạch STM32 với mã nguồn test cảm biến siêu âm cho đề tài môn Web An toàn.",
        "Mình nhận được rồi, giải mã trên trình duyệt mượt luôn! Thử kiểm tra mã an toàn Safety Number trùng khớp 100%.",
        "Đúng rồi, Admin có chạy SELECT * FROM e2ee_messages cũng chỉ thấy chuỗi Base64 AES-256-GCM thôi.",
        "Tuyệt vời, tối nay nhóm mình tổng hợp thêm phần đối chiếu Điều 12 & Điều 23 Luật 91/2025/QH15 nữa là chuẩn bài bảo vệ!",
    ),
    (
        "Bạn ơi máy hiện sóng bàn số 2 đang có đầu đo x10 sẵn không?",
        "Có sẵn 2 que đo x10 kèm hộp phụ kiện bạn ạ. Lúc trả nhớ cuộn gọn dây để cán bộ kiểm kho nhanh nhé.",
        "Ok mình cảm ơn nhiều!",
    ),
]


def _canonical_pair(u1: UUID, u2: UUID) -> tuple[UUID, UUID]:
    return (u1, u2) if str(u1) < str(u2) else (u2, u1)


def _make_vietnamese_name(idx: int) -> str:
    s = SURNAMES[idx % len(SURNAMES)]
    m = MIDDLE_NAMES[(idx // len(SURNAMES) + idx * 3) % len(MIDDLE_NAMES)]
    g = GIVEN_NAMES[(idx * 7 + idx // 11) % len(GIVEN_NAMES)]
    return f"{s} {m} {g}"


def _build_scale_user_specs(total_users: int) -> list[dict]:
    specs: list[dict] = []
    staff_count = max(12, int(total_users * 0.05))
    admin_count = 2
    student_count = max(1, total_users - staff_count - admin_count)

    for i in range(1, admin_count + 1):
        specs.append(
            {
                "email": f"sec.admin{i:02d}@epu.vn",
                "full_name": f"Quản trị an ninh {i:02d} ({_make_vietnamese_name(900 + i)})",
                "role": "admin",
                "student_code": None,
                "phone": f"0981000{i:03d}",
            }
        )

    for i in range(1, staff_count + 1):
        specs.append(
            {
                "email": f"lab.staff{i:02d}@epu.vn",
                "full_name": f"GV. {_make_vietnamese_name(500 + i)}",
                "role": "staff",
                "student_code": None,
                "phone": f"0972100{i:03d}",
            }
        )

    for i in range(1, student_count + 1):
        cohort = "2281031" if i <= student_count // 2 else "2381031"
        seq = i if i <= student_count // 2 else (i - student_count // 2)
        prefix = "09" if i % 2 == 0 else "03"
        specs.append(
            {
                "email": f"sv{i:03d}@epu.vn",
                "full_name": _make_vietnamese_name(i),
                "role": "student",
                "student_code": f"{cohort}{seq:04d}",
                "phone": f"{prefix}{10000000 + i * 7919 % 89999999:08d}",
            }
        )
    return specs


def _ensure_e2ee_key_and_private(
    db, user: User, passphrase: str, precomputed: IdentityBundle | None = None
) -> tuple[E2eeUserKey, object]:
    existing = db.get(E2eeUserKey, user.id)
    if existing:
        try:
            priv = unlock_private_key_vault(
                existing.encrypted_private_key,
                existing.kdf_salt,
                existing.kdf_iv,
                existing.kdf_iterations,
                passphrase,
            )
            return existing, priv
        except Exception:
            # Existing custom passphrase set manually by user; cannot seed messages for them
            return existing, None

    bundle = precomputed or generate_identity_bundle(passphrase)
    row = E2eeUserKey(
        user_id=user.id,
        algorithm="ECDH-P256-AES256GCM",
        public_key_jwk=bundle.public_key_jwk,
        key_fingerprint=bundle.key_fingerprint,
        encrypted_private_key=bundle.encrypted_private_key,
        kdf_salt=bundle.kdf_salt,
        kdf_iv=bundle.kdf_iv,
        kdf_iterations=bundle.kdf_iterations,
    )
    db.add(row)
    db.flush()
    return row, bundle.private_key


def _send_seeded_e2ee_message(
    db,
    *,
    conv: E2eeConversation,
    sender: User,
    recipient: User,
    sender_key: E2eeUserKey,
    recipient_key: E2eeUserKey,
    conv_key: bytes,
    text: str,
    created_at,
    asset_path: Path | None = None,
    media_kind: str = "none",
    mime_type: str | None = None,
    display_filename: str | None = None,
) -> E2eeMessage:
    media_bytes = asset_path.read_bytes() if asset_path and asset_path.is_file() else None
    effective_kind = media_kind if media_bytes else "none"
    enc = encrypt_message_and_media(
        conversation_key=conv_key,
        conversation_id=str(conv.id),
        sender_id=str(sender.id),
        recipient_id=str(recipient.id),
        text=text,
        media_bytes=media_bytes,
        file_name=display_filename or (asset_path.name if asset_path else None),
        mime_type=mime_type,
    )

    media_row: E2eeMedia | None = None
    if enc["encrypted_media"] is not None and effective_kind != "none":
        storage_name, cipher_sha256 = save_encrypted_blob(enc["encrypted_media"])
        media_row = E2eeMedia(
            conversation_id=conv.id,
            uploader_id=sender.id,
            storage_name=storage_name,
            media_kind=effective_kind,
            cipher_size=len(enc["encrypted_media"]),
            cipher_sha256=cipher_sha256,
            created_at=created_at,
        )
        db.add(media_row)
        db.flush()

    msg = E2eeMessage(
        conversation_id=conv.id,
        sender_id=sender.id,
        recipient_id=recipient.id,
        ciphertext_b64=enc["ciphertext_b64"],
        msg_iv=enc["msg_iv"],
        wrapped_key_b64=enc["wrapped_key_b64"],
        wrap_iv=enc["wrap_iv"],
        algorithm="ECDH-P256-HKDF-AES256GCM",
        media_id=media_row.id if media_row else None,
        media_kind=effective_kind,
        sender_key_fingerprint=sender_key.key_fingerprint,
        recipient_key_fingerprint=recipient_key.key_fingerprint,
        created_at=created_at,
    )
    db.add(msg)
    conv.last_message_at = created_at
    return msg


def _get_or_create_conv(db, u1: User, u2: User) -> E2eeConversation:
    low, high = _canonical_pair(u1.id, u2.id)
    conv = db.scalar(
        select(E2eeConversation).where(
            E2eeConversation.user_low_id == low,
            E2eeConversation.user_high_id == high,
        )
    )
    if not conv:
        conv = E2eeConversation(user_low_id=low, user_high_id=high)
        db.add(conv)
        db.flush()
    return conv


def seed_scale(total_users: int = 360, e2ee_passphrase: str | None = None) -> dict:
    settings = get_settings()
    if settings.app_env != "development":
        raise SystemExit("seed_scale chỉ được phép chạy khi APP_ENV=development")

    demo_pw = settings.demo_password or "123456789012"
    if len(demo_pw) < 12:
        demo_pw = "EpuLab@2026!Demo"
    passphrase = e2ee_passphrase or settings.e2ee_demo_passphrase or "EpuE2ee@2026"

    specs = _build_scale_user_specs(total_users)

    # 1. Identify which scale users need to be created
    with SessionLocal() as db:
        existing_emails = set(db.scalars(select(User.email)))
        existing_codes = set(
            c for c in db.scalars(select(User.student_code)) if c is not None
        )

    missing_specs = [
        s
        for s in specs
        if s["email"] not in existing_emails
        and (s["student_code"] is None or s["student_code"] not in existing_codes)
    ]

    # Parallel Argon2id password hashing (unique salt per user!)
    if missing_specs:
        print(f"Hashing {len(missing_specs)} unique Argon2id passwords in parallel...")
        with ThreadPoolExecutor(max_workers=6) as pool:
            hashes = list(pool.map(lambda _: password_hash.hash(demo_pw), missing_specs))
    else:
        hashes = []

    created_users_count = 0
    with SessionLocal.begin() as db:
        # Ensure core demo accounts exist without overwriting existing passwords
        for core_email, core_name, core_role, core_code, core_phone in [
            ("admin@epu.vn", "Quản trị viên EPU", "admin", None, "0901000001"),
            ("user@epu.vn", "Nguyễn Văn Long", "student", "23810310437", "0912345678"),
            ("staff@labchain.local", "Nguyễn Minh Anh", "staff", None, "0909888777"),
        ]:
            if not db.scalar(select(User).where(User.email == core_email)):
                code_to_use = (
                    core_code
                    if (core_code and not db.scalar(select(User).where(User.student_code == core_code)))
                    else None
                )
                db.add(
                    User(
                        email=core_email,
                        full_name=core_name,
                        role=core_role,
                        student_code=code_to_use,
                        phone=core_phone,
                        password_hash=password_hash.hash(demo_pw),
                    )
                )

        for spec, pw_hash in zip(missing_specs, hashes, strict=True):
            db.add(
                User(
                    email=spec["email"],
                    full_name=spec["full_name"],
                    role=spec["role"],
                    student_code=spec["student_code"],
                    phone=spec["phone"],
                    password_hash=pw_hash,
                )
            )
            created_users_count += 1

    # 2. Generate real ECDH P-256 Zero-Knowledge Vaults for all active users lacking one
    with SessionLocal() as db:
        users_without_key = list(
            db.scalars(
                select(User)
                .outerjoin(E2eeUserKey, E2eeUserKey.user_id == User.id)
                .where(User.is_active.is_(True), E2eeUserKey.user_id.is_(None))
            )
        )

    if users_without_key:
        print(
            f"Generating {len(users_without_key)} real ECDH P-256 + PBKDF2-310k E2EE vaults..."
        )
        with ThreadPoolExecutor(max_workers=6) as pool:
            bundles = list(
                pool.map(lambda _: generate_identity_bundle(passphrase), users_without_key)
            )
        with SessionLocal.begin() as db:
            for u, bundle in zip(users_without_key, bundles, strict=True):
                if not db.get(E2eeUserKey, u.id):
                    db.add(
                        E2eeUserKey(
                            user_id=u.id,
                            algorithm="ECDH-P256-AES256GCM",
                            public_key_jwk=bundle.public_key_jwk,
                            key_fingerprint=bundle.key_fingerprint,
                            encrypted_private_key=bundle.encrypted_private_key,
                            kdf_salt=bundle.kdf_salt,
                            kdf_iv=bundle.kdf_iv,
                            kdf_iterations=bundle.kdf_iterations,
                        )
                    )

    # 3. Seed realistic E2EE conversations (text + encrypted equipment photos + encrypted MP4 video)
    esp32_img = ASSETS_DIR / "esp32_devkit.jpg"
    rigol_img = ASSETS_DIR / "rigol_oscilloscope.jpg"
    arduino_img = ASSETS_DIR / "arduino_uno_r3.jpg"
    demo_mp4 = ASSETS_DIR / "lab_oscilloscope_demo.mp4"

    seeded_conversations = 0
    seeded_messages = 0
    seeded_loans = 0
    now = utcnow()
    rng = random.Random(20260101)

    with SessionLocal.begin() as db:
        user_demo = db.scalar(select(User).where(User.email == "user@epu.vn"))
        staff_demo = db.scalar(select(User).where(User.email == "staff@labchain.local"))
        sv_list = list(
            db.scalars(
                select(User)
                .where(User.role == "student", User.email.like("sv%@epu.vn"))
                .order_by(User.email.asc())
            )
        )
        staff_list = list(
            db.scalars(
                select(User)
                .where(User.role == "staff", User.email.like("lab.staff%@epu.vn"))
                .order_by(User.email.asc())
            )
        )

        # Helper cache for unlocked private keys during this seed run
        priv_cache: dict[UUID, tuple[E2eeUserKey, object]] = {}

        def get_key_pair(u: User):
            if u.id not in priv_cache:
                priv_cache[u.id] = _ensure_e2ee_key_and_private(db, u, passphrase)
            return priv_cache[u.id]

        def populate_conv(u_a: User, u_b: User, turns: list[dict]) -> None:
            nonlocal seeded_conversations, seeded_messages
            key_a, priv_a = get_key_pair(u_a)
            key_b, priv_b = get_key_pair(u_b)
            if priv_a is None or priv_b is None:
                return
            conv = _get_or_create_conv(db, u_a, u_b)
            existing_cnt = (
                db.scalar(
                    select(func.count())
                    .select_from(E2eeMessage)
                    .where(E2eeMessage.conversation_id == conv.id)
                )
                or 0
            )
            if existing_cnt > 0:
                return
            conv_key = derive_conversation_key(
                priv_a, key_b.public_key_jwk, str(conv.id), str(u_a.id), str(u_b.id)
            )
            seeded_conversations += 1
            for turn in turns:
                sender = u_a if turn["from"] == "a" else u_b
                recipient = u_b if turn["from"] == "a" else u_a
                s_key = key_a if turn["from"] == "a" else key_b
                r_key = key_b if turn["from"] == "a" else key_a
                _send_seeded_e2ee_message(
                    db,
                    conv=conv,
                    sender=sender,
                    recipient=recipient,
                    sender_key=s_key,
                    recipient_key=r_key,
                    conv_key=conv_key,
                    text=turn["text"],
                    created_at=turn["at"],
                    asset_path=turn.get("asset"),
                    media_kind=turn.get("media_kind", "none"),
                    mime_type=turn.get("mime_type"),
                    display_filename=turn.get("file_name"),
                )
                seeded_messages += 1

        # Flagship #1: user@epu.vn <-> staff@labchain.local (Text + 2 Encrypted Photos + Encrypted Video!)
        if user_demo and staff_demo:
            populate_conv(
                user_demo,
                staff_demo,
                [
                    {
                        "from": "a",
                        "at": now - timedelta(hours=5, minutes=40),
                        "text": "Em chào cô Minh Anh ạ, nhóm em vừa mượn bộ ESP32 và máy hiện sóng Rigol ở phòng Lab để làm bài thực hành bảo mật web ạ.",
                    },
                    {
                        "from": "a",
                        "at": now - timedelta(hours=5, minutes=35),
                        "text": "Em gửi cô ảnh mạch ESP32-S3 DevKit em vừa đấu nối để cô kiểm tra giúp em trước khi cấp nguồn ạ.",
                        "asset": esp32_img,
                        "media_kind": "image",
                        "mime_type": "image/jpeg",
                        "file_name": "mach_esp32_ban_lab4.jpg",
                    },
                    {
                        "from": "b",
                        "at": now - timedelta(hours=5, minutes=20),
                        "text": "Cô đã xem ảnh rồi, dây nối chuẩn xác nhé em! Em đo thử tín hiệu xung trên máy hiện sóng Rigol rồi gửi ảnh và video ngắn cho cô nghiệm thu.",
                    },
                    {
                        "from": "a",
                        "at": now - timedelta(hours=4, minutes=50),
                        "text": "Dạ em gửi ảnh màn hình đo sóng trên máy hiện sóng Rigol (ảnh được mã hóa AES-256-GCM từ trình duyệt trước khi gửi ạ).",
                        "asset": rigol_img,
                        "media_kind": "image",
                        "mime_type": "image/jpeg",
                        "file_name": "ket_qua_do_oscilloscope.jpg",
                    },
                    {
                        "from": "a",
                        "at": now - timedelta(hours=4, minutes=42),
                        "text": "Và đây là đoạn video kiểm thử tín hiệu thực tế tại phòng Lab (đã mã hóa đầu-cuối E2EE — kể cả Admin vào DB hay ổ đĩa cũng không xem được!).",
                        "asset": demo_mp4 if demo_mp4.is_file() else None,
                        "media_kind": "video" if demo_mp4.is_file() else "none",
                        "mime_type": "video/mp4" if demo_mp4.is_file() else None,
                        "file_name": "video_kiem_thu_lab_epu.mp4" if demo_mp4.is_file() else None,
                    },
                    {
                        "from": "b",
                        "at": now - timedelta(hours=4, minutes=30),
                        "text": "Tuyệt vời em! Cô mở được đầy đủ cả văn bản, ảnh và video ngay trên trình duyệt, còn dữ liệu lưu trong PostgreSQL hoàn toàn vô nghĩa trước truy vấn SELECT * FROM. Đạt yêu cầu Điều 12 Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15!",
                    },
                ],
            )

        # Flagship #2..#4: user@epu.vn with seeded classmates & staff
        if user_demo and len(sv_list) >= 3:
            populate_conv(
                user_demo,
                sv_list[0],
                [
                    {
                        "from": "b",
                        "at": now - timedelta(hours=3, minutes=25),
                        "text": "Long ơi mình gửi ảnh kit Arduino Uno R3 của nhóm vừa nhận từ tủ Kệ 2 nhé.",
                        "asset": arduino_img,
                        "media_kind": "image",
                        "mime_type": "image/jpeg",
                        "file_name": "arduino_uno_nhom1.jpg",
                    },
                    {
                        "from": "a",
                        "at": now - timedelta(hours=3, minutes=18),
                        "text": "Nhận được rõ nét rồi nhé Khôi! Đã kiểm tra mã an toàn Safety Number trùng khớp 100%, không lo bị nghe lén.",
                    },
                    {
                        "from": "b",
                        "at": now - timedelta(hours=3, minutes=10),
                        "text": "Chiều nay 14h mình qua phòng thực hành ghép luôn phần báo cáo môn Web An toàn với demo tấn công nội bộ nhé!",
                    },
                ],
            )
            populate_conv(
                user_demo,
                sv_list[1],
                [
                    {
                        "from": "a",
                        "at": now - timedelta(hours=2, minutes=15),
                        "text": "Bạn gửi giúp mình số liệu đo cảm biến nhiệt độ hôm qua qua kênh mã hóa này nhé.",
                    },
                    {
                        "from": "b",
                        "at": now - timedelta(hours=2, minutes=8),
                        "text": "Nhiệt độ trung bình 26.4°C, độ ẩm 61%, sai số chuẩn ±0.2°C. Toàn bộ bảng đo riêng của nhóm đã gửi kín rồi nha.",
                    },
                ],
            )

        if user_demo and len(staff_list) >= 2:
            populate_conv(
                user_demo,
                staff_list[0],
                [
                    {
                        "from": "a",
                        "at": now - timedelta(days=1, hours=2),
                        "text": "Thầy ơi em xin xác nhận lịch bảo vệ đồ án môn Phát triển phần mềm web an toàn tuần sau ạ.",
                    },
                    {
                        "from": "b",
                        "at": now - timedelta(days=1, hours=1, minutes=45),
                        "text": "Nhóm em nhớ tập trung trình bày sâu vào kiến trúc Zero-Knowledge E2EE, demo trực tiếp Admin SELECT * FROM không đọc được và gắn Luật 91/2025/QH15 nhé!",
                    },
                ],
            )

        # Background realistic scale conversations (~42 conversations across 360+ users)
        photo_pool = [
            (esp32_img, "esp32_thuc_hanh.jpg"),
            (rigol_img, "oscilloscope_capture.jpg"),
            (arduino_img, "arduino_kit_check.jpg"),
        ]
        for idx in range(min(42, len(sv_list) - 2)):
            u_a = sv_list[idx + 2]
            u_b = (
                staff_list[idx % len(staff_list)]
                if (idx % 3 == 0 and staff_list)
                else sv_list[(idx * 5 + 7) % len(sv_list)]
            )
            if u_a.id == u_b.id:
                continue
            dialog = SAMPLE_LAB_DIALOGS[idx % len(SAMPLE_LAB_DIALOGS)]
            base_time = now - timedelta(days=rng.randint(1, 14), hours=rng.randint(0, 20))
            turns = []
            for t_i, line in enumerate(dialog):
                turn = {
                    "from": "a" if t_i % 2 == 0 else "b",
                    "at": base_time + timedelta(minutes=t_i * 7),
                    "text": line,
                }
                if t_i == 1 and idx < 10:
                    img_path, fname = photo_pool[idx % len(photo_pool)]
                    turn.update(
                        {
                            "asset": img_path,
                            "media_kind": "image",
                            "mime_type": "image/jpeg",
                            "file_name": f"nhom{idx + 1}_{fname}",
                        }
                    )
                turns.append(turn)
            populate_conv(u_a, u_b, turns)

        # 4. Seed realistic historical loans across seeded students (if total loans < 50)
        existing_loans = db.scalar(select(func.count()).select_from(Loan)) or 0
        equipments = list(
            db.scalars(select(Equipment).where(Equipment.deleted_at.is_(None)).limit(30))
        )
        if existing_loans < 50 and sv_list and equipments:
            approver = staff_demo or (staff_list[0] if staff_list else None)
            needed = 55 - existing_loans
            for k in range(needed):
                stu = sv_list[(k * 5) % len(sv_list)]
                eq = equipments[k % len(equipments)]
                code = f"LN-SCALE-{k + 1:04d}"
                if db.scalar(select(Loan).where(Loan.code == code)):
                    continue
                # Mostly RETURNED / REJECTED so we don't exhaust available lab stock!
                status = "RETURNED" if k % 4 != 0 else ("PENDING" if k % 8 == 0 else "RETURNED")
                req_time = now - timedelta(days=rng.randint(2, 25))
                due_time = req_time + timedelta(days=7)
                loan = Loan(
                    code=code,
                    student_id=stu.id,
                    status=status,
                    requested_at=req_time,
                    due_at=due_time,
                    approved_by=approver.id if (approver and status == "RETURNED") else None,
                    approved_at=req_time + timedelta(hours=2) if status == "RETURNED" else None,
                    handed_over_at=req_time + timedelta(hours=4) if status == "RETURNED" else None,
                    returned_at=req_time + timedelta(days=3) if status == "RETURNED" else None,
                )
                db.add(loan)
                db.flush()
                db.add(
                    LoanItem(
                        loan_id=loan.id,
                        equipment_id=eq.id,
                        quantity=1,
                    )
                )
                seeded_loans += 1

    with SessionLocal() as db:
        summary = {
            "total_users": db.scalar(select(func.count()).select_from(User)) or 0,
            "newly_created_users": created_users_count,
            "e2ee_keys": db.scalar(select(func.count()).select_from(E2eeUserKey)) or 0,
            "e2ee_conversations": db.scalar(select(func.count()).select_from(E2eeConversation))
            or 0,
            "e2ee_messages": db.scalar(select(func.count()).select_from(E2eeMessage)) or 0,
            "e2ee_media": db.scalar(select(func.count()).select_from(E2eeMedia)) or 0,
            "seeded_conversations_this_run": seeded_conversations,
            "seeded_messages_this_run": seeded_messages,
            "seeded_loans_this_run": seeded_loans,
            "demo_e2ee_passphrase": passphrase,
        }
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--users", type=int, default=360, help="Number of simulated EPU accounts")
    parser.add_argument("--passphrase", type=str, default=None, help="Demo E2EE vault passphrase")
    parser.add_argument("--if-development", action="store_true")
    args = parser.parse_args()

    if args.if_development and get_settings().app_env != "development":
        print("Scale seed skipped: APP_ENV is not development")
        return

    res = seed_scale(total_users=args.users, e2ee_passphrase=args.passphrase)
    print(
        f"Scale seed completed: {res['total_users']} users "
        f"(+{res['newly_created_users']} new), "
        f"{res['e2ee_keys']} E2EE keys, "
        f"{res['e2ee_conversations']} conversations, "
        f"{res['e2ee_messages']} encrypted messages, "
        f"{res['e2ee_media']} encrypted media blobs."
    )


if __name__ == "__main__":
    main()
