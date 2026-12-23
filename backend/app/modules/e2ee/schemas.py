import base64
import binascii
import hashlib
import json
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MediaKind = Literal["none", "image", "video", "file"]
UploadMediaKind = Literal["image", "video", "file"]


def _decode_b64_strict(value: str, label: str, *, exact_len: int | None = None, min_len: int = 1, max_len: int = 65536) -> bytes:
    try:
        raw = base64.b64decode(value.encode("ascii"), validate=True)
    except (ValueError, binascii.Error, UnicodeEncodeError):
        raise ValueError(f"{label} phải là chuỗi Base64 hợp lệ") from None
    if exact_len is not None and len(raw) != exact_len:
        raise ValueError(f"{label} phải dài đúng {exact_len} byte")
    if len(raw) < min_len or len(raw) > max_len:
        raise ValueError(f"Kích thước {label} không hợp lệ ({len(raw)} byte)")
    return raw


def _decode_b64url_coord(value: object, axis: str) -> str:
    if not isinstance(value, str) or not value:
        raise ValueError(f"Thiếu tọa độ khóa công khai '{axis}'")
    padded = value + "=" * ((4 - len(value) % 4) % 4)
    try:
        raw = base64.urlsafe_b64decode(padded.encode("ascii"))
    except (ValueError, binascii.Error, UnicodeEncodeError):
        raise ValueError(f"Tọa độ '{axis}' của JWK không hợp lệ") from None
    if len(raw) != 32:
        raise ValueError(f"Tọa độ '{axis}' của khóa P-256 phải dài 32 byte")
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def normalize_p256_public_jwk(jwk: dict) -> dict[str, str]:
    if not isinstance(jwk, dict):
        raise ValueError("public_key_jwk phải là đối tượng JSON")
    if "d" in jwk and jwk["d"] is not None:
        raise ValueError("Tuyệt đối không được gửi khóa bí mật (trường 'd') lên máy chủ")
    if jwk.get("kty") != "EC" or jwk.get("crv") != "P-256":
        raise ValueError("Chỉ hỗ trợ khóa công khai chuẩn ECDH P-256 (kty='EC', crv='P-256')")
    x = _decode_b64url_coord(jwk.get("x"), "x")
    y = _decode_b64url_coord(jwk.get("y"), "y")
    return {"crv": "P-256", "kty": "EC", "x": x, "y": y}


def compute_jwk_fingerprint(public_jwk: dict[str, str]) -> str:
    canonical = json.dumps(
        {
            "crv": public_jwk["crv"],
            "kty": public_jwk["kty"],
            "x": public_jwk["x"],
            "y": public_jwk["y"],
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


class KeyBundleUpsert(BaseModel):
    model_config = ConfigDict(extra="forbid")

    algorithm: Literal["ECDH-P256-AES256GCM"] = "ECDH-P256-AES256GCM"
    public_key_jwk: dict
    encrypted_private_key: str = Field(min_length=40, max_length=4096)
    kdf_salt: str = Field(min_length=16, max_length=64)
    kdf_iv: str = Field(min_length=12, max_length=64)
    kdf_iterations: int = Field(default=310000, ge=100_000, le=1_000_000)

    @field_validator("public_key_jwk")
    @classmethod
    def validate_jwk(cls, value: dict) -> dict[str, str]:
        return normalize_p256_public_jwk(value)

    @field_validator("encrypted_private_key")
    @classmethod
    def validate_encrypted_pk(cls, value: str) -> str:
        _decode_b64_strict(value, "encrypted_private_key", min_len=32, max_len=2048)
        return value

    @field_validator("kdf_salt")
    @classmethod
    def validate_salt(cls, value: str) -> str:
        _decode_b64_strict(value, "kdf_salt", exact_len=16)
        return value

    @field_validator("kdf_iv")
    @classmethod
    def validate_iv(cls, value: str) -> str:
        _decode_b64_strict(value, "kdf_iv", exact_len=12)
        return value


class ConversationCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    peer_user_id: UUID


class MessageCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ciphertext_b64: str = Field(min_length=24, max_length=90_000)
    msg_iv: str = Field(min_length=12, max_length=64)
    wrapped_key_b64: str = Field(min_length=40, max_length=256)
    wrap_iv: str = Field(min_length=12, max_length=64)
    algorithm: Literal["ECDH-P256-HKDF-AES256GCM"] = "ECDH-P256-HKDF-AES256GCM"
    media_id: UUID | None = None
    media_kind: MediaKind = "none"
    sender_key_fingerprint: str = Field(min_length=64, max_length=64, pattern=r"^[0-9a-f]{64}$")
    recipient_key_fingerprint: str = Field(min_length=64, max_length=64, pattern=r"^[0-9a-f]{64}$")

    @field_validator("ciphertext_b64")
    @classmethod
    def validate_ciphertext(cls, value: str) -> str:
        _decode_b64_strict(value, "ciphertext_b64", min_len=17, max_len=65536)
        return value

    @field_validator("msg_iv")
    @classmethod
    def validate_msg_iv(cls, value: str) -> str:
        _decode_b64_strict(value, "msg_iv", exact_len=12)
        return value

    @field_validator("wrapped_key_b64")
    @classmethod
    def validate_wrapped_key(cls, value: str) -> str:
        # 32-byte AES-256 DEK + 16-byte AES-GCM authentication tag = 48 bytes
        _decode_b64_strict(value, "wrapped_key_b64", exact_len=48)
        return value

    @field_validator("wrap_iv")
    @classmethod
    def validate_wrap_iv(cls, value: str) -> str:
        _decode_b64_strict(value, "wrap_iv", exact_len=12)
        return value

    @model_validator(mode="after")
    def validate_media_pair(self):
        if self.media_id is not None and self.media_kind == "none":
            raise ValueError("media_kind không được là 'none' khi có media_id")
        if self.media_id is None and self.media_kind != "none":
            raise ValueError("Thiếu media_id tương ứng với tệp đính kèm")
        return self
