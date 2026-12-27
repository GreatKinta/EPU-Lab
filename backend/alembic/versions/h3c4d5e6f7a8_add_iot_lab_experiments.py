"""add iot lab simulation experiments table"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "h3c4d5e6f7a8"
down_revision = "g2b3c4d5e6f7"
branch_labels = None
depends_on = None


def upgrade():
    json_type = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")
    op.create_table(
        "iot_experiments",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("template_key", sa.String(length=64), nullable=False),
        sa.Column("controller_code", sa.String(length=64), nullable=False),
        sa.Column("algorithm", sa.String(length=32), nullable=False),
        sa.Column("compare_algorithm", sa.String(length=32), nullable=True),
        sa.Column("config_json", json_type, nullable=False),
        sa.Column("metrics_json", json_type, nullable=False),
        sa.Column("equipment_codes", json_type, nullable=False),
        sa.Column(
            "generated_language",
            sa.String(length=24),
            server_default=sa.text("'arduino_cpp'"),
            nullable=False,
        ),
        sa.Column("generated_code", sa.Text(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("linked_loan_id", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["owner_id"],
            ["users.id"],
            name=op.f("fk_iot_experiments_owner_id_users"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["linked_loan_id"],
            ["loans.id"],
            name=op.f("fk_iot_experiments_linked_loan_id_loans"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_iot_experiments")),
        sa.UniqueConstraint("code", name=op.f("uq_iot_experiments_code")),
    )
    op.create_index(
        op.f("ix_iot_experiments_owner_id"),
        "iot_experiments",
        ["owner_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_iot_experiments_created_at"),
        "iot_experiments",
        ["created_at"],
        unique=False,
    )


def downgrade():
    op.drop_index(op.f("ix_iot_experiments_created_at"), table_name="iot_experiments")
    op.drop_index(op.f("ix_iot_experiments_owner_id"), table_name="iot_experiments")
    op.drop_table("iot_experiments")
