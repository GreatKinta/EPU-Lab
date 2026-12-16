from sqlalchemy import CheckConstraint, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Entity


class User(Entity, Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint("role IN ('student','staff','admin')", name="role"),)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    student_code: Mapped[str | None] = mapped_column(String(40), unique=True)
    phone: Mapped[str | None] = mapped_column(String(20))
    avatar_path: Mapped[str | None] = mapped_column(String(200))
    full_name: Mapped[str] = mapped_column(String(200))
    password_hash: Mapped[str] = mapped_column(String(500))
    role: Mapped[str] = mapped_column(String(20), default="student")
    is_active: Mapped[bool] = mapped_column(default=True)
