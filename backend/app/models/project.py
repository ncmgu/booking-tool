from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import Boolean, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base, UTCDateTime, utcnow

if TYPE_CHECKING:
    from app.models.time_entry import TimeEntry


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    account_code: Mapped[str] = mapped_column(String(10), unique=True, index=True)
    customer_name: Mapped[str] = mapped_column(String(255))
    display_name: Mapped[str] = mapped_column(String(300), unique=True, index=True)
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    last_used_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)

    time_entries: Mapped[list["TimeEntry"]] = relationship(back_populates="project")
