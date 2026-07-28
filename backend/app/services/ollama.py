from __future__ import annotations

import json
import re
from dataclasses import dataclass

import httpx

from app.config import Settings

BRACKETED_TEXT_PATTERN = re.compile(r"\[[^\]\r\n]+\]")
TIME_SPAN_TAG_PATTERN = re.compile(r"\[T\d{8}\]")
TITLE_LINE_PATTERN = re.compile(r"^\s*\[TITLE\]")


class OllamaError(RuntimeError):
    pass


@dataclass(frozen=True)
class OllamaHealth:
    available: bool
    model: str
    model_exists: bool
    message: str


class OllamaService:
    def __init__(self, settings: Settings, timeout_seconds: float = 25.0) -> None:
        self.settings = settings
        self.timeout_seconds = timeout_seconds

    @property
    def base_url(self) -> str:
        return self.settings.ollama_base_url.rstrip("/")

    async def status(self) -> OllamaHealth:
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                response = await client.get(f"{self.base_url}/api/tags")
                response.raise_for_status()
        except httpx.HTTPError as exc:
            return OllamaHealth(False, self.settings.ollama_model, False, f"Ollama unavailable: {exc.__class__.__name__}")

        try:
            payload = response.json()
            models = payload.get("models", [])
            names = {item.get("name") for item in models if isinstance(item, dict)}
        except ValueError:
            return OllamaHealth(False, self.settings.ollama_model, False, "Ollama returned malformed status data.")

        model_exists = self.settings.ollama_model in names
        if not model_exists:
            return OllamaHealth(
                True,
                self.settings.ollama_model,
                False,
                f"Model {self.settings.ollama_model} is not installed.",
            )
        return OllamaHealth(True, self.settings.ollama_model, True, "Ollama is ready.")

    async def generate_text(
        self,
        *,
        project_display_name: str,
        rough_notes: str,
        system_instruction: str | None = None,
    ) -> str:
        if not rough_notes.strip():
            raise OllamaError("Add rough notes before generating booking text.")

        lines = self._split_lines(rough_notes)
        if len(lines) > 1:
            generated_lines: list[str] = []
            for line in lines:
                if not line.strip():
                    generated_lines.append("")
                    continue
                if self._should_preserve_line_without_generation(line):
                    generated_lines.append(self._remove_time_span_tags(line.strip()))
                    continue
                if not BRACKETED_TEXT_PATTERN.sub("", line).strip():
                    generated_lines.append(self._remove_time_span_tags(line.strip()))
                    continue
                generated_lines.append(
                    await self._generate_single_text(
                        project_display_name=project_display_name,
                        rough_notes=line,
                        system_instruction=system_instruction,
                    )
                )
            return "\n".join(generated_lines)

        if self._should_preserve_line_without_generation(rough_notes):
            return self._remove_time_span_tags(rough_notes.strip())

        return await self._generate_single_text(
            project_display_name=project_display_name,
            rough_notes=rough_notes,
            system_instruction=system_instruction,
        )

    async def _generate_single_text(
        self,
        *,
        project_display_name: str,
        rough_notes: str,
        system_instruction: str | None = None,
    ) -> str:
        if not rough_notes.strip():
            return ""

        forbidden_terms = self._forbidden_terms(project_display_name)
        forbidden_text = "\n".join(f"- {term}" for term in forbidden_terms)
        masked_notes, bracketed_text = self._mask_bracketed_text(rough_notes)
        user_content = (
            f"Projekt:\n{project_display_name}\n\n"
            f"Verbotene Begriffe, niemals in den finalen Text schreiben:\n{forbidden_text}\n\n"
            f"Rohnotiz:\n{masked_notes}"
        )
        instruction = (
            system_instruction.strip()
            if system_instruction and system_instruction.strip()
            else self.settings.system_instruction
        )
        system_content = (
            f"{instruction}\n\n"
            'Antworte nur als JSON mit diesem Schema: {"text": string}. '
            "Der Wert text enthaelt ausschliesslich den finalen Buchungstext."
        )
        payload = {
            "model": self.settings.ollama_model,
            "messages": [
                {"role": "system", "content": system_content},
                {"role": "user", "content": user_content},
            ],
            "stream": False,
            "format": "json",
            "think": False,
            "keep_alive": "10m",
            "options": {
                "temperature": 0,
                "num_predict": self.settings.ollama_num_predict,
            },
        }
        try:
            async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                response = await client.post(f"{self.base_url}/api/chat", json=payload)
                response.raise_for_status()
        except httpx.TimeoutException as exc:
            raise OllamaError("Ollama request timed out.") from exc
        except httpx.HTTPStatusError as exc:
            raise OllamaError(f"Ollama returned HTTP {exc.response.status_code}.") from exc
        except httpx.HTTPError as exc:
            raise OllamaError("Ollama is unavailable.") from exc

        try:
            data = response.json()
        except ValueError as exc:
            raise OllamaError("Ollama returned malformed response data.") from exc

        message = data.get("message")
        generated: str | None = None
        if isinstance(message, dict) and isinstance(message.get("content"), str):
            generated = self._extract_json_text(message["content"])
        if generated is None and isinstance(data.get("response"), str):
            generated = data["response"]
        if not isinstance(generated, str):
            raise OllamaError("Ollama response did not contain generated text.")
        cleaned = self._remove_forbidden_terms(self._clean_response(generated), forbidden_terms)
        cleaned = self._restore_bracketed_text(cleaned, bracketed_text)
        cleaned = self._remove_time_span_tags(cleaned)
        cleaned = self._ensure_bracketed_text_present(cleaned, bracketed_text)
        if not cleaned:
            if data.get("thinking"):
                raise OllamaError(
                    "Ollama spent its response budget on model reasoning before producing booking text. "
                    "Increase OLLAMA_NUM_PREDICT or use a non-reasoning model."
                )
            raise OllamaError("Ollama returned an empty response.")
        limited = cleaned[:300].rstrip()
        return self._ensure_bracketed_text_present(limited, bracketed_text)

    @staticmethod
    def _split_lines(value: str) -> list[str]:
        return value.replace("\r\n", "\n").replace("\r", "\n").split("\n")

    @staticmethod
    def _should_preserve_line_without_generation(value: str) -> bool:
        return bool(TITLE_LINE_PATTERN.match(value))

    @staticmethod
    def _clean_response(value: str) -> str:
        cleaned = value.strip().strip('"').strip()
        if "</think>" in cleaned:
            cleaned = cleaned.split("</think>", 1)[1].strip()
        if cleaned.lower().startswith("final booking text:"):
            cleaned = cleaned.split(":", 1)[1].strip()
        return cleaned

    @staticmethod
    def _extract_json_text(value: str) -> str | None:
        cleaned = value.strip()
        try:
            payload = json.loads(cleaned)
        except json.JSONDecodeError:
            match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
            if match is None:
                return cleaned
            try:
                payload = json.loads(match.group(0))
            except json.JSONDecodeError:
                return cleaned
        if isinstance(payload, dict) and isinstance(payload.get("text"), str):
            return payload["text"]
        return cleaned

    @staticmethod
    def _forbidden_terms(project_display_name: str) -> list[str]:
        terms = [project_display_name.strip()]
        if " - " in project_display_name:
            account_code, customer_name = project_display_name.split(" - ", 1)
            terms.extend([account_code.strip(), customer_name.strip()])
        return [term for term in dict.fromkeys(terms) if term]

    @staticmethod
    def _mask_bracketed_text(value: str) -> tuple[str, list[str]]:
        bracketed_text: list[str] = []

        def replace(match: re.Match[str]) -> str:
            if TIME_SPAN_TAG_PATTERN.fullmatch(match.group(0)):
                return ""
            placeholder = f"__KEEP_TAG_{len(bracketed_text)}__"
            bracketed_text.append(match.group(0))
            return placeholder

        return BRACKETED_TEXT_PATTERN.sub(replace, value), bracketed_text

    @staticmethod
    def _restore_bracketed_text(value: str, bracketed_text: list[str]) -> str:
        restored = value
        for index, original in enumerate(bracketed_text):
            restored = restored.replace(f"__KEEP_TAG_{index}__", original)
        return restored

    @staticmethod
    def _remove_time_span_tags(value: str) -> str:
        lines: list[str] = []
        for line in value.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
            cleaned = TIME_SPAN_TAG_PATTERN.sub("", line)
            cleaned = re.sub(r"[ \t]{2,}", " ", cleaned)
            cleaned = re.sub(r"\s+([.,;:])", r"\1", cleaned)
            lines.append(cleaned.strip())
        return "\n".join(lines).strip()

    @staticmethod
    def _ensure_bracketed_text_present(value: str, bracketed_text: list[str]) -> str:
        restored = value.strip()
        for original in bracketed_text:
            if original not in restored:
                restored = f"{restored} {original}".strip()
        return restored

    @staticmethod
    def _remove_forbidden_terms(value: str, forbidden_terms: list[str]) -> str:
        cleaned = value
        for term in forbidden_terms:
            cleaned = re.sub(re.escape(term), "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s+", " ", cleaned)
        cleaned = re.sub(r"\s+([.,;:])", r"\1", cleaned)
        cleaned = re.sub(r"\b(for|on|in)\s+(the\s+)?project\b", "", cleaned, flags=re.IGNORECASE)
        return cleaned.strip(" -:;,.\n\t ")
