"""Remove time-span tags from booking text.

Revision ID: 0004_remove_time_span_tags
Revises: 0003_archive_projects
Create Date: 2026-07-22
"""

from collections.abc import Sequence
import re

import sqlalchemy as sa
from alembic import op

revision: str = "0004_remove_time_span_tags"
down_revision: str | None = "0003_archive_projects"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TIME_SPAN_TAG_PATTERN = re.compile(r"\[T\d{8}\]")


def clean_final_text(value: str) -> str:
    lines: list[str] = []
    for line in value.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        cleaned = TIME_SPAN_TAG_PATTERN.sub("", line)
        cleaned = re.sub(r"[ \t]{2,}", " ", cleaned)
        cleaned = re.sub(r"\s+([.,;:])", r"\1", cleaned)
        lines.append(cleaned.strip())
    return "\n".join(lines).strip()


def upgrade() -> None:
    connection = op.get_bind()
    rows = list(connection.execute(sa.text("SELECT id, generated_text, final_text FROM time_entries")).mappings())

    for row in rows:
        generated_text = row["generated_text"]
        final_text = row["final_text"]
        cleaned_generated = clean_final_text(generated_text) if generated_text is not None else None
        cleaned_final = clean_final_text(final_text or "")
        if cleaned_generated == generated_text and cleaned_final == final_text:
            continue

        connection.execute(
            sa.text(
                """
                UPDATE time_entries
                SET generated_text = :generated_text,
                    final_text = :final_text
                WHERE id = :entry_id
                """
            ),
            {
                "entry_id": row["id"],
                "generated_text": cleaned_generated,
                "final_text": cleaned_final,
            },
        )


def downgrade() -> None:
    pass
