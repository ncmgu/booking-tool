from __future__ import annotations

from datetime import date, datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_app_settings, get_ollama_service
from app.config import Settings
from app.database import get_db, utcnow
from app.models.project import Project
from app.models.time_entry import TimeEntry
from app.schemas.project import ProjectCreate, ProjectRead
from app.schemas.time_entry import (
    ExportRequest,
    GenerateTextRequest,
    HealthRead,
    ManualEntryRequest,
    OllamaStatus,
    SystemInstructionRead,
    SystemInstructionUpdate,
    TimeEntryRead,
    TimeEntryUpdate,
    TimerStartRequest,
    TimerStopRequest,
)
from app.services.ics_export import ExportError, build_calendar
from app.services.ollama import OllamaError, OllamaService
from app.services.app_settings import (
    get_effective_system_instruction,
    has_custom_system_instruction,
    save_system_instruction_override,
)
from app.services.projects import archive_project, get_or_create_project, list_project_suggestions
from app.services.time_entries import (
    TimeEntryError,
    clean_final_text,
    create_manual_entry,
    get_active_entry,
    get_entry,
    list_entries,
    start_timer,
    stop_timer,
    update_entry,
)

router = APIRouter(prefix="/api")


def export_filename(exported_at: datetime, timezone_name: str) -> str:
    zone = ZoneInfo(timezone_name)
    local_date = exported_at.astimezone(zone).date().isoformat()
    return f"time-bookings-{local_date}.ics"


def api_error(status_code: int, message: str, code: str) -> HTTPException:
    return HTTPException(status_code=status_code, detail={"message": message, "code": code})


def translate_value_error(exc: ValueError) -> HTTPException:
    if isinstance(exc, TimeEntryError):
        status_code = status.HTTP_409_CONFLICT if exc.code in {"OVERLAP", "TIMER_ALREADY_RUNNING"} else 422
        return api_error(status_code, str(exc), exc.code)
    if isinstance(exc, ExportError):
        return api_error(422, str(exc), exc.code)
    return api_error(422, str(exc), "VALIDATION_ERROR")


@router.get("/health", response_model=HealthRead)
def health(
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
) -> HealthRead:
    return HealthRead(
        status="ok",
        timezone=settings.app_timezone,
        system_instruction=get_effective_system_instruction(db, settings),
        system_instruction_is_custom=has_custom_system_instruction(db),
    )


@router.put("/settings/system-instruction", response_model=SystemInstructionRead)
def put_system_instruction(
    payload: SystemInstructionUpdate,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
) -> SystemInstructionRead:
    save_system_instruction_override(db, payload.system_instruction)
    return SystemInstructionRead(
        system_instruction=get_effective_system_instruction(db, settings),
        is_custom=has_custom_system_instruction(db),
    )


@router.get("/ollama/status", response_model=OllamaStatus)
async def ollama_status(service: OllamaService = Depends(get_ollama_service)) -> OllamaStatus:
    status_data = await service.status()
    return OllamaStatus(
        available=status_data.available,
        model=status_data.model,
        model_exists=status_data.model_exists,
        message=status_data.message,
    )


@router.get("/projects", response_model=list[ProjectRead])
def projects(
    q: str | None = Query(default=None, max_length=300),
    db: Session = Depends(get_db),
) -> list[ProjectRead]:
    return list_project_suggestions(db, q)


@router.post("/projects", response_model=ProjectRead, status_code=status.HTTP_201_CREATED)
def create_project(payload: ProjectCreate, db: Session = Depends(get_db)) -> ProjectRead:
    try:
        project = get_or_create_project(db, payload.display_name, mark_used=False)
    except ValueError as exc:
        raise translate_value_error(exc) from exc
    db.commit()
    db.refresh(project)
    return project


