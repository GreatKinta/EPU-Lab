from uuid import UUID

from sqlalchemy import JSON, ForeignKey, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Entity


class IoTExperiment(Entity, Base):
    __tablename__ = "iot_experiments"

    code: Mapped[str] = mapped_column(String(32), unique=True)
    owner_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(200))
    template_key: Mapped[str] = mapped_column(String(64))
    controller_code: Mapped[str] = mapped_column(String(64))
    algorithm: Mapped[str] = mapped_column(String(32))
    compare_algorithm: Mapped[str | None] = mapped_column(String(32), nullable=True)
    config_json: Mapped[dict] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=False
    )
    metrics_json: Mapped[dict] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=False
    )
    equipment_codes: Mapped[list] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=False
    )
    generated_language: Mapped[str] = mapped_column(
        String(24), default="arduino_cpp", server_default=text("'arduino_cpp'")
    )
    generated_code: Mapped[str] = mapped_column(Text, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    linked_loan_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("loans.id", ondelete="SET NULL"), nullable=True
    )
