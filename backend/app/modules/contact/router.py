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
from app.modules.contact.models import ContactMessage, ContactReply
from app.modules.contact.schemas import (
    ContactCategory,
    ContactCreate,
    ContactStatus,
    ContactUpdate,
    ReplyCreate,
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
    if user.active_role not in ("staff", "admin"):
        query = query.where(ContactMessage.user_id == user.id)
    if status:
        query = query.where(ContactMessage.status == status)
    if category:
        query = query.where(ContactMessage.category == category)
    items = db.scalars(
        query.order_by(ContactMessage.updated_at.desc(), ContactMessage.id)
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
        after={"category": item.category, "status": item.status},
    )
    return present(db, item)


@router.patch("/{contact_id}")
def update_message(contact_id: UUID, body: ContactUpdate, db: Db, actor: Staff):
    item = db.scalar(
        select(ContactMessage).where(ContactMessage.id == contact_id).with_for_update()
    )
    if not item:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy yêu cầu hỗ trợ")
    before = {"status": item.status}
    if body.staff_reply and body.staff_reply != item.staff_reply:
        if item.status == "RESOLVED":
            raise AppError(409, "CLOSED", "Hãy mở lại phiếu trước khi trả lời")
        _check_contact_rate_limit("reply:" + str(actor.id))
        db.add(
            ContactReply(ticket_id=item.id, author_id=actor.id, support=True, body=body.staff_reply)
        )
        item.staff_reply = body.staff_reply
    item.status = body.status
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
        {"status": item.status},
    )
    return present(db, item)


def _ticket(db, user, ticket_id, *, writing=False):
    query = select(ContactMessage).where(ContactMessage.id == ticket_id)
    if user.active_role not in ("staff", "admin"):
        query = query.where(ContactMessage.user_id == user.id)
    item = db.scalar(query.with_for_update() if writing else query)
    if item is None:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy phiếu trong hộp thư của bạn")
    return item


@router.get("/{ticket_id}/thread")
def thread(ticket_id: UUID, db: Db, user: CurrentUser, before: int | None = Query(None, gt=0)):
    ticket = _ticket(db, user, ticket_id)
    query = (
        select(ContactReply, User.full_name)
        .outerjoin(User, User.id == ContactReply.author_id)
        .where(ContactReply.ticket_id == ticket.id)
    )
    if before is not None:
        query = query.where(ContactReply.id < before)
    results = db.execute(query.order_by(ContactReply.id.desc()).limit(51)).all()
    return {
        "ticket": present(db, ticket),
        "older": len(results) > 50,
        "replies": [
            dict(
                id=r.id,
                name=name or "Phòng Lab",
                mine=r.author_id == user.id,
                support=r.support,
                body=r.body,
                created_at=r.created_at,
            )
            for r, name in reversed(results[:50])
        ],
    }


@router.post("/{ticket_id}/thread", status_code=201)
def reply(ticket_id: UUID, body: ReplyCreate, db: Db, user: CurrentUser):
    item = _ticket(db, user, ticket_id, writing=True)
    if item.status == "RESOLVED":
        raise AppError(409, "CLOSED", "Phiếu đã đóng, không thể gửi thêm tin nhắn")
    _check_contact_rate_limit("reply:" + str(user.id))
    support = user.active_role in ("admin", "staff") and user.id != item.user_id
    row = ContactReply(ticket_id=item.id, author_id=user.id, support=support, body=body.body)
    db.add(row)
    item.updated_at = utcnow()
    if support:
        item.handled_by = user.id
        item.staff_reply = body.body
        item.status = "IN_PROGRESS"
    db.flush()
    record(
        db,
        user,
        "contact",
        item.id,
        "ContactReplied",
        after={"support": support, "status": item.status},
    )
    return {"id": row.id}
