from collections import defaultdict, deque
from threading import Lock
from time import monotonic
from uuid import UUID

from fastapi import APIRouter, File, Form, Query, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func, or_, select

from app.core.db import utcnow
from app.core.errors import AppError
from app.core.security import CurrentUser, Db
from app.modules.audit.service import record
from app.modules.e2ee.models import E2eeConversation, E2eeMedia, E2eeMessage, E2eeUserKey
from app.modules.e2ee.schemas import (
    ConversationCreate,
    KeyBundleUpsert,
    MessageCreate,
    UploadMediaKind,
    compute_jwk_fingerprint,
)
from app.modules.e2ee.storage import (
    encrypted_blob_path,
    read_encrypted_upload,
    save_encrypted_blob,
)
from app.modules.identity.models import User

router = APIRouter(prefix="/e2ee", tags=["e2ee"])

_e2ee_msg_attempts: dict[str, deque[float]] = defaultdict(deque)
_e2ee_media_attempts: dict[str, deque[float]] = defaultdict(deque)
_e2ee_lock = Lock()
_MSG_RATE_LIMIT = 40
_MEDIA_RATE_LIMIT = 15


def _check_rate_limit(bucket: dict[str, deque[float]], user_id: str, limit: int, message: str) -> None:
    now = monotonic()
    with _e2ee_lock:
        for stale in [k for k, v in bucket.items() if not v or now - v[-1] > 60.0]:
            del bucket[stale]
        stamps = bucket[user_id]
        while stamps and now - stamps[0] > 60.0:
            stamps.popleft()
        if len(stamps) >= limit:
            raise AppError(429, "E2EE_RATE_LIMITED", message)
        stamps.append(now)


def _canonical_pair(user_a: UUID, user_b: UUID) -> tuple[UUID, UUID]:
    return (user_a, user_b) if str(user_a) < str(user_b) else (user_b, user_a)


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _require_participant(
    db: Db,
    conversation: E2eeConversation,
    user: User,
    request: Request,
    reason: str,
) -> UUID:
    """Strictly enforce 2-party E2EE isolation. Even ADMIN is denied (403) + audited."""
    if user.id == conversation.user_low_id:
        return conversation.user_high_id
    if user.id == conversation.user_high_id:
        return conversation.user_low_id

    record(
        db,
        user,
        "e2ee",
        conversation.id,
        "E2eeAccessDenied",
        after={
            "path": request.url.path,
            "method": request.method,
            "actor_role": user.role,
            "reason": reason,
        },
        request=request,
        severity="WARNING",
    )
    db.commit()
    raise AppError(
        403,
        "E2EE_FORBIDDEN",
        "Bạn không phải thành viên của cuộc hội thoại mã hóa đầu-cuối này",
    )


def _present_key_bundle(key: E2eeUserKey, include_vault: bool) -> dict:
    payload = {
        "user_id": str(key.user_id),
        "algorithm": key.algorithm,
        "public_key_jwk": key.public_key_jwk,
        "key_fingerprint": key.key_fingerprint,
        "created_at": key.created_at,
        "updated_at": key.updated_at,
    }
    if include_vault:
        payload.update(
            {
                "encrypted_private_key": key.encrypted_private_key,
                "kdf_salt": key.kdf_salt,
                "kdf_iv": key.kdf_iv,
                "kdf_iterations": key.kdf_iterations,
            }
        )
    return payload


def _present_message(msg: E2eeMessage, media: E2eeMedia | None) -> dict:
    return {
        "id": str(msg.id),
        "conversation_id": str(msg.conversation_id),
        "sender_id": str(msg.sender_id),
        "recipient_id": str(msg.recipient_id),
        "ciphertext_b64": msg.ciphertext_b64,
        "msg_iv": msg.msg_iv,
        "wrapped_key_b64": msg.wrapped_key_b64,
        "wrap_iv": msg.wrap_iv,
        "algorithm": msg.algorithm,
        "media_id": str(msg.media_id) if msg.media_id else None,
        "media_kind": msg.media_kind,
        "media_meta": (
            {
                "id": str(media.id),
                "storage_name": media.storage_name,
                "media_kind": media.media_kind,
                "cipher_size": media.cipher_size,
                "cipher_sha256": media.cipher_sha256,
            }
            if media
            else None
        ),
        "sender_key_fingerprint": msg.sender_key_fingerprint,
        "recipient_key_fingerprint": msg.recipient_key_fingerprint,
        "created_at": msg.created_at,
    }


