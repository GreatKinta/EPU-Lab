"""add zero-knowledge e2ee messaging tables"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "g2b3c4d5e6f7"
down_revision = "f1a2b3c4d5e6"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "e2ee_user_keys",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column(
            "algorithm",
            sa.String(length=32),
            server_default=sa.text("'ECDH-P256-AES256GCM'"),
            nullable=False,
        ),
        sa.Column(
            "public_key_jwk",
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
            nullable=False,
        ),
        sa.Column("key_fingerprint", sa.String(length=64), nullable=False),
        sa.Column("encrypted_private_key", sa.Text(), nullable=False),
        sa.Column("kdf_salt", sa.String(length=64), nullable=False),
        sa.Column("kdf_iv", sa.String(length=64), nullable=False),
        sa.Column(
            "kdf_iterations",
            sa.Integer(),
            server_default=sa.text("310000"),
            nullable=False,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_e2ee_user_keys_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_e2ee_user_keys")),
    )

    op.create_table(
        "e2ee_conversations",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_low_id", sa.Uuid(), nullable=False),
        sa.Column("user_high_id", sa.Uuid(), nullable=False),
        sa.Column("last_message_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "user_low_id <> user_high_id",
            name=op.f("ck_e2ee_conversations_distinct_users"),
        ),
        sa.ForeignKeyConstraint(
            ["user_low_id"],
            ["users.id"],
            name=op.f("fk_e2ee_conversations_user_low_id_users"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_high_id"],
            ["users.id"],
            name=op.f("fk_e2ee_conversations_user_high_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_e2ee_conversations")),
        sa.UniqueConstraint("user_low_id", "user_high_id", name="uq_e2ee_conversations_pair"),
    )
    op.create_index(
        op.f("ix_e2ee_conversations_user_low_id"),
        "e2ee_conversations",
        ["user_low_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_e2ee_conversations_user_high_id"),
        "e2ee_conversations",
        ["user_high_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_e2ee_conversations_last_message_at"),
        "e2ee_conversations",
        ["last_message_at"],
        unique=False,
    )

    op.create_table(
        "e2ee_media",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("conversation_id", sa.Uuid(), nullable=False),
        sa.Column("uploader_id", sa.Uuid(), nullable=False),
        sa.Column("storage_name", sa.String(length=120), nullable=False),
        sa.Column("media_kind", sa.String(length=16), nullable=False),
        sa.Column("cipher_size", sa.Integer(), nullable=False),
        sa.Column("cipher_sha256", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "media_kind IN ('image','video','file')",
            name=op.f("ck_e2ee_media_media_kind"),
        ),
        sa.ForeignKeyConstraint(
            ["conversation_id"],
            ["e2ee_conversations.id"],
            name=op.f("fk_e2ee_media_conversation_id_e2ee_conversations"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["uploader_id"],
            ["users.id"],
            name=op.f("fk_e2ee_media_uploader_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_e2ee_media")),
        sa.UniqueConstraint("storage_name", name=op.f("uq_e2ee_media_storage_name")),
    )
    op.create_index(
        op.f("ix_e2ee_media_conversation_id"), "e2ee_media", ["conversation_id"], unique=False
    )
    op.create_index(op.f("ix_e2ee_media_uploader_id"), "e2ee_media", ["uploader_id"], unique=False)

    op.create_table(
        "e2ee_messages",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("conversation_id", sa.Uuid(), nullable=False),
        sa.Column("sender_id", sa.Uuid(), nullable=False),
        sa.Column("recipient_id", sa.Uuid(), nullable=False),
        sa.Column("ciphertext_b64", sa.Text(), nullable=False),
        sa.Column("msg_iv", sa.String(length=64), nullable=False),
        sa.Column("wrapped_key_b64", sa.Text(), nullable=False),
        sa.Column("wrap_iv", sa.String(length=64), nullable=False),
        sa.Column(
            "algorithm",
            sa.String(length=32),
            server_default=sa.text("'ECDH-P256-HKDF-AES256GCM'"),
            nullable=False,
        ),
        sa.Column("media_id", sa.Uuid(), nullable=True),
        sa.Column(
            "media_kind",
            sa.String(length=16),
            server_default=sa.text("'none'"),
            nullable=False,
        ),
        sa.Column("sender_key_fingerprint", sa.String(length=64), nullable=False),
        sa.Column("recipient_key_fingerprint", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "media_kind IN ('none','image','video','file')",
            name=op.f("ck_e2ee_messages_media_kind"),
        ),
        sa.ForeignKeyConstraint(
            ["conversation_id"],
            ["e2ee_conversations.id"],
            name=op.f("fk_e2ee_messages_conversation_id_e2ee_conversations"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["media_id"],
            ["e2ee_media.id"],
            name=op.f("fk_e2ee_messages_media_id_e2ee_media"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["recipient_id"],
            ["users.id"],
            name=op.f("fk_e2ee_messages_recipient_id_users"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["sender_id"],
            ["users.id"],
            name=op.f("fk_e2ee_messages_sender_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_e2ee_messages")),
        sa.UniqueConstraint("media_id", name=op.f("uq_e2ee_messages_media_id")),
    )
    op.create_index(
        op.f("ix_e2ee_messages_conversation_id"),
        "e2ee_messages",
        ["conversation_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_e2ee_messages_sender_id"), "e2ee_messages", ["sender_id"], unique=False
    )
    op.create_index(
        op.f("ix_e2ee_messages_recipient_id"), "e2ee_messages", ["recipient_id"], unique=False
    )
    op.create_index(
        "ix_e2ee_messages_conv_created",
        "e2ee_messages",
        ["conversation_id", "created_at"],
        unique=False,
    )


def downgrade():
    op.drop_index("ix_e2ee_messages_conv_created", table_name="e2ee_messages")
    op.drop_index(op.f("ix_e2ee_messages_recipient_id"), table_name="e2ee_messages")
    op.drop_index(op.f("ix_e2ee_messages_sender_id"), table_name="e2ee_messages")
    op.drop_index(op.f("ix_e2ee_messages_conversation_id"), table_name="e2ee_messages")
    op.drop_table("e2ee_messages")

    op.drop_index(op.f("ix_e2ee_media_uploader_id"), table_name="e2ee_media")
    op.drop_index(op.f("ix_e2ee_media_conversation_id"), table_name="e2ee_media")
    op.drop_table("e2ee_media")

    op.drop_index(op.f("ix_e2ee_conversations_last_message_at"), table_name="e2ee_conversations")
    op.drop_index(op.f("ix_e2ee_conversations_user_high_id"), table_name="e2ee_conversations")
    op.drop_index(op.f("ix_e2ee_conversations_user_low_id"), table_name="e2ee_conversations")
    op.drop_table("e2ee_conversations")

    op.drop_table("e2ee_user_keys")
