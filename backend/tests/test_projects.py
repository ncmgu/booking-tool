from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.database import utcnow
from app.services.projects import get_or_create_project, parse_project_display_name


def test_project_format_validation() -> None:
    parsed = parse_project_display_name("DLZH123456 - Example Customer")

    assert parsed.account_code == "DLZH123456"
    assert parsed.customer_name == "Example Customer"

    dashed = parse_project_display_name("DL25-00486 - Example Customer")

    assert dashed.account_code == "DL25-00486"
    assert dashed.customer_name == "Example Customer"

    with pytest.raises(ValueError):
        parse_project_display_name("ZH123456 - Missing Prefix")


def test_project_suggestions_ordered_by_recent_use(client: TestClient, db_session: Session) -> None:
    older = get_or_create_project(db_session, "DLZH123456 - Example Customer")
    newer = get_or_create_project(db_session, "DLTG654321 - Internal Platform")
    older.last_used_at = utcnow() - timedelta(days=2)
    newer.last_used_at = utcnow()
    db_session.commit()

    response = client.get("/api/projects?q=DL")

    assert response.status_code == 200
    names = [project["display_name"] for project in response.json()]
    assert names == ["DLTG654321 - Internal Platform", "DLZH123456 - Example Customer"]


def test_project_delete_hides_project_from_suggestions(client: TestClient, db_session: Session) -> None:
    project = get_or_create_project(db_session, "DLZH123456 - Example Customer")
    db_session.commit()

    delete_response = client.delete(f"/api/projects/{project.id}")
    assert delete_response.status_code == 204

    response = client.get("/api/projects?q=DLZH")
    assert response.status_code == 200
    assert response.json() == []


def test_reusing_archived_project_restores_it_to_suggestions(client: TestClient, db_session: Session) -> None:
    project = get_or_create_project(db_session, "DLZH123456 - Example Customer")
    project.is_archived = True
    db_session.commit()

    restored = get_or_create_project(db_session, "DLZH123456 - Example Customer")
    db_session.commit()

    assert restored.id == project.id
    assert restored.is_archived is False
    response = client.get("/api/projects?q=DLZH")
    assert response.status_code == 200
    assert [project["display_name"] for project in response.json()] == ["DLZH123456 - Example Customer"]
