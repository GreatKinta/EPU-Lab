from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, utcnow


class E2eeUserKey(Base):
    __tablename__ = "e2ee_user_keys"

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    algorithm: Mapped[str] = mapped_column(
        String(32),
        default="ECDH-P256-AES256GCM",
        server_default=text("'ECDH-P256-AES256GCM'"),
    )
    public_key_jwk: Mapped[dict] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=False
    )
    key_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    encrypted_private_key: Mapped[str] = mapped_column(Text, nullable=False)
    kdf_salt: Mapped[str] = mapped_column(String(64), nullable=False)
    kdf_iv: Mapped[str] = mapped_column(String(64), nullable=False)
    kdf_iterations: Mapped[int] = mapped_column(
        Integer, default=310000, server_default=text("310000")
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )


class E2eeConversation(Base):
    __tablename__ = "e2ee_conversations"
    __table_args__ = (
        UniqueConstraint("user_low_id", "user_high_id", name="uq_e2ee_conversations_pair"),
        CheckConstraint("user_low_id <> user_high_id", name="distinct_users"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_low_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    user_high_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    last_message_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class E2eeMedia(Base):
    __tablename__ = "e2ee_media"
    __table_args__ = (
        CheckConstraint("media_kind IN ('image','video','file')", name="media_kind"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    conversation_id: Mapped[UUID] = mapped_column(
        ForeignKey("e2ee_conversations.id", ondelete="CASCADE"), index=True
    )
    uploader_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    storage_name: Mapped[str] = mapped_column(String(120), unique=True)
    media_kind: Mapped[str] = mapped_column(String(16))
    cipher_size: Mapped[int] = mapped_column(Integer)
    cipher_sha256: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class E2eeMessage(Base):
    __tablename__ = "e2ee_messages"
    __table_args__ = (
        CheckConstraint("media_kind IN ('none','image','video','file')", name="media_kind"),
        Index("ix_e2ee_messages_conv_created", "conversation_id", "created_at"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    conversation_id: Mapped[UUID] = mapped_column(
        ForeignKey("e2ee_conversations.id", ondelete="CASCADE"), index=True
    )
    sender_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    recipient_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    ciphertext_b64: Mapped[str] = mapped_column(Text, nullable=False)
    msg_iv: Mapped[str] = mapped_column(String(64), nullable=False)
    wrapped_key_b64: Mapped[str] = mapped_column(Text, nullable=False)
    wrap_iv: Mapped[str] = mapped_column(String(64), nullable=False)
    algorithm: Mapped[str] = mapped_column(
        String(32),
        default="ECDH-P256-HKDF-AES256GCM",
        server_default=text("'ECDH-P256-HKDF-AES256GCM'"),
    )
    media_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("e2ee_media.id", ondelete="SET NULL"), nullable=True, unique=True
    )
    media_kind: Mapped[str] = mapped_column(
        String(16), default="none", server_default=text("'none'")
    )
    sender_key_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    recipient_key_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
