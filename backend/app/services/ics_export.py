from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from itertools import groupby
from uuid import uuid5, NAMESPACE_URL
from zoneinfo import ZoneInfo

from icalendar import Calendar, Event, Timezone

from app.models.time_entry import TimeEntry

INTERNAL_TAG_PATTERN = re.compile(r"\[(?:P|T)\d{8}\]")
TITLE_LINE_PATTERN = re.compile(r"^\s*\[TITLE\]\s*(.*)$", re.IGNORECASE)


def _clean_booking_text(value: str) -> str:
    cleaned = INTERNAL_TAG_PATTERN.sub("", value)
    cleaned = re.sub(r"[ \t]{2,}", " ", cleaned)
    cleaned = re.sub(r"\s+([.,;:])", r"\1", cleaned)
    return cleaned.strip()


def _compound_description(entries: tuple[TimeEntry, ...]) -> str:
    title: str | None = None
    seen_titles: set[str] = set()
    body: list[str] = []

    for entry in entries:
        for line in _clean_booking_text(entry.final_text).splitlines():
            line = line.strip()
            if not line:
                continue
            title_match = TITLE_LINE_PATTERN.match(line)
            if title_match:
                candidate = title_match.group(1).strip()
                if not candidate or candidate in seen_titles:
                    continue
                seen_titles.add(candidate)
                if title is None:
                    title = candidate
                else:
                    body.append(f"- {candidate}")
                continue

            bullet_text = re.sub(r"^(?:[-•]|\\-)\s*", "", line).strip()
            if bullet_text:
                body.append(f"- {bullet_text}")

    return "\n".join(([f"[TITLE]{title}"] if title else []) + body)


class ExportError(ValueError):
    def __init__(self, message: str, code: str = "EXPORT_ERROR") -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class AccountDayBooking:
    local_day: date
    account_code: str
    project_name: str
    entries: tuple[TimeEntry, ...]

    @property
    def first_start(self) -> datetime:
        return min(entry.started_at for entry in self.entries)

    @property
    def duration(self) -> timedelta:
        return sum(
            (entry.ended_at - entry.started_at for entry in self.entries if entry.ended_at is not None),
            start=timedelta(),
        )

    @property
    def description(self) -> str:
        if len(self.entries) > 1:
            return _compound_description(self.entries)
        return "\n".join(_clean_booking_text(entry.final_text) for entry in self.entries if entry.final_text.strip())


def _account_day_bookings(entries: list[TimeEntry], zone: ZoneInfo) -> list[AccountDayBooking]:
    groups: dict[tuple[date, str], list[TimeEntry]] = {}
    for entry in entries:
        assert entry.project is not None
        local_day = entry.started_at.astimezone(zone).date()
        groups.setdefault((local_day, entry.project.account_code), []).append(entry)

    bookings: list[AccountDayBooking] = []
    for (local_day, account_code), group_entries in groups.items():
        project = group_entries[0].project
        assert project is not None
        bookings.append(
            AccountDayBooking(
                local_day=local_day,
                account_code=account_code,
                project_name=project.display_name,
                entries=tuple(sorted(group_entries, key=lambda item: (item.started_at, item.id))),
            )
        )
    return sorted(bookings, key=lambda booking: (booking.local_day, booking.first_start, booking.account_code))


def build_calendar(entries: list[TimeEntry], *, timezone_name: str) -> bytes:
    if not entries:
        raise ExportError("Select at least one time entry to export.", "NO_SELECTION")

    zone = ZoneInfo(timezone_name)
    calendar = Calendar()
    calendar.add("prodid", "-//Local Booking Tool//Time Tracking//EN")
    calendar.add("version", "2.0")
    calendar.add("calscale", "GREGORIAN")
    calendar.add("method", "PUBLISH")

    try:
        calendar.add_component(Timezone.from_tzinfo(zone))
    except Exception:
        pass

    for entry in entries:
        if entry.is_running or entry.ended_at is None:
            raise ExportError("Running entries cannot be exported.", "RUNNING_ENTRY")
        if entry.project is None:
            raise ExportError("Every selected entry needs a project before export.", "MISSING_PROJECT")
        if not entry.final_text.strip():
            raise ExportError("Every selected entry needs final booking text before export.", "MISSING_FINAL_TEXT")

    now_utc = datetime.now(timezone.utc)
    bookings = _account_day_bookings(entries, zone)
    for local_day, day_iterator in groupby(bookings, key=lambda booking: booking.local_day):
        day_bookings = list(day_iterator)
        cursor_utc: datetime | None = None

        for booking in day_bookings:
            original_start_utc = booking.first_start.astimezone(timezone.utc)
            event_start_utc = max(original_start_utc, cursor_utc) if cursor_utc is not None else original_start_utc
            event_end_utc = event_start_utc + booking.duration
            event = Event()
            event_uid = uuid5(
                NAMESPACE_URL,
                f"local-booking-tool:account-day:{booking.account_code}:{local_day.isoformat()}",
            )
            event.add("uid", f"{event_uid}@local-booking-tool")
            event.add("dtstamp", now_utc)
            event.add("dtstart", event_start_utc.astimezone(zone))
            event.add("dtend", event_end_utc.astimezone(zone))
            event.add("summary", booking.project_name)
            event.add("description", booking.description)
            event.add("categories", ["Time Tracking"])
            event.add("status", "CONFIRMED")
            event.add("transp", "TRANSPARENT")
            event.add("X-MICROSOFT-CDO-BUSYSTATUS", "FREE")
            calendar.add_component(event)
            cursor_utc = event_end_utc

    return calendar.to_ical()
