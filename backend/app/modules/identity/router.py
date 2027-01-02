from collections import defaultdict, deque
from datetime import timedelta
from threading import Lock
from time import monotonic
from uuid import UUID, uuid4

from fastapi import APIRouter, File, Query, Request, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy import func, or_, select, update

from app.core.config import get_settings
from app.core.db import utcnow
from app.core.errors import AppError
from app.core.password_policy import validate_password_strength
from app.core.security import (
    REFRESH_COOKIE_NAME,
    Admin,
    CurrentUser,
    Db,
    clear_auth_cookies,
    generate_refresh_token,
    hash_refresh_token,
    issue_mfa_token,
    issue_token,
    password_hash,
    set_auth_cookies,
    verify_csrf,
    verify_mfa_token_with_jti,
)
from app.core.totp import (
    build_otpauth_uri,
    consume_backup_code,
    decrypt_secret,
    encrypt_secret,
    generate_backup_codes,
    generate_totp_secret,
    hash_backup_code,
    verify_totp,
    verify_totp_step,
)
from app.infrastructure.files.storage import (
    delete_image,
    image_file,
    read_upload,
    save_image,
    validate_image,
)
from app.modules.audit.service import extract_client_ip, extract_user_agent, record
from app.modules.identity.models import RefreshSession, User
from app.modules.identity.schemas import (
    LoginInput,
    PasswordChangeInput,
    ProfilePatch,
    RegisterInput,
    SessionOut,
    TwoFactorDisableInput,
    TwoFactorLoginInput,
    TwoFactorVerifyInput,
    UserCreate,
    UserOut,
    UserPatch,
)

router = APIRouter(tags=["identity"])
_attempts = defaultdict(deque)
_register_attempts = defaultdict(deque)
_password_attempts = defaultdict(deque)
_mfa_attempts = defaultdict(deque)
_used_mfa_jtis: dict[str, float] = {}
_used_totp_steps: dict[tuple[str, int], float] = {}
_lock = Lock()
_dummy_hash = password_hash.hash("timing-only-password-not-a-user")


def _consume_mfa_jti(jti: str) -> bool:
    now = monotonic()
    with _lock:
        for k in [key for key, exp in _used_mfa_jtis.items() if exp < now]:
            del _used_mfa_jtis[k]
        if jti in _used_mfa_jtis:
            return False
        _used_mfa_jtis[jti] = now + 310.0
        return True


def _consume_totp_step(user_id: str, step: int) -> bool:
    now = monotonic()
    key = (user_id, step)
    with _lock:
        for k in [entry for entry, exp in _used_totp_steps.items() if exp < now]:
            del _used_totp_steps[k]
        if key in _used_totp_steps:
            return False
        _used_totp_steps[key] = now + 95.0
        return True


def _client_key(request: Request) -> str:
    return extract_client_ip(request) or "unknown"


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


def _create_refresh_session(
    db: Db,
    user: User,
    request: Request,
    *,
    family_id: UUID | None = None,
) -> tuple[RefreshSession, str]:
    settings = get_settings()
    raw_token = generate_refresh_token()
    session = RefreshSession(
        user_id=user.id,
        family_id=family_id or uuid4(),
        token_hash=hash_refresh_token(raw_token),
        ip_address=extract_client_ip(request),
        user_agent=extract_user_agent(request),
        expires_at=utcnow() + timedelta(days=settings.refresh_token_days),
    )
    db.add(session)
    db.flush()
    return session, raw_token


def _revoke_user_sessions(db: Db, user_id: UUID) -> None:
    db.execute(
        update(RefreshSession)
        .where(RefreshSession.user_id == user_id, RefreshSession.revoked_at.is_(None))
        .values(revoked_at=utcnow())
    )


