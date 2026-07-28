from datetime import datetime, timezone

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api.deps import get_ollama_service
from app.database import utcnow
from app.main import app
from app.models.project import Project
from app.models.time_entry import TimeEntry


PROJECT = "DLZH123456 - Example Customer"


def test_timer_start_and_stop(client: TestClient) -> None:
    start_response = client.post(
        "/api/time-entries/start",
        json={"project_display_name": PROJECT, "rough_notes": "implemented booking export"},
    )
    assert start_response.status_code == 201
    started = start_response.json()
    assert started["is_running"] is True
    assert started["ended_at"] is None

    stop_response = client.post(
        f"/api/time-entries/{started['id']}/stop",
        json={"rough_notes": "implemented booking export"},
    )
    assert stop_response.status_code == 200
    stopped = stop_response.json()
    assert stopped["is_running"] is False
    assert stopped["ended_at"] is not None
    assert stopped["duration_seconds"] >= 900
    assert stopped["duration_seconds"] % 900 == 0


def test_timer_can_start_without_project_and_requires_project_on_stop(client: TestClient) -> None:
    start_response = client.post(
        "/api/time-entries/start",
        json={"project_display_name": None, "rough_notes": "investigating before project is known"},
    )
    assert start_response.status_code == 201
    started = start_response.json()
    assert started["is_running"] is True
    assert started["project_id"] is None
    assert started["project"] is None

    rejected_stop = client.post(
        f"/api/time-entries/{started['id']}/stop",
        json={"rough_notes": "investigating before project is known"},
    )
    assert rejected_stop.status_code == 422
    assert rejected_stop.json()["detail"]["code"] == "PROJECT_REQUIRED"

    stop_response = client.post(
        f"/api/time-entries/{started['id']}/stop",
        json={
            "project_display_name": PROJECT,
            "rough_notes": "investigating before project is known",
        },
    )
    assert stop_response.status_code == 200
    stopped = stop_response.json()
    assert stopped["is_running"] is False
    assert stopped["project"]["display_name"] == PROJECT


def test_timer_project_can_be_changed_when_stopping(client: TestClient) -> None:
    start_response = client.post(
        "/api/time-entries/start",
        json={"project_display_name": PROJECT, "rough_notes": "started on wrong project"},
    )
    entry_id = start_response.json()["id"]

    stop_response = client.post(
        f"/api/time-entries/{entry_id}/stop",
        json={
            "project_display_name": "DLTG654321 - Internal Platform",
            "rough_notes": "started on wrong project",
        },
    )

    assert stop_response.status_code == 200
    assert stop_response.json()["project"]["display_name"] == "DLTG654321 - Internal Platform"


def test_timer_stop_rounds_up_to_next_15_minute_slot(client: TestClient, monkeypatch) -> None:
    moments = iter(
        [
            datetime(2026, 7, 22, 8, 4, 1, tzinfo=timezone.utc),
            datetime(2026, 7, 22, 8, 7, 59, tzinfo=timezone.utc),
        ]
    )
    monkeypatch.setattr("app.services.time_entries.utcnow", lambda: next(moments))

    start_response = client.post(
        "/api/time-entries/start",
        json={"project_display_name": PROJECT, "rough_notes": "short support task"},
    )
    entry_id = start_response.json()["id"]

    stop_response = client.post(
        f"/api/time-entries/{entry_id}/stop",
        json={"rough_notes": "short support task"},
    )

    assert stop_response.status_code == 200
    stopped = stop_response.json()
    assert stopped["started_at"] == "2026-07-22T08:00:00Z"
    assert stopped["ended_at"] == "2026-07-22T08:15:00Z"
    assert stopped["duration_seconds"] == 900


