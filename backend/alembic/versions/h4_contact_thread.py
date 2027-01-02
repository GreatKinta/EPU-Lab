"""Keep the ticket as the opening message and preserve all subsequent replies."""

import sqlalchemy as sa

from alembic import op

revision = "h4_contact_thread"
down_revision = "h3_lab"


def upgrade():
    op.create_table(
        "contact_replies",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column(
            "ticket_id",
            sa.UUID,
            sa.ForeignKey("contact_messages.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("author_id", sa.UUID, sa.ForeignKey("users.id"), nullable=True),
        sa.Column("support", sa.Boolean, nullable=False),
        sa.Column("body", sa.String(2000), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_contact_reply_thread", "contact_replies", ["ticket_id", "id"])
    op.execute("""
        INSERT INTO contact_replies(ticket_id, author_id, support, body, created_at)
        SELECT id, handled_by, true, staff_reply, updated_at
        FROM contact_messages WHERE staff_reply IS NOT NULL AND btrim(staff_reply) <> ''
    """)


def downgrade():
    op.drop_table("contact_replies")
