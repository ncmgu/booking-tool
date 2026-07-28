from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.project import ProjectRead


class TimerStartRequest(BaseModel):
    project_display_name: str | None = Field(default=None, min_length=1, max_length=300)
    rough_notes: str = ""


class TimerStopRequest(BaseModel):
    project_display_name: str | None = Field(default=None, min_length=1, max_length=300)
    rough_notes: str | None = None
    confirm_overlap: bool = False


class ManualEntryRequest(BaseModel):
    project_display_name: str = Field(min_length=1, max_length=300)
    started_at: datetime
    ended_at: datetime
    rough_notes: str = ""
    final_text: str | None = None
    confirm_overlap: bool = False


class TimeEntryUpdate(BaseModel):
    project_display_name: str | None = Field(default=None, min_length=1, max_length=300)
    started_at: datetime | None = None
    ended_at: datetime | None = None
    rough_notes: str | None = None
    generated_text: str | None = None
    final_text: str | None = None
    confirm_overlap: bool = False


class GenerateTextRequest(BaseModel):
    system_instruction: str | None = Field(default=None, max_length=12000)


class SystemInstructionUpdate(BaseModel):
    system_instruction: str | None = Field(default=None, max_length=12000)


class SystemInstructionRead(BaseModel):
    system_instruction: str
    is_custom: bool


class TimeEntryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int | None
    project: ProjectRead | None
    started_at: datetime
    ended_at: datetime | None
    rough_notes: str
    generated_text: str | None
    final_text: str
    is_running: bool
    exported_at: datetime | None
    created_at: datetime
    updated_at: datetime
    duration_seconds: int


class ExportRequest(BaseModel):
    entry_ids: list[int] = Field(min_length=1)

    @field_validator("entry_ids")
    @classmethod
    def unique_ids(cls, value: list[int]) -> list[int]:
        deduped = list(dict.fromkeys(value))
        if not deduped:
            raise ValueError("Select at least one time entry to export.")
        return deduped


class OllamaStatus(BaseModel):
    available: bool
    model: str
    model_exists: bool
    message: str


class HealthRead(BaseModel):
    status: str
    timezone: str
    system_instruction: str
    system_instruction_is_custom: bool
