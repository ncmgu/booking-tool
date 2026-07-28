from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid5, NAMESPACE_URL
from zoneinfo import ZoneInfo

from icalendar import Calendar, Event, Timezone

from app.models.time_entry import TimeEntry


class ExportError(ValueError):
    def __init__(self, message: str, code: str = "EXPORT_ERROR") -> None:
        super().__init__(message)
        self.code = code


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

    now_utc = datetime.now(timezone.utc)
    for entry in entries:
        if entry.is_running or entry.ended_at is None:
            raise ExportError("Running entries cannot be exported.", "RUNNING_ENTRY")
        if entry.project is None:
            raise ExportError("Every selected entry needs a project before export.", "MISSING_PROJECT")
        if not entry.final_text.strip():
            raise ExportError("Every selected entry needs final booking text before export.", "MISSING_FINAL_TEXT")

        event = Event()
        event_uid = uuid5(NAMESPACE_URL, f"local-booking-tool:time-entry:{entry.id}")
        event.add("uid", f"{event_uid}@local-booking-tool")
        event.add("dtstamp", now_utc)
        event.add("dtstart", entry.started_at.astimezone(zone))
        event.add("dtend", entry.ended_at.astimezone(zone))
        event.add("summary", entry.project.display_name)
        event.add("description", entry.final_text)
        event.add("categories", ["Time Tracking"])
        event.add("status", "CONFIRMED")
        event.add("transp", "TRANSPARENT")
        event.add("X-MICROSOFT-CDO-BUSYSTATUS", "FREE")
        calendar.add_component(event)

    return calendar.to_ical()
