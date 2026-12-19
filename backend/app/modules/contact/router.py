from collections import defaultdict, deque
from threading import Lock
from time import monotonic
from uuid import UUID

from fastapi import APIRouter, Query
from sqlalchemy import func, select

from app.core.db import utcnow
from app.core.errors import AppError
from app.core.security import CurrentUser, Db, Staff
from app.modules.audit.service import record
from app.modules.contact.models import ContactMessage
from app.modules.contact.schemas import (
    ContactCategory,
    ContactCreate,
    ContactStatus,
    ContactUpdate,
)
from app.modules.identity.models import User

router = APIRouter(prefix="/contact", tags=["contact"])
_contact_attempts: dict[str, deque[float]] = defaultdict(deque)
_contact_lock = Lock()
CONTACT_RATE_LIMIT = 10


def _check_contact_rate_limit(user_id: str) -> None:
    now = monotonic()
    with _contact_lock:
        bucket = _contact_attempts[user_id]
        while bucket and now - bucket[0] > 60.0:
            bucket.popleft()
        if len(bucket) >= CONTACT_RATE_LIMIT:
            raise AppError(
                429,
                "CONTACT_RATE_LIMITED",
                "Bạn gửi yêu cầu hỗ trợ quá nhanh, vui lòng thử lại sau một phút.",
            )
        bucket.append(now)


def present(db, item: ContactMessage):
    sender = db.get(User, item.user_id)
    handler = db.get(User, item.handled_by) if item.handled_by else None
    return {
        "id": item.id,
        "user_id": item.user_id,
        "sender_name": sender.full_name if sender else "Không xác định",
        "sender_email": sender.email if sender else None,
        "sender_student_code": sender.student_code if sender else None,
        "sender_phone": sender.phone if sender else None,
        "category": item.category,
        "subject": item.subject,
        "message": item.message,
        "equipment_code": item.equipment_code,
        "status": item.status,
        "staff_reply": item.staff_reply,
        "handled_by": item.handled_by,
        "handled_by_name": handler.full_name if handler else None,
        "resolved_at": item.resolved_at,
        "created_at": item.created_at,
        "updated_at": item.updated_at,
    }


@router.get("")
def list_messages(
    db: Db,
    user: CurrentUser,
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=50),
    status: ContactStatus | None = None,
    category: ContactCategory | None = None,
):
    query = select(ContactMessage)
    if user.role == "student":
        query = query.where(ContactMessage.user_id == user.id)
    if status:
        query = query.where(ContactMessage.status == status)
    if category:
        query = query.where(ContactMessage.category == category)
    items = db.scalars(
        query.order_by(ContactMessage.created_at.desc(), ContactMessage.id)
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return {
        "items": [present(db, item) for item in items],
        "total": db.scalar(select(func.count()).select_from(query.subquery())),
        "page": page,
        "page_size": page_size,
    }


@router.post("", status_code=201)
def create_message(body: ContactCreate, db: Db, user: CurrentUser):
    _check_contact_rate_limit(str(user.id))
    item = ContactMessage(
        user_id=user.id,
        category=body.category,
        subject=body.subject,
        message=body.message,
        equipment_code=body.equipment_code,
        status="OPEN",
    )
    db.add(item)
    db.flush()
    record(
        db,
        user,
        "contact",
        item.id,
        "ContactCreated",
        after={"category": item.category, "subject": item.subject, "status": item.status},
    )
    return present(db, item)


@router.patch("/{contact_id}")
def update_message(contact_id: UUID, body: ContactUpdate, db: Db, actor: Staff):
    item = db.scalar(
        select(ContactMessage).where(ContactMessage.id == contact_id).with_for_update()
    )
    if not item:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy yêu cầu hỗ trợ")
    before = {"status": item.status, "staff_reply": item.staff_reply}
    item.status = body.status
    item.staff_reply = body.staff_reply
    item.handled_by = actor.id
    item.resolved_at = utcnow() if body.status == "RESOLVED" else None
    db.flush()
    record(
        db,
        actor,
        "contact",
        item.id,
        "ContactUpdated",
        before,
        {"status": item.status, "staff_reply": item.staff_reply},
    )
    return present(db, item)
