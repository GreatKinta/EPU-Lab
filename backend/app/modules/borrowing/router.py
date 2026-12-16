import json
from io import BytesIO
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Header, Query
from fastapi.responses import Response
from openpyxl import Workbook
from sqlalchemy import func, select

from app.core.security import CurrentUser, Db, Staff
from app.modules.borrowing import service
from app.modules.borrowing.models import Loan
from app.modules.borrowing.schemas import LoanCreate, TransitionInput

router = APIRouter(prefix="/loans", tags=["borrowing"])
LoanStatus = Literal["PENDING", "APPROVED", "REJECTED", "BORROWED", "RETURNED", "CANCELLED"]
STATUS_LABELS = {
    "PENDING": "Chờ duyệt",
    "APPROVED": "Đã duyệt · giữ chỗ",
    "BORROWED": "Đang mượn",
    "RETURNED": "Đã trả",
    "REJECTED": "Từ chối",
    "CANCELLED": "Đã hủy",
}
EXPORT_MIMES = {
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "json": "application/json",
}


@router.get("")
def list_loans(
    db: Db,
    user: CurrentUser,
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    status: LoanStatus | None = None,
):
    query = service.scoped(user)
    if status:
        query = query.where(Loan.status == status)
    return {
        "items": [
            service.present(db, x)
            for x in db.scalars(
                query.order_by(Loan.created_at.desc(), Loan.id)
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        ],
        "total": db.scalar(select(func.count()).select_from(query.subquery())),
        "page": page,
        "page_size": page_size,
    }


@router.get("/export")
def export_loans(
    db: Db,
    actor: Staff,
    format: Literal["xlsx", "json"] = "xlsx",
    status: LoanStatus | None = None,
):
    query = select(Loan)
    if status:
        query = query.where(Loan.status == status)
    loans = [
        service.present(db, x) for x in db.scalars(query.order_by(Loan.created_at.desc(), Loan.id))
    ]
    rows = [
        {
            "code": loan["code"],
            "student_name": (loan.get("student") or {}).get("full_name") or "",
            "student_code": (loan.get("student") or {}).get("student_code") or "",
            "student_phone": (loan.get("student") or {}).get("phone") or "",
            "student_email": (loan.get("student") or {}).get("email") or "",
            "status": STATUS_LABELS.get(loan["status"], loan["status"]),
            "items": "; ".join(
                f"{item['code']} - {item['name']} ({item['quantity']} {item['unit']})"
                for item in loan["items"]
            ),
            "requested_at": loan["requested_at"].isoformat() if loan["requested_at"] else "",
            "due_at": loan["due_at"].isoformat() if loan["due_at"] else "",
            "approved_by": loan.get("approved_by_name") or "",
            "handed_over_at": loan["handed_over_at"].isoformat() if loan["handed_over_at"] else "",
            "returned_at": loan["returned_at"].isoformat() if loan["returned_at"] else "",
            "rejection_reason": loan["rejection_reason"] or "",
        }
        for loan in loans
    ]
    if format == "json":
        payload = json.dumps(rows, ensure_ascii=False, indent=2).encode("utf-8")
    else:
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Loans"
        headers = [
            "Mã phiếu",
            "Người mượn",
            "MSV",
            "SĐT",
            "Email",
            "Trạng thái",
            "Danh sách thiết bị",
            "Ngày yêu cầu",
            "Hạn trả",
            "Người duyệt",
            "Ngày bàn giao",
            "Ngày hoàn trả",
            "Lý do từ chối",
        ]
        keys = [
            "code",
            "student_name",
            "student_code",
            "student_phone",
            "student_email",
            "status",
            "items",
            "requested_at",
            "due_at",
            "approved_by",
            "handed_over_at",
            "returned_at",
            "rejection_reason",
        ]
        sheet.append(headers)
        for row in rows:
            sheet.append([row[k] for k in keys])
            # Explicit string cells prevent Excel formula injection.
            for cell in sheet[sheet.max_row]:
                if isinstance(cell.value, str):
                    cell.data_type = "s"
        stream = BytesIO()
        workbook.save(stream)
        payload = stream.getvalue()
    return Response(
        payload,
        media_type=EXPORT_MIMES[format],
        headers={"Content-Disposition": f'attachment; filename="loans.{format}"'},
    )


@router.post("", status_code=201)
def create_loan(
    body: LoanCreate,
    db: Db,
    user: CurrentUser,
    idempotency_key: Annotated[str | None, Header(max_length=100)] = None,
):
    return service.present(db, service.create(db, body, user, idempotency_key), full=True)


@router.get("/{loan_id}")
def detail(loan_id: UUID, db: Db, user: CurrentUser):
    return service.present(db, service.get_loan(db, loan_id, user), full=True)


@router.post("/{loan_id}/{action}")
def action(
    loan_id: UUID,
    action: Literal["approve", "reject", "handover", "return", "cancel"],
    db: Db,
    user: CurrentUser,
    body: TransitionInput | None = None,
):
    return service.present(db, service.transition(db, loan_id, action, user, body), full=True)
