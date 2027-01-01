"""Additive IoT lab data; preserve existing account roles."""

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import op

revision = "h3_lab"
down_revision = "g2b3c4d5e6f7"


def upgrade():
    op.create_table(
        "lab_roles",
        sa.Column(
            "account", sa.UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("role", sa.String(16), primary_key=True),
    )
    op.create_table(
        "lab_records",
        sa.Column("id", sa.UUID, primary_key=True),
        sa.Column("owner", sa.UUID, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("parent", sa.UUID),
        sa.Column("data", JSONB, nullable=False),
        sa.Column("created", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_lab_kind_owner", "lab_records", ["kind", "owner"])
    op.create_index("ix_lab_parent", "lab_records", ["parent"])


def downgrade():
    op.drop_table("lab_records")
    op.drop_table("lab_roles")
