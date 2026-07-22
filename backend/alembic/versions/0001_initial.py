"""Initial schema.

Revision ID: 0001_initial
Revises:
Create Date: 2026-07-22
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0001_initial"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "projects",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("account_code", sa.String(length=10), nullable=False),
        sa.Column("customer_name", sa.String(length=255), nullable=False),
        sa.Column("display_name", sa.String(length=300), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("last_used_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("account_code"),
        sa.UniqueConstraint("display_name"),
    )
    op.create_index(op.f("ix_projects_account_code"), "projects", ["account_code"], unique=False)
    op.create_index(op.f("ix_projects_display_name"), "projects", ["display_name"], unique=False)
    op.create_index(op.f("ix_projects_id"), "projects", ["id"], unique=False)
    op.create_index(op.f("ix_projects_last_used_at"), "projects", ["last_used_at"], unique=False)

    op.create_table(
        "time_entries",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("started_at", sa.DateTime(), nullable=False),
        sa.Column("ended_at", sa.DateTime(), nullable=True),
        sa.Column("rough_notes", sa.Text(), nullable=False),
        sa.Column("generated_text", sa.Text(), nullable=True),
        sa.Column("final_text", sa.Text(), nullable=False),
        sa.Column("is_running", sa.Boolean(), nullable=False),
        sa.Column("exported_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_time_entries_ended_at"), "time_entries", ["ended_at"], unique=False)
    op.create_index(op.f("ix_time_entries_exported_at"), "time_entries", ["exported_at"], unique=False)
    op.create_index(op.f("ix_time_entries_id"), "time_entries", ["id"], unique=False)
    op.create_index(op.f("ix_time_entries_is_running"), "time_entries", ["is_running"], unique=False)
    op.create_index(op.f("ix_time_entries_project_id"), "time_entries", ["project_id"], unique=False)
    op.create_index(op.f("ix_time_entries_started_at"), "time_entries", ["started_at"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_time_entries_started_at"), table_name="time_entries")
    op.drop_index(op.f("ix_time_entries_project_id"), table_name="time_entries")
    op.drop_index(op.f("ix_time_entries_is_running"), table_name="time_entries")
    op.drop_index(op.f("ix_time_entries_id"), table_name="time_entries")
    op.drop_index(op.f("ix_time_entries_exported_at"), table_name="time_entries")
    op.drop_index(op.f("ix_time_entries_ended_at"), table_name="time_entries")
    op.drop_table("time_entries")
    op.drop_index(op.f("ix_projects_last_used_at"), table_name="projects")
    op.drop_index(op.f("ix_projects_id"), table_name="projects")
    op.drop_index(op.f("ix_projects_display_name"), table_name="projects")
    op.drop_index(op.f("ix_projects_account_code"), table_name="projects")
    op.drop_table("projects")

