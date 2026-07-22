from __future__ import annotations

import re
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import utcnow
from app.models.project import Project

PROJECT_PATTERN = re.compile(r"^(?P<account_code>DL(?:[A-Z]{2}[0-9]{6}|[0-9]{2}-[0-9]{5}))\s-\s(?P<customer_name>.+)$")


@dataclass(frozen=True)
class ParsedProject:
    account_code: str
    customer_name: str
    display_name: str


def parse_project_display_name(display_name: str) -> ParsedProject:
    normalized = " ".join(display_name.strip().split())
    match = PROJECT_PATTERN.match(normalized)
    if not match or not match.group("customer_name").strip():
        raise ValueError("Use the format DLXX000000 - Customer Name.")
    account_code = match.group("account_code")
    customer_name = match.group("customer_name").strip()
    return ParsedProject(
        account_code=account_code,
        customer_name=customer_name,
        display_name=f"{account_code} - {customer_name}",
    )


def get_or_create_project(db: Session, display_name: str, *, mark_used: bool = True) -> Project:
    parsed = parse_project_display_name(display_name)
    project = db.scalar(select(Project).where(Project.account_code == parsed.account_code))
    now = utcnow()
    if project is None:
        project = Project(
            account_code=parsed.account_code,
            customer_name=parsed.customer_name,
            display_name=parsed.display_name,
            created_at=now,
            last_used_at=now,
        )
        db.add(project)
        db.flush()
    else:
        project.customer_name = parsed.customer_name
        project.display_name = parsed.display_name
        project.is_archived = False
        if mark_used:
            project.last_used_at = now
    return project


def mark_project_used(project: Project) -> None:
    project.last_used_at = utcnow()
    project.is_archived = False


def archive_project(project: Project) -> None:
    project.is_archived = True


def list_project_suggestions(db: Session, query: str | None = None, limit: int = 12) -> list[Project]:
    projects = list(db.scalars(select(Project).where(Project.is_archived.is_(False))).all())
    needle = (query or "").strip().lower()

    def match_rank(project: Project) -> int:
        if not needle:
            return 0
        display = project.display_name.lower()
        account = project.account_code.lower()
        customer = project.customer_name.lower()
        if display == needle or account == needle:
            return 0
        if display.startswith(needle) or account.startswith(needle) or customer.startswith(needle):
            return 1
        if needle in display or needle in customer:
            return 2
        return 3

    filtered = [project for project in projects if not needle or match_rank(project) < 3]
    filtered.sort(key=lambda project: (match_rank(project), -project.last_used_at.timestamp(), project.display_name))
    return filtered[:limit]
