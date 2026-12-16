from collections import defaultdict, deque
from ipaddress import ip_address
from threading import Lock
from time import monotonic
from uuid import UUID

from fastapi import APIRouter, File, Query, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func, select

from app.core.errors import AppError
from app.core.security import Admin, CurrentUser, Db, issue_token, password_hash
from app.infrastructure.files.storage import (
    delete_image,
    image_file,
    read_upload,
    save_image,
    validate_image,
)
from app.modules.audit.service import record
from app.modules.identity.models import User
from app.modules.identity.schemas import (
    LoginInput,
    PasswordChangeInput,
    ProfilePatch,
    RegisterInput,
    UserCreate,
    UserOut,
    UserPatch,
)

router = APIRouter(tags=["identity"])
_attempts = defaultdict(deque)
_register_attempts = defaultdict(deque)
_password_attempts = defaultdict(deque)
_lock = Lock()
_dummy_hash = password_hash.hash("timing-only-password-not-a-user")


def _client_key(request: Request) -> str:
    host = request.client.host if request.client else "unknown"
    forwarded = request.headers.get("x-real-ip")
    if forwarded:
        try:
            peer = ip_address(host)
            if peer.is_private or peer.is_loopback:
                return forwarded.strip()
        except ValueError:
            pass
    return host


def _check_rate_limit(bucket: defaultdict, key: str, limit: int) -> None:
    now = monotonic()
    with _lock:
        for stale in [k for k, v in bucket.items() if not v or v[-1] < now - 60]:
            del bucket[stale]
        attempts = bucket[key]
        while attempts and attempts[0] < now - 60:
            attempts.popleft()
        if len(attempts) >= limit:
            raise AppError(429, "RATE_LIMIT", "Thử lại sau một phút")
        attempts.append(now)


