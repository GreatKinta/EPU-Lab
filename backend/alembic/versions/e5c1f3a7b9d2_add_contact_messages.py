"""add contact_messages table for lab support and equipment issue reports"""

import sqlalchemy as sa

from alembic import op

revision = "e5c1f3a7b9d2"
down_revision = "d2f4a8b6c9e0"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "contact_messages",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("category", sa.String(length=30), nullable=False),
        sa.Column("subject", sa.String(length=200), nullable=False),
        sa.Column("message", sa.String(length=3000), nullable=False),
        sa.Column("equipment_code", sa.String(length=80), nullable=True),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("staff_reply", sa.String(length=2000), nullable=True),
        sa.Column("handled_by", sa.Uuid(), nullable=True),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "category IN ('GENERAL','EQUIPMENT_ISSUE','LOAN_SUPPORT','OTHER')",
            name=op.f("ck_contact_messages_category"),
        ),
        sa.CheckConstraint(
            "status IN ('OPEN','IN_PROGRESS','RESOLVED')",
            name=op.f("ck_contact_messages_status"),
        ),
        sa.ForeignKeyConstraint(
            ["handled_by"], ["users.id"], name=op.f("fk_contact_messages_handled_by_users")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_contact_messages_user_id_users")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_contact_messages")),
    )
    op.create_index(
        "ix_contact_messages_user_created",
        "contact_messages",
        ["user_id", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_contact_messages_status_created",
        "contact_messages",
        ["status", "created_at"],
        unique=False,
    )


def downgrade():
    op.drop_index("ix_contact_messages_status_created", table_name="contact_messages")
    op.drop_index("ix_contact_messages_user_created", table_name="contact_messages")
    op.drop_table("contact_messages")
