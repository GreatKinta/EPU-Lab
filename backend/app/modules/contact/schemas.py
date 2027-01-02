from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

ContactCategory = Literal["GENERAL", "EQUIPMENT_ISSUE", "LOAN_SUPPORT", "OTHER"]
ContactStatus = Literal["OPEN", "IN_PROGRESS", "RESOLVED"]


class ContactCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    category: ContactCategory = "GENERAL"
    subject: str = Field(min_length=3, max_length=200)
    message: str = Field(min_length=5, max_length=3000)
    equipment_code: str | None = Field(default=None, max_length=80)

    @field_validator("subject", "message", mode="before")
    @classmethod
    def strip_required(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("equipment_code", mode="before")
    @classmethod
    def normalize_equipment_code(cls, value):
        if not isinstance(value, str):
            return value
        cleaned = value.strip().upper()
        return cleaned or None


class ContactUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: ContactStatus
    staff_reply: str | None = Field(default=None, max_length=2000)

    @field_validator("staff_reply", mode="before")
    @classmethod
    def strip_reply(cls, value):
        if not isinstance(value, str):
            return value
        cleaned = value.strip()
        return cleaned or None


class ReplyCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    body: str = Field(min_length=1, max_length=2000)
