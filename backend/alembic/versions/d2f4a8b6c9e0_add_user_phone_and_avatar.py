"""add phone and avatar_path columns to users"""

import sqlalchemy as sa

from alembic import op

revision = "d2f4a8b6c9e0"
down_revision = "c7a9d2e5f8b1"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("phone", sa.String(length=20), nullable=True))
    op.add_column("users", sa.Column("avatar_path", sa.String(length=200), nullable=True))


def downgrade():
    op.drop_column("users", "avatar_path")
    op.drop_column("users", "phone")