def _record_failed_attempt(db: Db, user: User, request: Request, reason: str) -> None:
    settings = get_settings()
    user.failed_login_attempts = int(user.failed_login_attempts or 0) + 1
    if user.failed_login_attempts >= settings.max_failed_login_attempts:
        user.locked_until = utcnow() + timedelta(minutes=settings.account_lockout_minutes)
        record(
            db,
            user,
            "security",
            user.id,
            "AccountLocked",
            after={
                "email": user.email,
                "failed_attempts": user.failed_login_attempts,
                "locked_until": user.locked_until.isoformat(),
                "reason": reason,
            },
            request=request,
            severity="CRITICAL",
        )
        db.commit()
        raise AppError(
            423,
            "ACCOUNT_LOCKED",
            f"Tài khoản tạm khóa {settings.account_lockout_minutes} phút do nhập sai quá {settings.max_failed_login_attempts} lần",
        )

    record(
        db,
        user,
        "security",
        user.id,
        "LoginFailed" if reason == "password" else "TwoFactorFailed",
        after={
            "email": user.email,
            "failed_attempts": user.failed_login_attempts,
            "reason": reason,
        },
        request=request,
        severity="WARNING",
    )
    db.commit()


@router.post("/auth/login")
def login(body: LoginInput, request: Request, response: Response, db: Db):
    _check_rate_limit(_attempts, _client_key(request), 10)
    normalized_email = body.email.strip().lower()
    user = db.scalar(select(User).where(User.email == normalized_email).with_for_update())

    now = utcnow()
    if user and user.locked_until and user.locked_until > now:
        remaining_minutes = max(1, int((user.locked_until - now).total_seconds() // 60) + 1)
        record(
            db,
            user,
            "security",
            user.id,
            "LoginBlockedLocked",
            after={"email": user.email, "locked_until": user.locked_until.isoformat()},
            request=request,
            severity="WARNING",
        )
        db.commit()
        raise AppError(
            423,
            "ACCOUNT_LOCKED",
            f"Tài khoản đang bị tạm khóa bảo mật. Vui lòng thử lại sau khoảng {remaining_minutes} phút hoặc liên hệ Quản trị viên.",
        )

    valid = password_hash.verify(body.password, user.password_hash if user else _dummy_hash)
    if not user or not valid or not user.is_active:
        if user and user.is_active:
            _record_failed_attempt(db, user, request, "password")
        raise AppError(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng")

    user.failed_login_attempts = 0
    user.locked_until = None

    if user.totp_enabled and user.totp_secret_encrypted:
        record(
            db,
            user,
            "security",
            user.id,
            "TwoFactorChallengeIssued",
            after={"email": user.email},
            request=request,
            severity="INFO",
        )
        return {
            "mfa_required": True,
            "mfa_token": issue_mfa_token(user),
        }

    issued_session, raw_refresh = _create_refresh_session(db, user, request)
    set_auth_cookies(response, request, raw_refresh)
    record(
        db,
        user,
        "security",
        user.id,
        "LoginSuccess",
        after={"email": user.email, "mfa": False},
        request=request,
        severity="INFO",
    )
    return {
        "access_token": issue_token(user, issued_session.family_id),
        "token_type": "bearer",
        "user": UserOut.model_validate(user),
    }


@router.post("/auth/login/2fa")
def login_2fa(body: TwoFactorLoginInput, request: Request, response: Response, db: Db):
    _check_rate_limit(_mfa_attempts, _client_key(request), 10)
    token_user, mfa_jti = verify_mfa_token_with_jti(body.mfa_token, db)
    user = db.get(User, token_user.id, with_for_update=True)
    if not user or not user.is_active or not user.totp_enabled or not user.totp_secret_encrypted:
        raise AppError(401, "MFA_TOKEN_INVALID", "Phiên xác thực 2FA không hợp lệ")

    now = utcnow()
    if user.locked_until and user.locked_until > now:
        raise AppError(
            423,
            "ACCOUNT_LOCKED",
            "Tài khoản đang bị tạm khóa bảo mật do xác thực sai nhiều lần.",
        )

    settings = get_settings()
    try:
        secret = decrypt_secret(user.totp_secret_encrypted, settings.jwt_secret)
    except ValueError:
        raise AppError(500, "TOTP_CONFIG_ERROR", "Lỗi cấu hình mã xác thực 2FA") from None

    used_backup = False
    matched_step = verify_totp_step(secret, body.code, window=1)
    ok = matched_step is not None
    if not ok:
        matched_backup, remaining = consume_backup_code(body.code, user.totp_backup_hashes)
        if matched_backup:
            ok = True
            used_backup = True
            user.totp_backup_hashes = remaining

    if not ok:
        _record_failed_attempt(db, user, request, "totp")
        raise AppError(401, "INVALID_2FA_CODE", "Mã xác thực 2FA hoặc mã dự phòng không đúng")

    # OWASP ASVS §2.8.3: block single-use MFA token replay and same-step TOTP replay
    if not _consume_mfa_jti(mfa_jti):
        record(
            db,
            user,
            "security",
            user.id,
            "TwoFactorReplayBlocked",
            after={"reason": "mfa_token_replayed"},
            request=request,
            severity="WARNING",
        )
        db.commit()
        raise AppError(
            401, "MFA_TOKEN_REPLAY", "Phiên xác thực 2FA đã được sử dụng, vui lòng đăng nhập lại"
        )
    if matched_step is not None and not _consume_totp_step(str(user.id), matched_step):
        record(
            db,
            user,
            "security",
            user.id,
            "TwoFactorReplayBlocked",
            after={"reason": "totp_code_replayed", "step": matched_step},
            request=request,
            severity="WARNING",
        )
        db.commit()
        raise AppError(
            401,
            "TOTP_CODE_REPLAY",
            "Mã 6 số này vừa được sử dụng, vui lòng chờ mã mới sau 30 giây",
        )

    user.failed_login_attempts = 0
    user.locked_until = None
    issued_session, raw_refresh = _create_refresh_session(db, user, request)
    set_auth_cookies(response, request, raw_refresh)
    if used_backup:
        record(
            db,
            user,
            "security",
            user.id,
            "BackupCodeUsed",
            after={"remaining_codes": len(user.totp_backup_hashes or [])},
            request=request,
            severity="WARNING",
        )
    record(
        db,
        user,
        "security",
        user.id,
        "LoginSuccess",
        after={"email": user.email, "mfa": True, "used_backup_code": used_backup},
        request=request,
        severity="INFO",
    )
    return {
        "access_token": issue_token(user, issued_session.family_id),
        "token_type": "bearer",
        "user": UserOut.model_validate(user),
    }


@router.post("/auth/register", status_code=201)
def register(body: RegisterInput, request: Request, response: Response, db: Db):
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
    issued_session, raw_refresh = _create_refresh_session(db, user, request)
    set_auth_cookies(response, request, raw_refresh)
    record(
        db,
        user,
        "user",
        user.id,
        "UserRegistered",
        after={"role": "student", "student_code": user.student_code},
        request=request,
        severity="INFO",
    )
    return {
        "access_token": issue_token(user, issued_session.family_id),
        "token_type": "bearer",
        "user": UserOut.model_validate(user),
    }


@router.post("/auth/refresh")
def refresh_session(request: Request, response: Response, db: Db):
    verify_csrf(request)
    raw_cookie = request.cookies.get(REFRESH_COOKIE_NAME)
    if not raw_cookie:
        raise AppError(401, "UNAUTHENTICATED", "Không tìm thấy phiên đăng nhập")

    token_hash = hash_refresh_token(raw_cookie)
    session = db.scalar(
        select(RefreshSession).where(RefreshSession.token_hash == token_hash).with_for_update()
    )
    if not session:
        resp = JSONResponse(
            status_code=401,
            content={
                "code": "UNAUTHENTICATED",
                "message": "Phiên đăng nhập không hợp lệ",
                "details": None,
            },
        )
        clear_auth_cookies(resp, request)
        return resp

    user = db.get(User, session.user_id, with_for_update=True)
    now = utcnow()

    # An explicitly closed device should not invalidate the user's other devices.
    if session.revoked_at is not None and session.replaced_by_id is None:
        response_expired = JSONResponse(
            status_code=401, content={"code": "SESSION_REVOKED", "message": "Phiên đã bị thu hồi"}
        )
        clear_auth_cookies(response_expired, request)
        return response_expired

    # Refresh Token Reuse Detection: an already-rotated/revoked token was replayed!
    if session.revoked_at is not None:
        db.execute(
            update(RefreshSession)
            .where(
                RefreshSession.family_id == session.family_id,
                RefreshSession.revoked_at.is_(None),
            )
            .values(revoked_at=now)
        )
        if user:
            user.token_version = int(user.token_version or 1) + 1
            record(
                db,
                user,
                "security",
                user.id,
                "RefreshTokenReuseDetected",
                after={"family_id": str(session.family_id), "replayed_session": str(session.id)},
                request=request,
                severity="CRITICAL",
            )
        db.commit()
        resp = JSONResponse(
            status_code=401,
            content={
                "code": "SESSION_COMPROMISED",
                "message": "Phát hiện tái sử dụng phiên bất thường, toàn bộ phiên liên quan đã bị thu hồi",
                "details": None,
            },
        )
        clear_auth_cookies(resp, request)
        return resp

    if user and user.locked_until and user.locked_until > now:
        record(
            db,
            user,
            "security",
            user.id,
            "RefreshBlockedLocked",
            after={"email": user.email, "locked_until": user.locked_until.isoformat()},
            request=request,
            severity="WARNING",
        )
        db.commit()
        return JSONResponse(
            status_code=423,
            content={
                "code": "ACCOUNT_LOCKED",
                "message": "Tài khoản đang bị tạm khóa bảo mật, không thể làm mới phiên.",
                "details": None,
            },
        )

    if not user or not user.is_active or session.expires_at <= now:
        session.revoked_at = now
        db.commit()
        resp = JSONResponse(
            status_code=401,
            content={
                "code": "UNAUTHENTICATED",
                "message": "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại",
                "details": None,
            },
        )
        clear_auth_cookies(resp, request)
        return resp

    issued_session, next_raw = _create_refresh_session(
        db, user, request, family_id=session.family_id
    )
    session.revoked_at = now
    session.replaced_by_id = issued_session.id
    set_auth_cookies(response, request, next_raw)
    return {
        "access_token": issue_token(user, issued_session.family_id),
        "token_type": "bearer",
        "user": UserOut.model_validate(user),
    }


@router.post("/auth/logout")
def logout(request: Request, response: Response, db: Db):
    raw_cookie = request.cookies.get(REFRESH_COOKIE_NAME)
    if raw_cookie:
        verify_csrf(request)
        session = db.scalar(
            select(RefreshSession)
            .where(RefreshSession.token_hash == hash_refresh_token(raw_cookie))
            .with_for_update()
        )
        if session and session.revoked_at is None:
            session.revoked_at = utcnow()
            user = db.get(User, session.user_id)
            if user:
                record(
                    db,
                    user,
                    "security",
                    user.id,
                    "Logout",
                    after={"session_id": str(session.id)},
                    request=request,
                    severity="INFO",
                )
    clear_auth_cookies(response, request)
    return {"status": "ok"}


@router.post("/auth/logout-all")
def logout_all(request: Request, response: Response, db: Db, current_user: CurrentUser):
    user = db.get(User, current_user.id, with_for_update=True)
    user.token_version = int(user.token_version or 1) + 1
    _revoke_user_sessions(db, user.id)
    clear_auth_cookies(response, request)
    record(
        db,
        user,
        "security",
        user.id,
        "LogoutAllSessions",
        after={"token_version": user.token_version},
        request=request,
        severity="WARNING",
    )
    return {"status": "ok"}


@router.get("/auth/sessions", response_model=list[SessionOut])
def list_sessions(request: Request, db: Db, current_user: CurrentUser):
    raw_cookie = request.cookies.get(REFRESH_COOKIE_NAME)
    current_hash = hash_refresh_token(raw_cookie) if raw_cookie else None
    now = utcnow()
    rows = db.scalars(
        select(RefreshSession)
        .where(
            RefreshSession.user_id == current_user.id,
            RefreshSession.revoked_at.is_(None),
            RefreshSession.expires_at > now,
        )
        .order_by(RefreshSession.created_at.desc())
    )
    return [
        SessionOut(
            id=row.id,
            ip_address=row.ip_address,
            user_agent=row.user_agent,
            created_at=row.created_at,
            expires_at=row.expires_at,
            is_current=bool(current_hash and row.token_hash == current_hash),
        )
        for row in rows
    ]


@router.delete("/auth/sessions/{session_id}")
def revoke_session(session_id: UUID, request: Request, db: Db, current_user: CurrentUser):
    session = db.scalar(
        select(RefreshSession)
        .where(
            RefreshSession.id == session_id,
            RefreshSession.user_id == current_user.id,
        )
        .with_for_update()
    )
    if not session:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy phiên đăng nhập")
    # The list may still reference an earlier refresh row for the same device.
    changed = db.execute(
        update(RefreshSession)
        .where(
            RefreshSession.user_id == current_user.id,
            RefreshSession.family_id == session.family_id,
            RefreshSession.revoked_at.is_(None),
        )
        .values(revoked_at=utcnow())
    )
    if changed.rowcount:
        record(
            db,
            current_user,
            "security",
            current_user.id,
            "SessionRevoked",
            after={"session_id": str(session.id)},
            request=request,
            severity="INFO",
        )
    return {"status": "ok"}


@router.get("/auth/me", response_model=UserOut)
def me(user: CurrentUser):
    return user


@router.patch("/auth/me", response_model=UserOut)
def update_profile(body: ProfilePatch, request: Request, db: Db, current_user: CurrentUser):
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
        request=request,
    )
    return user


@router.post("/auth/me/password")
def change_password(
    body: PasswordChangeInput,
    request: Request,
    response: Response,
    db: Db,
    current_user: CurrentUser,
):
    _check_rate_limit(_password_attempts, str(current_user.id), 10)
    user = db.get(User, current_user.id, with_for_update=True)
    if not password_hash.verify(body.current_password, user.password_hash):
        raise AppError(400, "INVALID_CURRENT_PASSWORD", "Mật khẩu hiện tại không đúng")
    if body.new_password == body.current_password:
        raise AppError(422, "SAME_PASSWORD", "Mật khẩu mới phải khác mật khẩu hiện tại")
    try:
        validate_password_strength(
            body.new_password, email=user.email, student_code=user.student_code
        )
    except ValueError as exc:
        raise AppError(422, "WEAK_PASSWORD", str(exc)) from None

    user.password_hash = password_hash.hash(body.new_password)
    user.token_version = int(user.token_version or 1) + 1
    _revoke_user_sessions(db, user.id)
    issued_session, raw_refresh = _create_refresh_session(db, user, request)
    set_auth_cookies(response, request, raw_refresh)
    db.flush()
    record(
        db,
        user,
        "security",
        user.id,
        "PasswordChanged",
        after={"token_version": user.token_version, "revoked_old_sessions": True},
        request=request,
        severity="WARNING",
    )
    return {
        "status": "ok",
        "access_token": issue_token(user, issued_session.family_id),
        "token_type": "bearer",
    }


@router.post("/auth/me/2fa/setup")
def setup_2fa(request: Request, db: Db, current_user: CurrentUser):
    user = db.get(User, current_user.id, with_for_update=True)
    if user.totp_enabled:
        raise AppError(409, "TWO_FACTOR_ALREADY_ENABLED", "Xác thực 2 lớp (2FA) đã được bật")
    settings = get_settings()
    secret = generate_totp_secret()
    user.totp_secret_encrypted = encrypt_secret(secret, settings.jwt_secret)
    db.flush()
    record(
        db,
        user,
        "security",
        user.id,
        "TwoFactorSetupStarted",
        request=request,
        severity="INFO",
    )
    return {
        "secret": secret,
        "otpauth_uri": build_otpauth_uri(secret, user.email, issuer="EPU Lab"),
    }


@router.post("/auth/me/2fa/enable")
def enable_2fa(body: TwoFactorVerifyInput, request: Request, db: Db, current_user: CurrentUser):
    user = db.get(User, current_user.id, with_for_update=True)
    if user.totp_enabled:
        raise AppError(409, "TWO_FACTOR_ALREADY_ENABLED", "Xác thực 2 lớp (2FA) đã được bật")
    if not user.totp_secret_encrypted:
        raise AppError(400, "TWO_FACTOR_NOT_INITIALIZED", "Vui lòng bấm Thiết lập 2FA trước")
    settings = get_settings()
    try:
        secret = decrypt_secret(user.totp_secret_encrypted, settings.jwt_secret)
    except ValueError:
        raise AppError(400, "TWO_FACTOR_NOT_INITIALIZED", "Vui lòng thiết lập lại mã 2FA") from None

    if not verify_totp(secret, body.code, window=1):
        raise AppError(400, "INVALID_2FA_CODE", "Mã xác thực 6 số không đúng, vui lòng thử lại")

    backup_codes = generate_backup_codes(8)
    user.totp_enabled = True
    user.totp_backup_hashes = [hash_backup_code(c) for c in backup_codes]
    db.flush()
    record(
        db,
        user,
        "security",
        user.id,
        "TwoFactorEnabled",
        after={"backup_codes_issued": len(backup_codes)},
        request=request,
        severity="WARNING",
    )
    return {
        "status": "ok",
        "totp_enabled": True,
        "backup_codes": backup_codes,
    }


@router.post("/auth/me/2fa/disable")
def disable_2fa(
    body: TwoFactorDisableInput,
    request: Request,
    response: Response,
    db: Db,
    current_user: CurrentUser,
):
    user = db.get(User, current_user.id, with_for_update=True)
    if not user.totp_enabled:
        raise AppError(400, "TWO_FACTOR_NOT_ENABLED", "Tài khoản chưa bật xác thực 2 lớp")
    if not password_hash.verify(body.current_password, user.password_hash):
        raise AppError(400, "INVALID_CURRENT_PASSWORD", "Mật khẩu hiện tại không đúng")
    if body.code and user.totp_secret_encrypted:
        secret = decrypt_secret(user.totp_secret_encrypted, get_settings().jwt_secret)
        if not verify_totp(secret, body.code, window=1):
            matched_backup, _ = consume_backup_code(body.code, user.totp_backup_hashes)
            if not matched_backup:
                raise AppError(400, "INVALID_2FA_CODE", "Mã xác thực 2FA không đúng")

    user.totp_enabled = False
    user.totp_secret_encrypted = None
    user.totp_backup_hashes = None
    user.token_version = int(user.token_version or 1) + 1
    _revoke_user_sessions(db, user.id)
    issued_session, raw_refresh = _create_refresh_session(db, user, request)
    set_auth_cookies(response, request, raw_refresh)
    db.flush()
    record(
        db,
        user,
        "security",
        user.id,
        "TwoFactorDisabled",
        after={"token_version": user.token_version},
        request=request,
        severity="WARNING",
    )
    return {
        "status": "ok",
        "totp_enabled": False,
        "access_token": issue_token(user, issued_session.family_id),
        "token_type": "bearer",
    }


@router.post("/auth/me/avatar", response_model=UserOut)
async def upload_avatar(
    request: Request, db: Db, current_user: CurrentUser, file: UploadFile = File(...)
):
    user = db.get(User, current_user.id, with_for_update=True)
    image = validate_image(await read_upload(file), file.content_type)
    old_avatar = user.avatar_path
    user.avatar_path = save_image(image, max_size=(512, 512))
    db.flush()
    record(db, user, "user", user.id, "AvatarUpdated", request=request)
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
def remove_avatar(request: Request, db: Db, current_user: CurrentUser):
    user = db.get(User, current_user.id, with_for_update=True)
    old_avatar = user.avatar_path
    user.avatar_path = None
    db.flush()
    record(db, user, "user", user.id, "AvatarRemoved", request=request)
    if old_avatar:
        delete_image(old_avatar)
    return user


@router.get("/users")
def users(
    db: Db,
    admin: Admin,
    page: int = Query(1, ge=1),
    page_size: int = Query(15, ge=1, le=100),
    q: str | None = Query(None, max_length=120),
    role: str | None = Query(None),
):
    stmt = select(User)
    count_stmt = select(func.count()).select_from(User)
    if role and role in ("student", "staff", "admin"):
        stmt = stmt.where(User.role == role)
        count_stmt = count_stmt.where(User.role == role)
    if q and q.strip():
        escaped = q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{escaped}%"
        cond = or_(
            User.full_name.ilike(pattern, escape="\\"),
            User.email.ilike(pattern, escape="\\"),
            User.student_code.ilike(pattern, escape="\\"),
            User.phone.ilike(pattern, escape="\\"),
        )
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)
    return {
        "items": [
            UserOut.model_validate(x)
            for x in db.scalars(
                stmt.order_by(User.created_at, User.id)
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        ],
        "total": db.scalar(count_stmt),
        "page": page,
        "page_size": page_size,
    }


@router.post("/users", response_model=UserOut, status_code=201)
def create_user(body: UserCreate, request: Request, db: Db, admin: Admin):
    values = body.model_dump(exclude={"password"})
    user = User(**values, password_hash=password_hash.hash(body.password))
    db.add(user)
    db.flush()
    record(db, admin, "user", user.id, "UserCreated", after={"role": user.role}, request=request)
    return user


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(user_id: UUID, body: UserPatch, request: Request, db: Db, admin: Admin):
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

    should_revoke = False
    if "password" in values:
        new_pw = values.pop("password")
        try:
            validate_password_strength(
                new_pw,
                email=user.email,
                student_code=values.get("student_code", user.student_code),
            )
        except ValueError as exc:
            raise AppError(422, "WEAK_PASSWORD", str(exc)) from None
        user.password_hash = password_hash.hash(new_pw)
        should_revoke = True

    if ("role" in values and values["role"] != user.role) or values.get("is_active") is False:
        should_revoke = True

    before = {"role": user.role, "is_active": user.is_active}
    for key, value in values.items():
        setattr(user, key, value)

    if should_revoke:
        user.token_version = int(user.token_version or 1) + 1
        _revoke_user_sessions(db, user.id)

    record(
        db,
        admin,
        "user",
        user.id,
        "UserUpdated",
        before=before,
        after={
            "role": user.role,
            "is_active": user.is_active,
            "sessions_revoked": should_revoke,
        },
        request=request,
        severity="WARNING" if should_revoke else "INFO",
    )
    db.flush()
    return user


@router.post("/users/{user_id}/unlock", response_model=UserOut)
def unlock_user(user_id: UUID, request: Request, db: Db, admin: Admin):
    user = db.get(User, user_id, with_for_update=True)
    if not user:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tài khoản")
    before = {
        "failed_login_attempts": user.failed_login_attempts,
        "locked_until": user.locked_until.isoformat() if user.locked_until else None,
    }
    user.failed_login_attempts = 0
    user.locked_until = None
    db.flush()
    record(
        db,
        admin,
        "security",
        user.id,
        "AccountUnlocked",
        before=before,
        after={"email": user.email, "failed_login_attempts": 0, "locked_until": None},
        request=request,
        severity="WARNING",
    )
    return user