@router.post("/auth/login")
def login(body: LoginInput, request: Request, db: Db):
    _check_rate_limit(_attempts, _client_key(request), 10)
    user = db.scalar(select(User).where(User.email == body.email.strip().lower()))
    valid = password_hash.verify(body.password, user.password_hash if user else _dummy_hash)
    if not user or not valid or not user.is_active:
        raise AppError(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng")
    return {
        "access_token": issue_token(user),
        "token_type": "bearer",
        "user": UserOut.model_validate(user),
    }


@router.post("/auth/register", status_code=201)
def register(body: RegisterInput, request: Request, db: Db):
    _check_rate_limit(_register_attempts, _client_key(request), 5)
    if db.scalar(select(User).where(User.email == body.email)):
        raise AppError(409, "EMAIL_EXISTS", "Email đã được đăng ký")
    if db.scalar(select(User).where(User.student_code == body.student_code)):
        raise AppError(409, "STUDENT_CODE_EXISTS", "Mã sinh viên đã được đăng ký")
    user = User(
        email=body.email,
        student_code=body.student_code,
        phone=body.phone,
        full_name=body.full_name,
        role="student",
        password_hash=password_hash.hash(body.password),
    )
    db.add(user)
    db.flush()
    record(
        db,
        user,
        "user",
        user.id,
        "UserRegistered",
        after={"role": "student", "student_code": user.student_code},
    )
    return {
        "access_token": issue_token(user),
        "token_type": "bearer",
        "user": UserOut.model_validate(user),
    }


@router.get("/auth/me", response_model=UserOut)
def me(user: CurrentUser):
    return user


@router.patch("/auth/me", response_model=UserOut)
def update_profile(body: ProfilePatch, db: Db, current_user: CurrentUser):
    user = db.get(User, current_user.id, with_for_update=True)
    values = body.model_dump(exclude_unset=True)
    if "full_name" in values and values["full_name"] is None:
        raise AppError(422, "VALIDATION_ERROR", "Họ và tên không được để trống")
    if "student_code" in values and values["student_code"] is not None:
        conflict = db.scalar(
            select(User).where(
                User.student_code == values["student_code"],
                User.id != user.id,
            )
        )
        if conflict:
            raise AppError(409, "STUDENT_CODE_EXISTS", "Mã sinh viên đã được sử dụng")
    before = {
        "full_name": user.full_name,
        "student_code": user.student_code,
    }
    for key, value in values.items():
        setattr(user, key, value)
    db.flush()
    record(
        db,
        user,
        "user",
        user.id,
        "ProfileUpdated",
        before=before,
        after={"full_name": user.full_name, "student_code": user.student_code},
    )
    return user


@router.post("/auth/me/password")
def change_password(body: PasswordChangeInput, db: Db, current_user: CurrentUser):
    _check_rate_limit(_password_attempts, str(current_user.id), 10)
    user = db.get(User, current_user.id, with_for_update=True)
    if not password_hash.verify(body.current_password, user.password_hash):
        raise AppError(400, "INVALID_CURRENT_PASSWORD", "Mật khẩu hiện tại không đúng")
    if body.new_password == body.current_password:
        raise AppError(422, "SAME_PASSWORD", "Mật khẩu mới phải khác mật khẩu hiện tại")
    user.password_hash = password_hash.hash(body.new_password)
    db.flush()
    record(db, user, "user", user.id, "PasswordChanged")
    return {"status": "ok"}


@router.post("/auth/me/avatar", response_model=UserOut)
async def upload_avatar(db: Db, current_user: CurrentUser, file: UploadFile = File(...)):
    user = db.get(User, current_user.id, with_for_update=True)
    image = validate_image(await read_upload(file), file.content_type)
    old_avatar = user.avatar_path
    user.avatar_path = save_image(image, max_size=(512, 512))
    db.flush()
    record(db, user, "user", user.id, "AvatarUpdated")
    if old_avatar and old_avatar != user.avatar_path:
        delete_image(old_avatar)
    return user


@router.get("/auth/me/avatar")
def get_avatar(user: CurrentUser):
    return FileResponse(
        image_file(user.avatar_path),
        media_type="image/jpeg",
        headers={"Cache-Control": "private, max-age=300"},
    )


@router.delete("/auth/me/avatar", response_model=UserOut)
def remove_avatar(db: Db, current_user: CurrentUser):
    user = db.get(User, current_user.id, with_for_update=True)
    old_avatar = user.avatar_path
    user.avatar_path = None
    db.flush()
    record(db, user, "user", user.id, "AvatarRemoved")
    if old_avatar:
        delete_image(old_avatar)
    return user


@router.get("/users")
def users(
    db: Db, admin: Admin, page: int = Query(1, ge=1), page_size: int = Query(15, ge=1, le=100)
):
    return {
        "items": [
            UserOut.model_validate(x)
            for x in db.scalars(
                select(User)
                .order_by(User.created_at, User.id)
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        ],
        "total": db.scalar(select(func.count()).select_from(User)),
        "page": page,
        "page_size": page_size,
    }


@router.post("/users", response_model=UserOut, status_code=201)
def create_user(body: UserCreate, db: Db, admin: Admin):
    values = body.model_dump(exclude={"password"})
    user = User(**values, password_hash=password_hash.hash(body.password))
    db.add(user)
    db.flush()
    record(db, admin, "user", user.id, "UserCreated", after={"role": user.role})
    return user


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(user_id: UUID, body: UserPatch, db: Db, admin: Admin):
    user = db.get(User, user_id, with_for_update=True)
    if not user:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tài khoản")
    values = body.model_dump(exclude_unset=True)
    if any(v is None and k not in ("student_code", "phone") for k, v in values.items()):
        raise AppError(422, "VALIDATION_ERROR", "Không được đặt trường tài khoản thành null")
    if user.id == admin.id and (
        values.get("is_active") is False or values.get("role", "admin") != "admin"
    ):
        raise AppError(
            409, "SELF_LOCKOUT", "Không thể tự hạ quyền hoặc khóa tài khoản quản trị đang dùng"
        )
    if "password" in values:
        user.password_hash = password_hash.hash(values.pop("password"))
    before = {"role": user.role, "is_active": user.is_active}
    for key, value in values.items():
        setattr(user, key, value)
    record(
        db,
        admin,
        "user",
        user.id,
        "UserUpdated",
        before=before,
        after={"role": user.role, "is_active": user.is_active},
    )
    db.flush()
    return user
