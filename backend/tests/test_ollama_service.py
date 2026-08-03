import asyncio
import json

from app.config import Settings
from app.services.ollama import OllamaService


class FakeResponse:
    def __init__(self, text: str) -> None:
        self._text = text

    def raise_for_status(self) -> None:
        return None

    def json(self) -> dict[str, object]:
        return {"message": {"content": json.dumps({"text": self._text})}}


class FakeAsyncClient:
    calls: list[dict[str, object]] = []
    response_text = "Login-Seite erstellt __KEEP_TAG_0__"
    response_texts: list[str] = []

    def __init__(self, *args: object, **kwargs: object) -> None:
        return None

    async def __aenter__(self) -> "FakeAsyncClient":
        return self

    async def __aexit__(self, *args: object) -> None:
        return None

    async def post(self, url: str, json: dict[str, object]) -> FakeResponse:
        self.calls.append({"url": url, "json": json})
        if self.response_texts:
            return FakeResponse(self.response_texts.pop(0))
        return FakeResponse(self.response_text)


def generate_with_fake_ollama(
    monkeypatch,
    response_text: str | list[str],
    rough_notes: str = "build the login page [P12001300]",
    system_instruction: str | None = None,
) -> str:
    FakeAsyncClient.calls = []
    if isinstance(response_text, list):
        FakeAsyncClient.response_text = ""
        FakeAsyncClient.response_texts = response_text.copy()
    else:
        FakeAsyncClient.response_text = response_text
        FakeAsyncClient.response_texts = []
    monkeypatch.setattr("app.services.ollama.httpx.AsyncClient", FakeAsyncClient)
    service = OllamaService(Settings())
    return asyncio.run(
        service.generate_text(
            project_display_name="DLZH123456 - Example Customer",
            rough_notes=rough_notes,
            system_instruction=system_instruction,
        )
    )


def test_generate_text_masks_and_restores_bracketed_tags(monkeypatch) -> None:
    result = generate_with_fake_ollama(monkeypatch, "Login-Seite erstellt __KEEP_TAG_0__")

    assert result == "Login-Seite erstellt [P12001300]"
    payload = FakeAsyncClient.calls[0]["json"]
    assert isinstance(payload, dict)
    messages = payload["messages"]
    assert isinstance(messages, list)
    user_message = messages[1]
    assert isinstance(user_message, dict)
    assert "__KEEP_TAG_0__" in str(user_message["content"])
    assert "[P12001300]" not in str(user_message["content"])


def test_generate_text_appends_missing_bracketed_tags(monkeypatch) -> None:
    result = generate_with_fake_ollama(monkeypatch, "Login-Seite erstellt")

    assert result == "Login-Seite erstellt [P12001300]"


def test_generate_text_uses_custom_system_instruction(monkeypatch) -> None:
    result = generate_with_fake_ollama(monkeypatch, "Login-Seite erstellt", system_instruction="Write short text.")

    assert result == "Login-Seite erstellt [P12001300]"
    payload = FakeAsyncClient.calls[0]["json"]
    assert isinstance(payload, dict)
    messages = payload["messages"]
    assert isinstance(messages, list)
    system_message = messages[0]
    assert isinstance(system_message, dict)
    assert str(system_message["content"]).startswith("Write short text.")


def test_generate_text_removes_time_span_tags_but_preserves_other_brackets(monkeypatch) -> None:
    result = generate_with_fake_ollama(
        monkeypatch,
        "Login-Seite erstellt __KEEP_TAG_0__",
        rough_notes="build login page [T08001200] [TITLE]",
    )

    assert result == "Login-Seite erstellt [TITLE]"
    payload = FakeAsyncClient.calls[0]["json"]
    assert isinstance(payload, dict)
    messages = payload["messages"]
    assert isinstance(messages, list)
    user_message = messages[1]
    assert isinstance(user_message, dict)
    content = str(user_message["content"])
    assert "[T08001200]" not in content
    assert "__KEEP_TAG_0__" in content


def test_generate_text_preserves_non_empty_rough_note_lines(monkeypatch) -> None:
    result = generate_with_fake_ollama(
        monkeypatch,
        ["Login-Seite erstellt __KEEP_TAG_0__", "deployment validiert"],
        rough_notes="build login page [TITLE]\nvalidate deployment",
    )

    assert result == "Login-Seite erstellt [TITLE]\ndeployment validiert"
    assert len(FakeAsyncClient.calls) == 2


def test_generate_text_preserves_title_lines_without_model_call(monkeypatch) -> None:
    result = generate_with_fake_ollama(
        monkeypatch,
        "This response should not be used",
        rough_notes="[TITLE]GPUaaS MVP - Jira Ticket AIAAS-32",
    )

    assert result == "[TITLE]GPUaaS MVP - Jira Ticket AIAAS-32"
    assert FakeAsyncClient.calls == []


def test_generate_text_preserves_title_line_in_multiline_notes(monkeypatch) -> None:
    result = generate_with_fake_ollama(
        monkeypatch,
        ["deployment validiert"],
        rough_notes="[TITLE]GPUaaS MVP - Jira Ticket AIAAS-32\nvalidate deployment",
    )

    assert result == "[TITLE]GPUaaS MVP - Jira Ticket AIAAS-32\ndeployment validiert"
    assert len(FakeAsyncClient.calls) == 1


def test_generate_text_prepends_generated_title_when_prompt_requests_it(monkeypatch) -> None:
    result = generate_with_fake_ollama(
        monkeypatch,
        ["Login-Seite erstellt __KEEP_TAG_0__", "Login-Seite Umsetzung"],
        system_instruction="- Schreibe bei jedem Eintrag eine TITLE Zeile im Format [TITLE]TBD. Generiere anhand des Inhalts",
    )

    assert result == "[TITLE]Login-Seite Umsetzung\nLogin-Seite erstellt [P12001300]"
    assert len(FakeAsyncClient.calls) == 2
    body_payload = FakeAsyncClient.calls[0]["json"]
    assert isinstance(body_payload, dict)
    body_messages = body_payload["messages"]
    assert isinstance(body_messages, list)
    body_system_message = body_messages[0]
    assert isinstance(body_system_message, dict)
    assert "keine [TITLE]-Zeile" in str(body_system_message["content"])
    title_payload = FakeAsyncClient.calls[1]["json"]
    assert isinstance(title_payload, dict)
    title_messages = title_payload["messages"]
    assert isinstance(title_messages, list)
    title_system_message = title_messages[0]
    assert isinstance(title_system_message, dict)
    assert '"title": string' in str(title_system_message["content"])


def test_generate_text_does_not_duplicate_existing_title_when_prompt_requests_it(monkeypatch) -> None:
    result = generate_with_fake_ollama(
        monkeypatch,
        ["deployment validiert"],
        rough_notes="[TITLE]GPUaaS MVP - Jira Ticket AIAAS-32\nvalidate deployment",
        system_instruction="- Schreibe bei jedem Eintrag eine TITLE Zeile im Format [TITLE]TBD. Generiere anhand des Inhalts",
    )

    assert result == "[TITLE]GPUaaS MVP - Jira Ticket AIAAS-32\ndeployment validiert"
    assert len(FakeAsyncClient.calls) == 1


def test_generate_text_preserves_blank_lines(monkeypatch) -> None:
    result = generate_with_fake_ollama(
        monkeypatch,
        ["Login-Seite erstellt", "deployment validiert"],
        rough_notes="build login page\n\nvalidate deployment",
    )

    assert result == "Login-Seite erstellt\n\ndeployment validiert"