@router.get("/keys/me")
def get_my_key_bundle(db: Db, user: CurrentUser):
    key = db.get(E2eeUserKey, user.id)
    if not key:
        return {"configured": False, "bundle": None}
    return {"configured": True, "bundle": _present_key_bundle(key, include_vault=True)}


@router.put("/keys/me")
def upsert_my_key_bundle(body: KeyBundleUpsert, request: Request, db: Db, user: CurrentUser):
    fingerprint = compute_jwk_fingerprint(body.public_key_jwk)
    existing = db.get(E2eeUserKey, user.id, with_for_update=True)
    action = "E2eeKeyRotated" if existing else "E2eeKeyRegistered"
    if existing:
        existing.algorithm = body.algorithm
        existing.public_key_jwk = body.public_key_jwk
        existing.key_fingerprint = fingerprint
        existing.encrypted_private_key = body.encrypted_private_key
        existing.kdf_salt = body.kdf_salt
        existing.kdf_iv = body.kdf_iv
        existing.kdf_iterations = body.kdf_iterations
        existing.updated_at = utcnow()
        key = existing
    else:
        key = E2eeUserKey(
            user_id=user.id,
            algorithm=body.algorithm,
            public_key_jwk=body.public_key_jwk,
            key_fingerprint=fingerprint,
            encrypted_private_key=body.encrypted_private_key,
            kdf_salt=body.kdf_salt,
            kdf_iv=body.kdf_iv,
            kdf_iterations=body.kdf_iterations,
        )
        db.add(key)
    db.flush()
    record(
        db,
        user,
        "e2ee",
        user.id,
        action,
        after={
            "algorithm": key.algorithm,
            "key_fingerprint": key.key_fingerprint,
            "kdf_iterations": key.kdf_iterations,
        },
        request=request,
        severity="WARNING" if action == "E2eeKeyRotated" else "INFO",
    )
    return {"configured": True, "bundle": _present_key_bundle(key, include_vault=True)}


@router.get("/keys/{user_id}")
def get_peer_public_key(user_id: UUID, db: Db, user: CurrentUser):
    target = db.get(User, user_id)
    if not target or not target.is_active:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy người dùng")
    key = db.get(E2eeUserKey, user_id)
    if not key:
        raise AppError(404, "E2EE_KEY_NOT_FOUND", "Người dùng này chưa kích hoạt khóa mã hóa E2EE")
    return _present_key_bundle(key, include_vault=False)