def test_timer_started_inside_existing_slot_books_from_next_free_slot(client: TestClient, monkeypatch) -> None:
    first_response = client.post(
        "/api/time-entries/manual",
        json={
            "project_display_name": PROJECT,
            "started_at": "2026-07-22T06:30:00Z",
            "ended_at": "2026-07-22T06:40:00Z",
            "rough_notes": "first short task",
        },
    )
    assert first_response.status_code == 201
    assert first_response.json()["ended_at"] == "2026-07-22T06:45:00Z"

    moments = iter(
        [
            datetime(2026, 7, 22, 6, 40, 0, tzinfo=timezone.utc),
            datetime(2026, 7, 22, 7, 0, 0, tzinfo=timezone.utc),
        ]
    )
    monkeypatch.setattr("app.services.time_entries.utcnow", lambda: next(moments))

    start_response = client.post(
        "/api/time-entries/start",
        json={"project_display_name": "DLTG654321 - Internal Platform", "rough_notes": "follow-up task"},
    )
    assert start_response.status_code == 201
    started = start_response.json()
    assert started["started_at"] == "2026-07-22T06:45:00Z"

    stop_response = client.post(
        f"/api/time-entries/{started['id']}/stop",
        json={"rough_notes": "follow-up task"},
    )

    assert stop_response.status_code == 200
    stopped = stop_response.json()
    assert stopped["started_at"] == "2026-07-22T06:45:00Z"
    assert stopped["ended_at"] == "2026-07-22T07:00:00Z"
    assert stopped["duration_seconds"] == 900


def test_prevents_multiple_running_timers(client: TestClient) -> None:
    first_response = client.post(
        "/api/time-entries/start",
        json={"project_display_name": PROJECT, "rough_notes": ""},
    )
    assert first_response.status_code == 201

    second_response = client.post(
        "/api/time-entries/start",
        json={"project_display_name": "DLTG654321 - Internal Platform", "rough_notes": ""},
    )

    assert second_response.status_code == 409
    assert second_response.json()["detail"]["code"] == "TIMER_ALREADY_RUNNING"


def test_duration_calculation_for_manual_entry(client: TestClient) -> None:
    response = client.post(
        "/api/time-entries/manual",
        json={
            "project_display_name": PROJECT,
            "started_at": "2026-07-22T08:00:00Z",
            "ended_at": "2026-07-22T09:30:00Z",
            "rough_notes": "reviewed pull request",
        },
    )

    assert response.status_code == 201
    assert response.json()["duration_seconds"] == 5400


def test_manual_entry_duration_rounds_up_to_next_15_minute_slot(client: TestClient) -> None:
    response = client.post(
        "/api/time-entries/manual",
        json={
            "project_display_name": PROJECT,
            "started_at": "2026-07-22T08:07:00Z",
            "ended_at": "2026-07-22T08:16:00Z",
            "rough_notes": "investigated booking issue",
        },
    )

    assert response.status_code == 201
    body = response.json()
    assert body["started_at"] == "2026-07-22T08:00:00Z"
    assert body["ended_at"] == "2026-07-22T08:30:00Z"
    assert body["duration_seconds"] == 1800


