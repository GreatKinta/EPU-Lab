"""add student_code column to users"""

import sqlalchemy as sa

from alembic import op

revision = "c7a9d2e5f8b1"
down_revision = "b4e8f1a2c3d4"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("student_code", sa.String(length=40), nullable=True))
    op.create_unique_constraint(op.f("uq_users_student_code"), "users", ["student_code"])


def downgrade():
    op.drop_constraint(op.f("uq_users_student_code"), "users", type_="unique")
    op.drop_column("users", "student_code")
