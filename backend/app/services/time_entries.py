from __future__ import annotations

import math
import re
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import Select, and_, or_, select
from sqlalchemy.orm import Session, joinedload

from app.database import ensure_utc, utcnow
from app.models.project import Project
from app.models.time_entry import TimeEntry
from app.services.projects import get_or_create_project, mark_project_used

ROUNDING_SLOT_SECONDS = 15 * 60
TIME_SPAN_TAG_PATTERN = re.compile(r"\[T\d{8}\]")
BREAK_TAG_PATTERN = re.compile(r"\[P\d{8}\]")


class TimeEntryError(ValueError):
    def __init__(self, message: str, code: str = "INVALID_ENTRY") -> None:
        super().__init__(message)
        self.code = code


def base_entry_query() -> Select[tuple[TimeEntry]]:
    return select(TimeEntry).options(joinedload(TimeEntry.project)).order_by(TimeEntry.started_at.desc())


def get_entry(db: Session, entry_id: int) -> TimeEntry | None:
    return db.scalar(base_entry_query().where(TimeEntry.id == entry_id))


def get_active_entry(db: Session) -> TimeEntry | None:
    return db.scalar(base_entry_query().where(TimeEntry.is_running.is_(True)))


def local_day_bounds(day: date, timezone_name: str) -> tuple[datetime, datetime]:
    zone = ZoneInfo(timezone_name)
    start_local = datetime.combine(day, time.min, zone)
    end_local = start_local + timedelta(days=1)
    return ensure_utc(start_local), ensure_utc(end_local)


def list_entries(
    db: Session,
    *,
    date_from: date | None = None,
    date_to: date | None = None,
    timezone_name: str,
) -> list[TimeEntry]:
    query = base_entry_query()
    if date_from or date_to:
        start_day = date_from or date.min
        end_day = date_to or date_from or date.max
        start_utc, _ = local_day_bounds(start_day, timezone_name)
        _, end_utc = local_day_bounds(end_day, timezone_name)
        query = query.where(
            and_(
                TimeEntry.started_at < end_utc,
                or_(TimeEntry.ended_at.is_(None), TimeEntry.ended_at > start_utc),
            )
        )
    return list(db.scalars(query).all())


def validate_time_range(started_at: datetime, ended_at: datetime | None) -> None:
    if ended_at is not None and ensure_utc(ended_at) <= ensure_utc(started_at):
        raise TimeEntryError("End time must be after start time.", "INVALID_TIME_RANGE")


def clean_final_text(value: str) -> str:
    lines: list[str] = []
    for line in value.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        cleaned = TIME_SPAN_TAG_PATTERN.sub("", line)
        cleaned = BREAK_TAG_PATTERN.sub("", cleaned)
        cleaned = re.sub(r"[ \t]{2,}", " ", cleaned)
        cleaned = re.sub(r"\s+([.,;:])", r"\1", cleaned)
        lines.append(cleaned.strip())
    return "\n".join(lines).strip()


def floor_to_slot(value: datetime) -> datetime:
    value = ensure_utc(value)
    timestamp = math.floor(value.timestamp() / ROUNDING_SLOT_SECONDS) * ROUNDING_SLOT_SECONDS
    return datetime.fromtimestamp(timestamp, tz=timezone.utc)


def ceil_to_slot(value: datetime) -> datetime:
    value = ensure_utc(value)
    timestamp = math.ceil(value.timestamp() / ROUNDING_SLOT_SECONDS) * ROUNDING_SLOT_SECONDS
    return datetime.fromtimestamp(timestamp, tz=timezone.utc)


def round_range_to_slots(started_at: datetime, ended_at: datetime) -> tuple[datetime, datetime]:
    rounded_start = floor_to_slot(started_at)
    rounded_end = ceil_to_slot(ended_at)
    if rounded_end <= rounded_start:
        rounded_end = rounded_start + timedelta(seconds=ROUNDING_SLOT_SECONDS)
    return rounded_start, rounded_end


