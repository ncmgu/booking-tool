"""Archive projects hidden from suggestions.

Revision ID: 0003_archive_projects
Revises: 0002_snap_15_min_slots
Create Date: 2026-07-22
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003_archive_projects"
down_revision: str | None = "0002_snap_15_min_slots"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "projects",
        sa.Column("is_archived", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_index(op.f("ix_projects_is_archived"), "projects", ["is_archived"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_projects_is_archived"), table_name="projects")
    op.drop_column("projects", "is_archived")
