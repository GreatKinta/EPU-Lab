from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Entity


class ContactMessage(Entity, Base):
    __tablename__ = "contact_messages"
    __table_args__ = (
        CheckConstraint(
            "category IN ('GENERAL','EQUIPMENT_ISSUE','LOAN_SUPPORT','OTHER')",
            name="category",
        ),
        CheckConstraint(
            "status IN ('OPEN','IN_PROGRESS','RESOLVED')",
            name="status",
        ),
        Index("ix_contact_messages_user_created", "user_id", "created_at"),
        Index("ix_contact_messages_status_created", "status", "created_at"),
    )
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    category: Mapped[str] = mapped_column(String(30), default="GENERAL")
    subject: Mapped[str] = mapped_column(String(200))
    message: Mapped[str] = mapped_column(String(3000))
    equipment_code: Mapped[str | None] = mapped_column(String(80))
    status: Mapped[str] = mapped_column(String(20), default="OPEN")
    staff_reply: Mapped[str | None] = mapped_column(String(2000))
    handled_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