def overlapping_entries(
    db: Session,
    *,
    started_at: datetime,
    ended_at: datetime,
    exclude_entry_id: int | None = None,
) -> list[TimeEntry]:
    start_utc = ensure_utc(started_at)
    end_utc = ensure_utc(ended_at)
    query = base_entry_query().where(
        TimeEntry.is_running.is_(False),
        TimeEntry.ended_at.is_not(None),
        TimeEntry.started_at < end_utc,
        TimeEntry.ended_at > start_utc,
    )
    if exclude_entry_id is not None:
        query = query.where(TimeEntry.id != exclude_entry_id)
    return list(db.scalars(query).all())


def ensure_no_overlap(
    db: Session,
    *,
    started_at: datetime,
    ended_at: datetime | None,
    exclude_entry_id: int | None = None,
    confirm_overlap: bool = False,
) -> None:
    if ended_at is None or confirm_overlap:
        return
    overlaps = overlapping_entries(
        db,
        started_at=started_at,
        ended_at=ended_at,
        exclude_entry_id=exclude_entry_id,
    )
    if overlaps:
        raise TimeEntryError("This entry overlaps another saved entry.", "OVERLAP")


def entries_covering_moment(
    db: Session,
    *,
    moment: datetime,
    exclude_entry_id: int | None = None,
) -> list[TimeEntry]:
    moment_utc = ensure_utc(moment)
    query = base_entry_query().where(
        TimeEntry.is_running.is_(False),
        TimeEntry.ended_at.is_not(None),
        TimeEntry.started_at <= moment_utc,
        TimeEntry.ended_at > moment_utc,
    )
    if exclude_entry_id is not None:
        query = query.where(TimeEntry.id != exclude_entry_id)
    return list(db.scalars(query).all())


def advance_to_uncovered_slot(
    db: Session,
    *,
    started_at: datetime,
    exclude_entry_id: int | None = None,
) -> datetime:
    candidate = ensure_utc(started_at)
    while True:
        covering_entries = entries_covering_moment(db, moment=candidate, exclude_entry_id=exclude_entry_id)
        next_start = max((ensure_utc(entry.ended_at) for entry in covering_entries if entry.ended_at), default=None)
        if next_start is None or next_start <= candidate:
            return candidate
        candidate = next_start


def project_for_optional_display_name(db: Session, project_display_name: str | None) -> Project | None:
    if project_display_name is None or not project_display_name.strip():
        return None
    project = get_or_create_project(db, project_display_name)
    mark_project_used(project)
    return project


def require_entry_project(entry: TimeEntry, project: Project | None = None) -> Project:
    selected_project = project or entry.project
    if selected_project is None:
        raise TimeEntryError("Select a project before stopping the timer.", "PROJECT_REQUIRED")
    return selected_project


