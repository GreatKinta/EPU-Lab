import re
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.password_policy import validate_password_strength

Role = Literal["student", "staff", "admin"]
STUDENT_CODE_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9._-]*$"
PHONE_PATTERN = r"^(?:\+84|0)[0-9]{8,10}$"


def _normalize_student_code(value):
    if not isinstance(value, str):
        return value
    cleaned = value.strip().upper()
    return cleaned or None


def _normalize_phone(value, allow_empty=True):
    if not isinstance(value, str):
        return value
    cleaned = re.sub(r"[\s.-]+", "", value.strip())
    if not cleaned and allow_empty:
        return None
    return cleaned


class LoginInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(max_length=254)
    password: str = Field(min_length=1, max_length=128)


class TwoFactorLoginInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mfa_token: str = Field(min_length=10, max_length=2048)
    code: str = Field(min_length=6, max_length=32)


class TwoFactorVerifyInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: str = Field(min_length=6, max_length=16)


class TwoFactorDisableInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    current_password: str = Field(min_length=1, max_length=128)
    code: str | None = Field(default=None, min_length=6, max_length=32)


class RegisterInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(max_length=254, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
    student_code: str = Field(min_length=2, max_length=40, pattern=STUDENT_CODE_PATTERN)
    phone: str = Field(min_length=9, max_length=20, pattern=PHONE_PATTERN)
    full_name: str = Field(min_length=1, max_length=200)
    password: str = Field(min_length=12, max_length=128)

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value):
        return value.strip().lower() if isinstance(value, str) else value

    @field_validator("student_code", mode="before")
    @classmethod
    def normalize_code(cls, value):
        return value.strip().upper() if isinstance(value, str) else value

    @field_validator("phone", mode="before")
    @classmethod
    def normalize_phone(cls, value):
        return _normalize_phone(value, allow_empty=False)

    @field_validator("full_name", mode="before")
    @classmethod
    def normalize_name(cls, value):
        return value.strip() if isinstance(value, str) else value

    @model_validator(mode="after")
    def check_password(self):
        validate_password_strength(
            self.password, email=self.email, student_code=self.student_code
        )
        return self


class ProfilePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    full_name: str | None = Field(default=None, min_length=1, max_length=200)
    phone: str | None = Field(default=None, min_length=9, max_length=20, pattern=PHONE_PATTERN)
    student_code: str | None = Field(
        default=None, min_length=2, max_length=40, pattern=STUDENT_CODE_PATTERN
    )

    @field_validator("full_name", mode="before")
    @classmethod
    def normalize_name(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("phone", mode="before")
    @classmethod
    def normalize_phone(cls, value):
        return _normalize_phone(value, allow_empty=True)

    @field_validator("student_code", mode="before")
    @classmethod
    def normalize_code(cls, value):
        return _normalize_student_code(value)


class PasswordChangeInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=12, max_length=128)

    @field_validator("new_password")
    @classmethod
    def check_strength(cls, value: str) -> str:
        return validate_password_strength(value)


class UserCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(max_length=254, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
    student_code: str | None = Field(
        default=None, min_length=2, max_length=40, pattern=STUDENT_CODE_PATTERN
    )
    phone: str | None = Field(default=None, min_length=9, max_length=20, pattern=PHONE_PATTERN)
    full_name: str = Field(min_length=1, max_length=200)
    password: str = Field(min_length=12, max_length=128)
    role: Role = "student"

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value):
        return value.strip().lower() if isinstance(value, str) else value

    @field_validator("student_code", mode="before")
    @classmethod
    def normalize_code(cls, value):
        return _normalize_student_code(value)

    @field_validator("phone", mode="before")
    @classmethod
    def normalize_phone(cls, value):
        return _normalize_phone(value, allow_empty=True)

    @field_validator("full_name", mode="before")
    @classmethod
    def normalize_name(cls, value):
        return value.strip() if isinstance(value, str) else value

    @model_validator(mode="after")
    def check_password(self):
        validate_password_strength(
            self.password, email=self.email, student_code=self.student_code
        )
        return self


class UserPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    student_code: str | None = Field(
        default=None, min_length=2, max_length=40, pattern=STUDENT_CODE_PATTERN
    )
    phone: str | None = Field(default=None, min_length=9, max_length=20, pattern=PHONE_PATTERN)
    full_name: str | None = Field(default=None, min_length=1, max_length=200)
    role: Role | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=12, max_length=128)

    @field_validator("student_code", mode="before")
    @classmethod
    def normalize_code(cls, value):
        return _normalize_student_code(value)

    @field_validator("phone", mode="before")
    @classmethod
    def normalize_phone(cls, value):
        return _normalize_phone(value, allow_empty=True)

    @field_validator("full_name", mode="before")
    @classmethod
    def normalize_name(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("password")
    @classmethod
    def check_password(cls, value: str | None) -> str | None:
        if value is not None:
            return validate_password_strength(value)
        return value


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    email: str
    student_code: str | None = None
    phone: str | None = None
    avatar_path: str | None = None
    full_name: str
    role: Role
    is_active: bool
    totp_enabled: bool = False
    failed_login_attempts: int = 0
    locked_until: datetime | None = None
    created_at: datetime


class SessionOut(BaseModel):
    id: UUID
    ip_address: str | None = None
    user_agent: str | None = None
    created_at: datetime
    expires_at: datetime
    is_current: bool = False
