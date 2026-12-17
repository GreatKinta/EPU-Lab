from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class ChatTurn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=2000)

    @field_validator("content", mode="before")
    @classmethod
    def strip_content(cls, value):
        return value.strip() if isinstance(value, str) else value


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    message: str = Field(min_length=1, max_length=1500)
    history: list[ChatTurn] = Field(default_factory=list, max_length=8)

    @field_validator("message", mode="before")
    @classmethod
    def strip_message(cls, value):
        return value.strip() if isinstance(value, str) else value


class ChatAction(BaseModel):
    label: str
    route: str
    kind: Literal["primary", "default"] = "default"


class ChatCard(BaseModel):
    type: Literal["equipment", "loan", "contact", "link"]
    title: str
    subtitle: str
    badge: str | None = None
    badge_color: str | None = None
    actions: list[ChatAction] = Field(default_factory=list)


class ChatResponse(BaseModel):
    reply: str
    engine: str
    mode: Literal["llm", "fallback"]
    fallback_reason: str | None = None
    cards: list[ChatCard] = Field(default_factory=list)
    suggestions: list[str] = Field(default_factory=list)
    requires_confirmation: bool = True


class DetectedCode(BaseModel):
    format: str
    value: str


class ExistingEquipmentMatch(BaseModel):
    id: str
    code: str
    name: str
    product_type: str
    quantity_available: int
    quantity_total: int
    unit: str
    price: str
    description: str | None = None


class ScanSuggestions(BaseModel):
    name: str | None = None
    code_candidate: str | None = None
    product_type: str | None = None
    unit: str | None = None
    description: str | None = None


class ScanResponse(BaseModel):
    engine: str
    mode_used: Literal["vision", "barcode", "ocr", "fallback"]
    raw_text: str = ""
    confidence: float | None = None
    detected_codes: list[DetectedCode] = Field(default_factory=list)
    existing_match: ExistingEquipmentMatch | None = None
    suggestions: ScanSuggestions
    requires_confirmation: bool = True
    warning: str