def start_timer(db: Session, *, project_display_name: str | None, rough_notes: str) -> TimeEntry:
    if get_active_entry(db) is not None:
        raise TimeEntryError("A timer is already running.", "TIMER_ALREADY_RUNNING")
    project = project_for_optional_display_name(db, project_display_name)
    now = utcnow()
    started_at = advance_to_uncovered_slot(db, started_at=floor_to_slot(now))
    entry = TimeEntry(
        project=project,
        started_at=started_at,
        ended_at=None,
        rough_notes=rough_notes,
        generated_text=None,
        final_text=clean_final_text(rough_notes),
        is_running=True,
        created_at=now,
        updated_at=now,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return get_entry(db, entry.id) or entry


def stop_timer(
    db: Session,
    *,
    entry: TimeEntry,
    project_display_name: str | None,
    rough_notes: str | None,
    confirm_overlap: bool = False,
) -> TimeEntry:
    if not entry.is_running:
        raise TimeEntryError("This timer has already been stopped.", "TIMER_NOT_RUNNING")
    now = utcnow()
    new_notes = entry.rough_notes if rough_notes is None else rough_notes
    project = require_entry_project(entry, project_for_optional_display_name(db, project_display_name))
    validate_time_range(min(ensure_utc(entry.started_at), ensure_utc(entry.created_at)), now)
    rounded_start, rounded_end = round_range_to_slots(entry.started_at, now)
    rounded_start = advance_to_uncovered_slot(db, started_at=rounded_start, exclude_entry_id=entry.id)
    if rounded_end <= rounded_start:
        rounded_end = rounded_start + timedelta(seconds=ROUNDING_SLOT_SECONDS)
    ensure_no_overlap(
        db,
        started_at=rounded_start,
        ended_at=rounded_end,
        exclude_entry_id=entry.id,
        confirm_overlap=confirm_overlap,
    )
    entry.started_at = rounded_start
    entry.ended_at = rounded_end
    entry.project = project
    entry.rough_notes = new_notes
    if not entry.final_text.strip():
        entry.final_text = clean_final_text(new_notes)
    entry.is_running = False
    entry.updated_at = now
    mark_project_used(project)
    db.commit()
    db.refresh(entry)
    return get_entry(db, entry.id) or entry


def create_manual_entry(
    db: Session,
    *,
    project_display_name: str,
    started_at: datetime,
    ended_at: datetime,
    rough_notes: str,
    final_text: str | None,
    confirm_overlap: bool = False,
) -> TimeEntry:
    started_at = ensure_utc(started_at)
    ended_at = ensure_utc(ended_at)
    validate_time_range(started_at, ended_at)
    rounded_start, rounded_end = round_range_to_slots(started_at, ended_at)
    ensure_no_overlap(db, started_at=rounded_start, ended_at=rounded_end, confirm_overlap=confirm_overlap)
    project = get_or_create_project(db, project_display_name)
    mark_project_used(project)
    now = utcnow()
    entry = TimeEntry(
        project=project,
        started_at=rounded_start,
        ended_at=rounded_end,
        rough_notes=rough_notes,
        generated_text=None,
        final_text=clean_final_text(final_text if final_text is not None else rough_notes),
        is_running=False,
        created_at=now,
        updated_at=now,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return get_entry(db, entry.id) or entry


def update_entry(
    db: Session,
    *,
    entry: TimeEntry,
    project_display_name: str | None = None,
    started_at: datetime | None = None,
    ended_at: datetime | None = None,
    rough_notes: str | None = None,
    generated_text: str | None = None,
    final_text: str | None = None,
    confirm_overlap: bool = False,
) -> TimeEntry:
    proposed_project: Project | None = None
    proposed_start = ensure_utc(started_at) if started_at is not None else entry.started_at
    proposed_end = ensure_utc(ended_at) if ended_at is not None else entry.ended_at

    validate_time_range(proposed_start, proposed_end)
    if proposed_end is not None:
        proposed_start, proposed_end = round_range_to_slots(proposed_start, proposed_end)
    else:
        proposed_start = floor_to_slot(proposed_start)
    if not entry.is_running:
        ensure_no_overlap(
            db,
            started_at=proposed_start,
            ended_at=proposed_end,
            exclude_entry_id=entry.id,
            confirm_overlap=confirm_overlap,
        )
    if project_display_name is not None:
        proposed_project = get_or_create_project(db, project_display_name)
        mark_project_used(proposed_project)

    if proposed_end is not None and proposed_project is None and entry.project is None:
        raise TimeEntryError("Select a project before completing the timer.", "PROJECT_REQUIRED")

    if proposed_project is not None:
        entry.project = proposed_project
    if started_at is not None or proposed_end is not None:
        entry.started_at = proposed_start
    if ended_at is not None or (not entry.is_running and proposed_end is not None):
        entry.ended_at = proposed_end
        entry.is_running = proposed_end is None
    if rough_notes is not None:
        entry.rough_notes = rough_notes
    if generated_text is not None:
        entry.generated_text = clean_final_text(generated_text)
    if final_text is not None:
        entry.final_text = clean_final_text(final_text)
    entry.updated_at = utcnow()
    db.commit()
    db.refresh(entry)
    return get_entry(db, entry.id) or entry
