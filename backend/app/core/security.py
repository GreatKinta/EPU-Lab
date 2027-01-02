import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated
from urllib.parse import urlparse
from uuid import UUID, uuid4

import jwt
from fastapi import Depends, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pwdlib import PasswordHash
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db
from app.core.errors import AppError
from app.modules.audit.service import record
from app.modules.identity.models import RefreshSession, User

password_hash = PasswordHash.recommended()
bearer = HTTPBearer(auto_error=False)
Db = Annotated[Session, Depends(get_db, scope="function")]

REFRESH_COOKIE_NAME = "epulab_refresh"
CSRF_COOKIE_NAME = "epulab_csrf"
_MFA_TOKEN_MINUTES = 5


def issue_token(user: User, family_id: UUID) -> str:
    settings = get_settings()
    now = datetime.now(UTC)
    return jwt.encode(
        {
            "sub": str(user.id),
            "jti": str(uuid4()),
            "sid": str(family_id),
            "tv": int(user.token_version or 1),
            "iat": now,
            "exp": now + timedelta(minutes=settings.access_token_minutes),
            "iss": "labchain",
            "aud": "labchain-web",
        },
        settings.jwt_secret,
        algorithm="HS256",
    )


def issue_mfa_token(user: User) -> str:
    settings = get_settings()
    now = datetime.now(UTC)
    return jwt.encode(
        {
            "sub": str(user.id),
            "jti": str(uuid4()),
            "tv": int(user.token_version or 1),
            "purpose": "mfa_challenge",
            "iat": now,
            "exp": now + timedelta(minutes=_MFA_TOKEN_MINUTES),
            "iss": "labchain",
            "aud": "labchain-mfa",
        },
        settings.jwt_secret,
        algorithm="HS256",
    )


def verify_mfa_token_with_jti(token: str, db: Session) -> tuple[User, str]:
    try:
        payload = jwt.decode(
            token,
            get_settings().jwt_secret,
            algorithms=["HS256"],
            audience="labchain-mfa",
            issuer="labchain",
            options={"require": ["sub", "jti", "exp", "iat", "purpose", "tv"]},
        )
        if payload.get("purpose") != "mfa_challenge":
            raise ValueError()
        user = db.get(User, UUID(payload["sub"]))
        if not user or not user.is_active or int(payload["tv"]) != int(user.token_version or 1):
            raise ValueError()
        return user, str(payload["jti"])
    except (jwt.InvalidTokenError, ValueError, TypeError, KeyError):
        raise AppError(
            401, "MFA_TOKEN_INVALID", "Phiên xác thực 2FA đã hết hạn, vui lòng đăng nhập lại"
        ) from None


def verify_mfa_token(token: str, db: Session) -> User:
    user, _ = verify_mfa_token_with_jti(token, db)
    return user


def generate_refresh_token() -> str:
    return secrets.token_urlsafe(36)


def hash_refresh_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _is_https_request(request: Request) -> bool:
    proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "").split(",")[0]
    return proto.strip().lower() == "https" or get_settings().app_env == "production"


def set_auth_cookies(response: Response, request: Request, raw_refresh_token: str) -> str:
    settings = get_settings()
    max_age = settings.refresh_token_days * 24 * 60 * 60
    secure = _is_https_request(request)
    csrf_token = secrets.token_urlsafe(24)

    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=raw_refresh_token,
        max_age=max_age,
        httponly=True,
        secure=secure,
        samesite="lax",
        path="/api/v1/auth",
    )
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=csrf_token,
        max_age=max_age,
        httponly=False,
        secure=secure,
        samesite="lax",
        path="/",
    )
    return csrf_token


def clear_auth_cookies(response: Response, request: Request) -> None:
    secure = _is_https_request(request)
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        path="/api/v1/auth",
        httponly=True,
        secure=secure,
        samesite="lax",
    )
    response.delete_cookie(
        key=CSRF_COOKIE_NAME,
        path="/",
        httponly=False,
        secure=secure,
        samesite="lax",
    )


