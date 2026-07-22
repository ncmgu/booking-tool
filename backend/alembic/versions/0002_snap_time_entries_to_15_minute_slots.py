"""Snap existing time entries to 15-minute slots.

Revision ID: 0002_snap_15_min_slots
Revises: 0001_initial
Create Date: 2026-07-22
"""

from collections.abc import Sequence
from datetime import datetime, timedelta, timezone
import math

import sqlalchemy as sa
from alembic import op

revision: str = "0002_snap_15_min_slots"
down_revision: str | None = "0001_initial"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SLOT_SECONDS = 15 * 60


def parse_datetime(value: object) -> datetime:
    if isinstance(value, datetime):
        parsed = value
    elif isinstance(value, str):
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    else:
        raise TypeError(f"Unsupported datetime value: {value!r}")
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def format_datetime(value: datetime) -> str:
    return value.astimezone(timezone.utc).replace(tzinfo=None).isoformat(sep=" ")


def floor_to_slot(value: datetime) -> datetime:
    timestamp = math.floor(value.timestamp() / SLOT_SECONDS) * SLOT_SECONDS
    return datetime.fromtimestamp(timestamp, tz=timezone.utc)


def ceil_to_slot(value: datetime) -> datetime:
    timestamp = math.ceil(value.timestamp() / SLOT_SECONDS) * SLOT_SECONDS
    return datetime.fromtimestamp(timestamp, tz=timezone.utc)


def upgrade() -> None:
    connection = op.get_bind()
    rows = list(connection.execute(
        sa.text("SELECT id, started_at, ended_at FROM time_entries")
    ).mappings())

    for row in rows:
        started_at = floor_to_slot(parse_datetime(row["started_at"]))
        ended_value = row["ended_at"]
        ended_at = None
        if ended_value is not None:
            ended_at = ceil_to_slot(parse_datetime(ended_value))
            if ended_at <= started_at:
                ended_at = started_at + timedelta(seconds=SLOT_SECONDS)

        connection.execute(
            sa.text(
                """
                UPDATE time_entries
                SET started_at = :started_at,
                    ended_at = :ended_at,
                    updated_at = :updated_at
                WHERE id = :entry_id
                """
            ),
            {
                "entry_id": row["id"],
                "started_at": format_datetime(started_at),
                "ended_at": format_datetime(ended_at) if ended_at is not None else None,
                "updated_at": format_datetime(datetime.now(timezone.utc)),
            },
        )


def downgrade() -> None:
    pass