def test_update_normalizes_existing_odd_minute_entry(client: TestClient, db_session: Session) -> None:
    now = utcnow()
    project = Project(
        account_code="DLTG654321",
        customer_name="Internal Platform",
        display_name="DLTG654321 - Internal Platform",
        created_at=now,
        last_used_at=now,
    )
    entry = TimeEntry(
        project=project,
        started_at=datetime(2026, 7, 22, 8, 7, 0, tzinfo=timezone.utc),
        ended_at=datetime(2026, 7, 22, 8, 16, 0, tzinfo=timezone.utc),
        rough_notes="legacy row",
        final_text="legacy row",
        is_running=False,
        created_at=now,
        updated_at=now,
    )
    db_session.add_all([project, entry])
    db_session.commit()

    response = client.patch(
        f"/api/time-entries/{entry.id}",
        json={"final_text": "Updated legacy row."},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["started_at"] == "2026-07-22T08:00:00Z"
    assert body["ended_at"] == "2026-07-22T08:30:00Z"
    assert body["duration_seconds"] == 1800


def test_update_rough_notes_keeps_final_text_until_regenerated(client: TestClient) -> None:
    create_response = client.post(
        "/api/time-entries/manual",
        json={
            "project_display_name": PROJECT,
            "started_at": "2026-07-22T08:00:00Z",
            "ended_at": "2026-07-22T08:15:00Z",
            "rough_notes": "old notes",
            "final_text": "old generated booking text",
        },
    )
    assert create_response.status_code == 201

    response = client.patch(
        f"/api/time-entries/{create_response.json()['id']}",
        json={"rough_notes": "new notes from edit"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["rough_notes"] == "new notes from edit"
    assert body["final_text"] == "old generated booking text"


def test_final_text_removes_time_span_tags_but_keeps_other_brackets(client: TestClient) -> None:
    create_response = client.post(
        "/api/time-entries/manual",
        json={
            "project_display_name": PROJECT,
            "started_at": "2026-07-22T08:00:00Z",
            "ended_at": "2026-07-22T12:00:00Z",
            "rough_notes": "build login page [T08001200] [TITLE]",
            "final_text": "build login page [T08001200] [TITLE]",
        },
    )

    assert create_response.status_code == 201
    body = create_response.json()
    assert body["rough_notes"] == "build login page [T08001200] [TITLE]"
    assert body["final_text"] == "build login page [TITLE]"

    update_response = client.patch(
        f"/api/time-entries/{body['id']}",
        json={"final_text": "updated text [T09001000] [NOTE]"},
    )

    assert update_response.status_code == 200
    assert update_response.json()["final_text"] == "updated text [NOTE]"


def test_generate_text_uses_updated_rough_notes(client: TestClient) -> None:
    class FakeOllamaService:
        def __init__(self) -> None:
            self.calls: list[dict[str, str]] = []

        async def generate_text(
            self,
            *,
            project_display_name: str,
            rough_notes: str,
            system_instruction: str | None = None,
        ) -> str:
            self.calls.append({"project_display_name": project_display_name, "rough_notes": rough_notes})
            return f"Generated text for: {rough_notes}"

    fake_service = FakeOllamaService()
    app.dependency_overrides[get_ollama_service] = lambda: fake_service

    create_response = client.post(
        "/api/time-entries/manual",
        json={
            "project_display_name": PROJECT,
            "started_at": "2026-07-22T08:00:00Z",
            "ended_at": "2026-07-22T08:15:00Z",
            "rough_notes": "old notes",
            "final_text": "old generated booking text",
        },
    )
    entry_id = create_response.json()["id"]
    update_response = client.patch(f"/api/time-entries/{entry_id}", json={"rough_notes": "new notes from edit"})
    assert update_response.status_code == 200

    generate_response = client.post(f"/api/time-entries/{entry_id}/generate-text")

    assert generate_response.status_code == 200
    body = generate_response.json()
    assert body["generated_text"] == "Generated text for: new notes from edit"
    assert body["final_text"] == "Generated text for: new notes from edit"
    assert fake_service.calls == [{"project_display_name": PROJECT, "rough_notes": "new notes from edit"}]


def test_generate_text_accepts_custom_system_instruction(client: TestClient) -> None:
    class FakeOllamaService:
        def __init__(self) -> None:
            self.calls: list[dict[str, str | None]] = []

        async def generate_text(
            self,
            *,
            project_display_name: str,
            rough_notes: str,
            system_instruction: str | None = None,
        ) -> str:
            self.calls.append(
                {
                    "project_display_name": project_display_name,
                    "rough_notes": rough_notes,
                    "system_instruction": system_instruction,
                }
            )
            return "Generated custom text"

    fake_service = FakeOllamaService()
    app.dependency_overrides[get_ollama_service] = lambda: fake_service

    create_response = client.post(
        "/api/time-entries/manual",
        json={
            "project_display_name": PROJECT,
            "started_at": "2026-07-22T08:00:00Z",
            "ended_at": "2026-07-22T08:15:00Z",
            "rough_notes": "custom prompt notes",
        },
    )

    generate_response = client.post(
        f"/api/time-entries/{create_response.json()['id']}/generate-text",
        json={"system_instruction": "Write concise Swiss German-friendly booking text."},
    )

    assert generate_response.status_code == 200
    assert generate_response.json()["final_text"] == "Generated custom text"
    assert fake_service.calls == [
        {
            "project_display_name": PROJECT,
            "rough_notes": "custom prompt notes",
            "system_instruction": "Write concise Swiss German-friendly booking text.",
        }
    ]


def test_generate_text_uses_saved_system_instruction(client: TestClient) -> None:
    class FakeOllamaService:
        def __init__(self) -> None:
            self.calls: list[dict[str, str | None]] = []

        async def generate_text(
            self,
            *,
            project_display_name: str,
            rough_notes: str,
            system_instruction: str | None = None,
        ) -> str:
            self.calls.append(
                {
                    "project_display_name": project_display_name,
                    "rough_notes": rough_notes,
                    "system_instruction": system_instruction,
                }
            )
            return "Generated saved-prompt text"

    fake_service = FakeOllamaService()
    app.dependency_overrides[get_ollama_service] = lambda: fake_service

    setting_response = client.put(
        "/api/settings/system-instruction",
        json={"system_instruction": "Use terse invoice-safe text."},
    )
    assert setting_response.status_code == 200
    assert setting_response.json() == {
        "system_instruction": "Use terse invoice-safe text.",
        "is_custom": True,
    }
    assert client.get("/api/health").json()["system_instruction"] == "Use terse invoice-safe text."

    create_response = client.post(
        "/api/time-entries/manual",
        json={
            "project_display_name": PROJECT,
            "started_at": "2026-07-22T08:00:00Z",
            "ended_at": "2026-07-22T08:15:00Z",
            "rough_notes": "saved prompt notes",
        },
    )

    generate_response = client.post(f"/api/time-entries/{create_response.json()['id']}/generate-text")

    assert generate_response.status_code == 200
    assert generate_response.json()["final_text"] == "Generated saved-prompt text"
    assert fake_service.calls == [
        {
            "project_display_name": PROJECT,
            "rough_notes": "saved prompt notes",
            "system_instruction": "Use terse invoice-safe text.",
        }
    ]


def test_generate_text_removes_time_span_tags_from_provider_output(client: TestClient) -> None:
    class FakeOllamaService:
        async def generate_text(
            self,
            *,
            project_display_name: str,
            rough_notes: str,
            system_instruction: str | None = None,
        ) -> str:
            return "Generated text [T08001200] [TITLE]"

    app.dependency_overrides[get_ollama_service] = lambda: FakeOllamaService()

    create_response = client.post(
        "/api/time-entries/manual",
        json={
            "project_display_name": PROJECT,
            "started_at": "2026-07-22T08:00:00Z",
            "ended_at": "2026-07-22T12:00:00Z",
            "rough_notes": "build login page [T08001200] [TITLE]",
            "final_text": "build login page",
        },
    )

    generate_response = client.post(f"/api/time-entries/{create_response.json()['id']}/generate-text")

    assert generate_response.status_code == 200
    body = generate_response.json()
    assert body["generated_text"] == "Generated text [TITLE]"
    assert body["final_text"] == "Generated text [TITLE]"


def test_rejects_end_before_start(client: TestClient) -> None:
    response = client.post(
        "/api/time-entries/manual",
        json={
            "project_display_name": PROJECT,
            "started_at": "2026-07-22T09:00:00Z",
            "ended_at": "2026-07-22T08:00:00Z",
            "rough_notes": "bad clock",
        },
    )

    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "INVALID_TIME_RANGE"


def test_overlap_warning_can_be_confirmed(client: TestClient) -> None:
    first = client.post(
        "/api/time-entries/manual",
        json={
            "project_display_name": PROJECT,
            "started_at": "2026-07-22T08:00:00Z",
            "ended_at": "2026-07-22T09:00:00Z",
            "rough_notes": "first",
        },
    )
    assert first.status_code == 201

    overlapping = {
        "project_display_name": "DLTG654321 - Internal Platform",
        "started_at": "2026-07-22T08:30:00Z",
        "ended_at": "2026-07-22T09:30:00Z",
        "rough_notes": "second",
    }
    rejected = client.post("/api/time-entries/manual", json=overlapping)
    assert rejected.status_code == 409
    assert rejected.json()["detail"]["code"] == "OVERLAP"

    accepted = client.post("/api/time-entries/manual", json={**overlapping, "confirm_overlap": True})
    assert accepted.status_code == 201
