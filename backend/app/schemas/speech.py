from datetime import datetime

from pydantic import BaseModel, Field


class SpeechTranscriptRead(BaseModel):
    transcript: str
    language: str | None = None


class SpeechEntriesParseRequest(BaseModel):
    transcript: str = Field(min_length=1, max_length=12000)


class SpeechEntryCandidate(BaseModel):
    date: str = Field(default="", max_length=10)
    start_time: str | None = None
    end_date: str | None = None
    end_time: str | None = None
    project_display_name: str = Field(default="", max_length=300)
    account_mention: str = Field(default="", max_length=300)
    rough_notes: str = Field(default="", max_length=1000)


class SpeechEntryDraft(BaseModel):
    started_at: datetime | None = None
    ended_at: datetime | None = None
    project_display_name: str
    rough_notes: str


class SpeechEntriesParseRead(BaseModel):
    entries: list[SpeechEntryDraft]
