"""remove blockchain outbox and transaction tables"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "b4e8f1a2c3d4"
down_revision = "9975e9f1c5e5"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_index(op.f("ix_blockchain_transactions_tx_hash"), table_name="blockchain_transactions")
    op.drop_table("blockchain_transactions")
    op.drop_index("ix_outbox_poll", table_name="outbox_events")
    op.drop_table("outbox_events")


def downgrade():
    op.create_table(
        "outbox_events",
        sa.Column("aggregate_type", sa.String(length=40), nullable=False),
        sa.Column("aggregate_id", sa.Uuid(), nullable=False),
        sa.Column("event_type", sa.String(length=40), nullable=False),
        sa.Column(
            "payload",
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
            nullable=False,
        ),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("attempt_count", sa.Integer(), nullable=False),
        sa.Column("next_retry_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("locked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("processed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["aggregate_id"], ["loans.id"], name=op.f("fk_outbox_events_aggregate_id_loans")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_outbox_events")),
        sa.UniqueConstraint(
            "aggregate_id", "event_type", name=op.f("uq_outbox_events_aggregate_id")
        ),
    )
    op.create_index(
        "ix_outbox_poll", "outbox_events", ["status", "next_retry_at", "created_at"], unique=False
    )
    op.create_table(
        "blockchain_transactions",
        sa.Column("outbox_event_id", sa.Uuid(), nullable=False),
        sa.Column("loan_id", sa.Uuid(), nullable=False),
        sa.Column("operation_id", sa.String(length=66), nullable=False),
        sa.Column("event_type", sa.String(length=40), nullable=False),
        sa.Column("data_hash", sa.String(length=66), nullable=False),
        sa.Column("tx_hash", sa.String(length=66), nullable=True),
        sa.Column("raw_transaction", sa.Text(), nullable=True),
        sa.Column("nonce", sa.Integer(), nullable=True),
        sa.Column("block_number", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["loan_id"], ["loans.id"], name=op.f("fk_blockchain_transactions_loan_id_loans")
        ),
        sa.ForeignKeyConstraint(
            ["outbox_event_id"],
            ["outbox_events.id"],
            name=op.f("fk_blockchain_transactions_outbox_event_id_outbox_events"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_blockchain_transactions")),
        sa.UniqueConstraint("operation_id", name=op.f("uq_blockchain_transactions_operation_id")),
        sa.UniqueConstraint(
            "outbox_event_id", name=op.f("uq_blockchain_transactions_outbox_event_id")
        ),
    )
    op.create_index(
        op.f("ix_blockchain_transactions_tx_hash"),
        "blockchain_transactions",
        ["tx_hash"],
        unique=False,
    )