@router.delete("/projects/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(project_id: int, db: Session = Depends(get_db)) -> Response:
    project = db.get(Project, project_id)
    if project is None:
        raise api_error(404, "Project not found.", "NOT_FOUND")
    archive_project(project)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/time-entries", response_model=list[TimeEntryRead])
def time_entries(
    date_from: date | None = None,
    date_to: date | None = None,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
) -> list[TimeEntryRead]:
    return list_entries(db, date_from=date_from, date_to=date_to, timezone_name=settings.app_timezone)


@router.post("/time-entries/start", response_model=TimeEntryRead, status_code=status.HTTP_201_CREATED)
def start_time_entry(payload: TimerStartRequest, db: Session = Depends(get_db)) -> TimeEntryRead:
    try:
        return start_timer(db, project_display_name=payload.project_display_name, rough_notes=payload.rough_notes)
    except ValueError as exc:
        raise translate_value_error(exc) from exc


@router.post("/time-entries/manual", response_model=TimeEntryRead, status_code=status.HTTP_201_CREATED)
def manual_time_entry(payload: ManualEntryRequest, db: Session = Depends(get_db)) -> TimeEntryRead:
    try:
        return create_manual_entry(
            db,
            project_display_name=payload.project_display_name,
            started_at=payload.started_at,
            ended_at=payload.ended_at,
            rough_notes=payload.rough_notes,
            final_text=payload.final_text,
            confirm_overlap=payload.confirm_overlap,
        )
    except ValueError as exc:
        raise translate_value_error(exc) from exc


@router.post("/time-entries/{entry_id}/stop", response_model=TimeEntryRead)
def stop_time_entry(entry_id: int, payload: TimerStopRequest, db: Session = Depends(get_db)) -> TimeEntryRead:
    entry = get_entry(db, entry_id)
    if entry is None:
        raise api_error(404, "Time entry not found.", "NOT_FOUND")
    try:
        return stop_timer(
            db,
            entry=entry,
            project_display_name=payload.project_display_name,
            rough_notes=payload.rough_notes,
            confirm_overlap=payload.confirm_overlap,
        )
    except ValueError as exc:
        raise translate_value_error(exc) from exc


@router.post("/time-entries/{entry_id}/discard", status_code=status.HTTP_204_NO_CONTENT)
def discard_time_entry(entry_id: int, db: Session = Depends(get_db)) -> Response:
    entry = get_active_entry(db)
    if entry is None or entry.id != entry_id:
        raise api_error(404, "Active timer not found.", "NOT_FOUND")
    db.delete(entry)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.patch("/time-entries/{entry_id}", response_model=TimeEntryRead)
def patch_time_entry(entry_id: int, payload: TimeEntryUpdate, db: Session = Depends(get_db)) -> TimeEntryRead:
    entry = get_entry(db, entry_id)
    if entry is None:
        raise api_error(404, "Time entry not found.", "NOT_FOUND")
    data = payload.model_dump(exclude_unset=True)
    try:
        return update_entry(db, entry=entry, **data)
    except ValueError as exc:
        raise translate_value_error(exc) from exc


@router.delete("/time-entries/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_time_entry(entry_id: int, db: Session = Depends(get_db)) -> Response:
    entry = db.get(TimeEntry, entry_id)
    if entry is None:
        raise api_error(404, "Time entry not found.", "NOT_FOUND")
    db.delete(entry)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/time-entries/{entry_id}/generate-text", response_model=TimeEntryRead)
async def generate_text_for_entry(
    entry_id: int,
    payload: GenerateTextRequest | None = None,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
    service: OllamaService = Depends(get_ollama_service),
) -> TimeEntryRead:
    entry = get_entry(db, entry_id)
    if entry is None:
        raise api_error(404, "Time entry not found.", "NOT_FOUND")
    if entry.project is None:
        raise api_error(422, "Select a project before generating booking text.", "PROJECT_REQUIRED")
    try:
        requested_instruction = payload.system_instruction if payload and payload.system_instruction else None
        system_instruction = (
            requested_instruction
            if requested_instruction and requested_instruction.strip()
            else get_effective_system_instruction(db, settings)
        )
        generated = await service.generate_text(
            project_display_name=entry.project.display_name,
            rough_notes=entry.rough_notes,
            system_instruction=system_instruction,
        )
    except OllamaError as exc:
        raise api_error(503, str(exc), "OLLAMA_ERROR") from exc

    generated = clean_final_text(generated)
    entry.generated_text = generated
    entry.final_text = generated
    entry.updated_at = utcnow()
    db.commit()
    db.refresh(entry)
    return get_entry(db, entry.id) or entry


@router.post("/time-entries/export")
def export_time_entries(
    payload: ExportRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
) -> Response:
    entries = list(
        db.scalars(
            select(TimeEntry)
            .where(TimeEntry.id.in_(payload.entry_ids))
            .order_by(TimeEntry.started_at.asc())
        ).all()
    )
    found_ids = {entry.id for entry in entries}
    missing_ids = [entry_id for entry_id in payload.entry_ids if entry_id not in found_ids]
    if missing_ids:
        raise api_error(404, f"Time entries not found: {missing_ids}.", "NOT_FOUND")

    try:
        calendar_bytes = build_calendar(entries, timezone_name=settings.app_timezone)
    except ValueError as exc:
        raise translate_value_error(exc) from exc

    exported_at = utcnow()
    for entry in entries:
        entry.exported_at = exported_at
        entry.updated_at = exported_at
    db.commit()

    filename = export_filename(exported_at, settings.app_timezone)
    headers = {"Content-Disposition": f'attachment; filename="{filename}"'}
    return Response(content=calendar_bytes, media_type="text/calendar; charset=utf-8", headers=headers)
