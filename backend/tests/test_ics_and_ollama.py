from datetime import datetime, timezone

from fastapi.testclient import TestClient

from app.api.deps import get_ollama_service
from app.main import app
from app.services.ollama import OllamaError


def create_entry(client: TestClient, start: str, end: str, notes: str, project: str = "DLZH123456 - Example Customer") -> int:
    response = client.post(
        "/api/time-entries/manual",
        json={
            "project_display_name": project,
            "started_at": start,
            "ended_at": end,
            "rough_notes": notes,
            "final_text": notes,
            "confirm_overlap": True,
        },
    )
    assert response.status_code == 201
    return int(response.json()["id"])


def test_ics_export_with_multiple_entries_and_timezone(client: TestClient, monkeypatch) -> None:
    monkeypatch.setattr("app.api.routes.utcnow", lambda: datetime(2026, 7, 22, 10, 30, tzinfo=timezone.utc))
    first_id = create_entry(
        client,
        "2026-03-29T00:30:00Z",
        "2026-03-29T01:30:00Z",
        "prepared release notes",
    )
    second_id = create_entry(
        client,
        "2026-03-29T08:00:00Z",
        "2026-03-29T09:00:00Z",
        "validated calendar export",
        "DLTG654321 - Internal Platform",
    )

    response = client.post("/api/time-entries/export", json={"entry_ids": [first_id, second_id]})

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/calendar")
    assert response.headers["content-disposition"] == 'attachment; filename="time-bookings-2026-07-22.ics"'
    body = response.content.decode("utf-8")
    assert body.count("BEGIN:VEVENT") == 2
    assert "SUMMARY:DLZH123456 - Example Customer" in body
    assert "DESCRIPTION:prepared release notes" in body
    assert "CATEGORIES:Time Tracking" in body
    assert "STATUS:CONFIRMED" in body
    assert body.count("TRANSP:TRANSPARENT") == 2
    assert body.count("X-MICROSOFT-CDO-BUSYSTATUS:FREE") == 2
    assert "TZID=Europe/Zurich:20260329T013000" in body
    assert "TZID=Europe/Zurich:20260329T033000" in body

    entries_response = client.get("/api/time-entries?date_from=2026-03-29&date_to=2026-03-29")
    assert entries_response.status_code == 200
    assert all(entry["exported_at"] is not None for entry in entries_response.json())


def test_ollama_failure_keeps_existing_text(client: TestClient) -> None:
    entry_id = create_entry(
        client,
        "2026-07-22T08:00:00Z",
        "2026-07-22T09:00:00Z",
        "kept original notes",
    )

    class FailingOllama:
        async def generate_text(
            self,
            *,
            project_display_name: str,
            rough_notes: str,
            system_instruction: str | None = None,
        ) -> str:
            raise OllamaError("Ollama is unavailable.")

    app.dependency_overrides[get_ollama_service] = lambda: FailingOllama()
    response = client.post(f"/api/time-entries/{entry_id}/generate-text")

    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "OLLAMA_ERROR"

    entries_response = client.get("/api/time-entries?date_from=2026-07-22&date_to=2026-07-22")
    assert entries_response.json()[0]["final_text"] == "kept original notes"