@router.get("/directory")
def search_directory(
    db: Db,
    user: CurrentUser,
    q: str | None = Query(None, max_length=100),
    role: str | None = Query(None),
    only_e2ee: bool = Query(False),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=50),
):
    """Minimal-data contact directory (omits sensitive fields such as phone numbers)."""
    stmt = (
        select(User, E2eeUserKey.key_fingerprint)
        .outerjoin(E2eeUserKey, E2eeUserKey.user_id == User.id)
        .where(User.is_active.is_(True), User.id != user.id)
    )
    count_stmt = (
        select(func.count())
        .select_from(User)
        .outerjoin(E2eeUserKey, E2eeUserKey.user_id == User.id)
        .where(User.is_active.is_(True), User.id != user.id)
    )

    if only_e2ee:
        stmt = stmt.where(E2eeUserKey.user_id.is_not(None))
        count_stmt = count_stmt.where(E2eeUserKey.user_id.is_not(None))

    if role and role in ("student", "staff", "admin"):
        stmt = stmt.where(User.role == role)
        count_stmt = count_stmt.where(User.role == role)

    if q and q.strip():
        pattern = f"%{_escape_like(q.strip())}%"
        cond = or_(
            User.full_name.ilike(pattern, escape="\\"),
            User.student_code.ilike(pattern, escape="\\"),
            User.email.ilike(pattern, escape="\\"),
        )
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)

    rows = db.execute(
        stmt.order_by(E2eeUserKey.user_id.is_(None), User.full_name.asc(), User.id.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    total = db.scalar(count_stmt) or 0

    return {
        "items": [
            {
                "id": str(u.id),
                "full_name": u.full_name,
                "email": u.email,
                "student_code": u.student_code,
                "role": u.role,
                "has_e2ee_key": fp is not None,
                "key_fingerprint": fp,
            }
            for u, fp in rows
        ],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


def _present_conversation(db: Db, conv: E2eeConversation, current_user_id: UUID) -> dict:
    peer_id = conv.user_high_id if conv.user_low_id == current_user_id else conv.user_low_id
    peer = db.get(User, peer_id)
    peer_key = db.get(E2eeUserKey, peer_id)
    last_msg = db.scalar(
        select(E2eeMessage)
        .where(E2eeMessage.conversation_id == conv.id)
        .order_by(E2eeMessage.created_at.desc(), E2eeMessage.id.desc())
        .limit(1)
    )
    msg_count = (
        db.scalar(
            select(func.count())
            .select_from(E2eeMessage)
            .where(E2eeMessage.conversation_id == conv.id)
        )
        or 0
    )
    return {
        "id": str(conv.id),
        "peer": {
            "id": str(peer.id),
            "full_name": peer.full_name,
            "email": peer.email,
            "student_code": peer.student_code,
            "role": peer.role,
            "has_e2ee_key": peer_key is not None,
            "key_fingerprint": peer_key.key_fingerprint if peer_key else None,
            "public_key_jwk": peer_key.public_key_jwk if peer_key else None,
        }
        if peer
        else None,
        "message_count": msg_count,
        "last_message_at": conv.last_message_at,
        "last_message": _present_message(last_msg, None) if last_msg else None,
        "created_at": conv.created_at,
    }


@router.get("/conversations")
def list_conversations(db: Db, user: CurrentUser):
    rows = list(
        db.scalars(
            select(E2eeConversation)
            .where(
                or_(
                    E2eeConversation.user_low_id == user.id,
                    E2eeConversation.user_high_id == user.id,
                )
            )
            .order_by(
                E2eeConversation.last_message_at.desc().nullslast(),
                E2eeConversation.created_at.desc(),
            )
            .limit(100)
        )
    )
    return {"items": [_present_conversation(db, conv, user.id) for conv in rows]}


@router.post("/conversations", status_code=201)
def create_or_get_conversation(body: ConversationCreate, request: Request, db: Db, user: CurrentUser):
    if body.peer_user_id == user.id:
        raise AppError(422, "INVALID_PEER", "Không thể tự tạo hội thoại với chính mình")
    peer = db.get(User, body.peer_user_id)
    if not peer or not peer.is_active:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy người nhận")

    if not db.get(E2eeUserKey, user.id):
        raise AppError(400, "E2EE_NOT_CONFIGURED", "Vui lòng kích hoạt khóa E2EE của bạn trước")
    if not db.get(E2eeUserKey, peer.id):
        raise AppError(
            400,
            "PEER_E2EE_NOT_CONFIGURED",
            "Người nhận chưa kích hoạt khóa mã hóa đầu-cuối E2EE",
        )

    low_id, high_id = _canonical_pair(user.id, peer.id)
    conv = db.scalar(
        select(E2eeConversation).where(
            E2eeConversation.user_low_id == low_id,
            E2eeConversation.user_high_id == high_id,
        )
    )
    if not conv:
        conv = E2eeConversation(user_low_id=low_id, user_high_id=high_id)
        db.add(conv)
        db.flush()
        record(
            db,
            user,
            "e2ee",
            conv.id,
            "E2eeConversationCreated",
            after={"peer_id": str(peer.id)},
            request=request,
        )
    return _present_conversation(db, conv, user.id)


@router.get("/conversations/{conversation_id}/messages")
def list_messages(
    conversation_id: UUID,
    request: Request,
    db: Db,
    user: CurrentUser,
    limit: int = Query(100, ge=1, le=200),
):
    conv = db.get(E2eeConversation, conversation_id)
    if not conv:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy cuộc hội thoại")
    _require_participant(db, conv, user, request, "read_conversation_messages")

    rows = db.execute(
        select(E2eeMessage, E2eeMedia)
        .outerjoin(E2eeMedia, E2eeMedia.id == E2eeMessage.media_id)
        .where(E2eeMessage.conversation_id == conv.id)
        .order_by(E2eeMessage.created_at.desc(), E2eeMessage.id.desc())
        .limit(limit)
    ).all()
    rows.reverse()

    return {
        "conversation_id": str(conv.id),
        "items": [_present_message(msg, media) for msg, media in rows],
    }


@router.post("/conversations/{conversation_id}/messages", status_code=201)
def send_message(
    conversation_id: UUID,
    body: MessageCreate,
    request: Request,
    db: Db,
    user: CurrentUser,
):
    _check_rate_limit(
        _e2ee_msg_attempts,
        str(user.id),
        _MSG_RATE_LIMIT,
        "Bạn gửi tin nhắn mã hóa quá nhanh, vui lòng thử lại sau một phút",
    )
    conv = db.get(E2eeConversation, conversation_id, with_for_update=True)
    if not conv:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy cuộc hội thoại")
    recipient_id = _require_participant(db, conv, user, request, "send_encrypted_message")

    media_obj: E2eeMedia | None = None
    if body.media_id is not None:
        media_obj = db.get(E2eeMedia, body.media_id)
        if (
            not media_obj
            or media_obj.conversation_id != conv.id
            or media_obj.uploader_id != user.id
        ):
            raise AppError(400, "INVALID_MEDIA", "Tệp mã hóa đính kèm không hợp lệ")
        if media_obj.media_kind != body.media_kind:
            raise AppError(422, "MEDIA_KIND_MISMATCH", "Loại tệp đính kèm không khớp")
        already_linked = db.scalar(
            select(E2eeMessage.id).where(E2eeMessage.media_id == media_obj.id)
        )
        if already_linked:
            raise AppError(409, "MEDIA_ALREADY_ATTACHED", "Tệp mã hóa này đã được đính kèm")

    now = utcnow()
    msg = E2eeMessage(
        conversation_id=conv.id,
        sender_id=user.id,
        recipient_id=recipient_id,
        ciphertext_b64=body.ciphertext_b64,
        msg_iv=body.msg_iv,
        wrapped_key_b64=body.wrapped_key_b64,
        wrap_iv=body.wrap_iv,
        algorithm=body.algorithm,
        media_id=media_obj.id if media_obj else None,
        media_kind=body.media_kind,
        sender_key_fingerprint=body.sender_key_fingerprint,
        recipient_key_fingerprint=body.recipient_key_fingerprint,
        created_at=now,
    )
    db.add(msg)
    conv.last_message_at = now
    db.flush()
    record(
        db,
        user,
        "e2ee",
        msg.id,
        "E2eeMessageSent",
        after={
            "conversation_id": str(conv.id),
            "media_kind": msg.media_kind,
            "ciphertext_len": len(msg.ciphertext_b64),
        },
        request=request,
    )
    return _present_message(msg, media_obj)


@router.post("/media", status_code=201)
async def upload_encrypted_media(
    request: Request,
    db: Db,
    user: CurrentUser,
    conversation_id: UUID = Form(...),
    media_kind: UploadMediaKind = Form(...),
    file: UploadFile = File(...),
):
    _check_rate_limit(
        _e2ee_media_attempts,
        str(user.id),
        _MEDIA_RATE_LIMIT,
        "Bạn tải lên tệp mã hóa quá nhanh, vui lòng thử lại sau một phút",
    )
    conv = db.get(E2eeConversation, conversation_id)
    if not conv:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy cuộc hội thoại")
    _require_participant(db, conv, user, request, "upload_encrypted_media")

    raw_ciphertext = await read_encrypted_upload(file)
    storage_name, cipher_sha256 = save_encrypted_blob(raw_ciphertext)
    media = E2eeMedia(
        conversation_id=conv.id,
        uploader_id=user.id,
        storage_name=storage_name,
        media_kind=media_kind,
        cipher_size=len(raw_ciphertext),
        cipher_sha256=cipher_sha256,
    )
    db.add(media)
    db.flush()
    record(
        db,
        user,
        "e2ee",
        media.id,
        "E2eeMediaUploaded",
        after={
            "conversation_id": str(conv.id),
            "media_kind": media_kind,
            "cipher_size": media.cipher_size,
            "cipher_sha256": cipher_sha256[:16],
        },
        request=request,
    )
    return {
        "id": str(media.id),
        "conversation_id": str(media.conversation_id),
        "storage_name": media.storage_name,
        "media_kind": media.media_kind,
        "cipher_size": media.cipher_size,
        "cipher_sha256": media.cipher_sha256,
    }


@router.get("/media/{media_id}")
def download_encrypted_media(media_id: UUID, request: Request, db: Db, user: CurrentUser):
    media = db.get(E2eeMedia, media_id)
    if not media:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tệp mã hóa")
    conv = db.get(E2eeConversation, media.conversation_id)
    if not conv:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy cuộc hội thoại")
    _require_participant(db, conv, user, request, "download_encrypted_media")

    blob_path = encrypted_blob_path(media.storage_name)
    return FileResponse(
        blob_path,
        media_type="application/octet-stream",
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "X-E2EE-Cipher-SHA256": media.cipher_sha256,
        },
    )