def verify_csrf(request: Request) -> None:
    """Enforce Double-Submit CSRF token + Origin allowlist on cookie-authenticated endpoints."""
    cookie_csrf = request.cookies.get(CSRF_COOKIE_NAME) or ""
    header_csrf = request.headers.get("x-csrf-token") or ""
    if not cookie_csrf or not header_csrf or not hmac.compare_digest(cookie_csrf, header_csrf):
        raise AppError(403, "CSRF_FAILED", "Thiếu hoặc sai mã bảo vệ chống giả mạo CSRF")

    origin = (request.headers.get("origin") or "").strip()
    if origin:
        settings = get_settings()
        allowed = {o.rstrip("/").lower() for o in settings.cors_origins}
        origin_norm = origin.rstrip("/").lower()
        host = (request.headers.get("host") or request.url.netloc or "").strip().lower()
        origin_netloc = urlparse(origin_norm).netloc.lower()
        if origin_norm not in allowed and (not host or origin_netloc != host):
            raise AppError(403, "CSRF_ORIGIN_MISMATCH", "Nguồn yêu cầu không được phép")


def get_user(
    request: Request,
    db: Db,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
):
    try:
        if not credentials:
            raise ValueError()
        payload = jwt.decode(
            credentials.credentials,
            get_settings().jwt_secret,
            algorithms=["HS256"],
            audience="labchain-web",
            issuer="labchain",
            options={"require": ["sub", "exp", "iat", "tv", "sid"]},
        )
        user = db.get(User, UUID(payload["sub"]))
        if not user or not user.is_active:
            raise ValueError()
        if int(payload["tv"]) != int(user.token_version or 1):
            raise ValueError()
        # Family stays stable across refresh rotation. Revocation takes effect on the next request.
        active = db.scalar(
            select(RefreshSession.id)
            .where(
                RefreshSession.user_id == user.id,
                RefreshSession.family_id == UUID(payload["sid"]),
                RefreshSession.revoked_at.is_(None),
                RefreshSession.expires_at > datetime.now(UTC),
            )
            .limit(1)
        )
        if active is None:
            raise ValueError()
        selected = request.headers.get("X-Lab-Role") or user.role
        if selected != user.role:
            from app.lab import LabRole

            if db.get(LabRole, (user.id, selected)) is None:
                record(
                    db,
                    user,
                    "lab",
                    user.id,
                    "LabAccessDenied",
                    after={"operation": "select_role", "role": user.role, "outcome": "denied"},
                    severity="WARNING",
                )
                db.commit()
                raise AppError(403, "ROLE_REVOKED", "Vai trò chưa được cấp")
        user.active_role = selected
        return user
    except (jwt.InvalidTokenError, ValueError, TypeError, KeyError):
        raise AppError(401, "UNAUTHENTICATED", "Vui lòng đăng nhập lại") from None


CurrentUser = Annotated[User, Depends(get_user)]


def require_staff(user: CurrentUser, request: Request, db: Db):
    if getattr(user, "active_role", user.role) not in ("staff", "admin"):
        record(
            db,
            user,
            "security",
            user.id,
            "AccessDenied",
            after={"path": request.url.path, "method": request.method, "required": "staff"},
            request=request,
            severity="WARNING",
        )
        db.commit()
        raise AppError(403, "FORBIDDEN", "Chỉ cán bộ được thực hiện thao tác này")
    return user


def require_admin(user: CurrentUser, request: Request, db: Db):
    if getattr(user, "active_role", user.role) != "admin":
        record(
            db,
            user,
            "security",
            user.id,
            "AccessDenied",
            after={"path": request.url.path, "method": request.method, "required": "admin"},
            request=request,
            severity="WARNING",
        )
        db.commit()
        raise AppError(403, "FORBIDDEN", "Chỉ quản trị viên được thực hiện thao tác này")
    return user


Staff = Annotated[User, Depends(require_staff)]
Admin = Annotated[User, Depends(require_admin)]
