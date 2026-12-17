from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Any

import httpx

from app.config import Settings

BRACKETED_TEXT_PATTERN = re.compile(r"\[[^\]\r\n]+\]")
TIME_SPAN_TAG_PATTERN = re.compile(r"\[T\d{8}\]")
BREAK_TAG_PATTERN = re.compile(r"\[P\d{8}\]")
TITLE_LINE_PATTERN = re.compile(r"^\s*\[TITLE\]")
GPUAAS_TITLE_PATTERN = re.compile(r"^\s*\[TITLE\]\s*GPUaaS MVP Entwicklung\s*$", re.IGNORECASE)
GPUAAS_JIRA_TICKET_PATTERN = re.compile(r"^\s*Jira\s+Ticket\s+AIAAS-\d+\s*$", re.IGNORECASE)
GENERATED_TITLE_DIRECTIVE_PATTERN = re.compile(r"\[title\]\s*tbd|\btitle\s+zeile\b.*\bgeneriere\b", re.IGNORECASE)
BOOKING_TEXT_STYLE_RULES = (
    "Verbindlicher Stil für Buchungstexte:\n"
    "- Schreibe nur eine knappe Tätigkeitsphrase aus Handlung und Objekt; erzähle nicht, dass die Person gearbeitet hat.\n"
    "- Entferne die Ich-Perspektive und Zeitfenster-Fülltext wie 'Ich habe', 'Ich arbeitete', "
    "'habe in diesem Zeitfenster' und ähnliche Formulierungen.\n"
    "- Beispiel: 'Habe in diesem Zeitfenster einen OpenShift Cluster aufgesetzt' wird zu "
    "'OpenShift Cluster aufgesetzt'."
)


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

        if self._is_gpu_aas_jira_entry(rough_notes):
            return rough_notes

        instruction = self._effective_system_instruction(system_instruction)
        should_generate_title = self._should_generate_title_line(instruction)
        generated = await self._generate_body_text(
            project_display_name=project_display_name,
            rough_notes=rough_notes,
            system_instruction=self._body_system_instruction(instruction, suppress_title=should_generate_title),
        )
        if not should_generate_title or self._contains_title_line(generated):
            return generated

        title = await self._generate_title(
            project_display_name=project_display_name,
            rough_notes=rough_notes,
            generated_text=generated,
        )
        return f"[TITLE]{title}\n{generated}".strip()

    async def _generate_body_text(
        self,
        *,
        project_display_name: str,
        rough_notes: str,
        system_instruction: str,
    ) -> str:
        lines = self._split_lines(rough_notes)
        if len(lines) > 1:
            generated_lines: list[str] = []
            for line in lines:
                if not line.strip():
                    generated_lines.append("")
                    continue
                if self._should_preserve_line_without_generation(line):
                    generated_lines.append(self._remove_metadata_tags(line.strip()))
                    continue
                if not BRACKETED_TEXT_PATTERN.sub("", line).strip():
                    generated_lines.append(self._remove_metadata_tags(line.strip()))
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
            return self._remove_metadata_tags(rough_notes.strip())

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
        instruction = self._effective_system_instruction(system_instruction)
        system_content = (
            f"{instruction}\n\n"
            f"{BOOKING_TEXT_STYLE_RULES}\n\n"
            'Antworte nur als JSON mit diesem Schema: {"text": string}. '
            "Der Wert text enthaelt ausschliesslich den finalen Buchungstext."
        )
        raw_generated, data = await self._post_chat(system_content=system_content, user_content=user_content)
        generated = self._extract_json_text(raw_generated)
        cleaned = self._remove_forbidden_terms(self._clean_response(generated), forbidden_terms)
        # Break tags are supplied as masked bracketed text above. Strip any tags
        # the model invents before restoring the exact tags from the rough notes.
        cleaned = BREAK_TAG_PATTERN.sub("", cleaned)
        cleaned = self._restore_bracketed_text(cleaned, bracketed_text)
        cleaned = self._remove_metadata_tags(cleaned)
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

    async def _generate_title(self, *, project_display_name: str, rough_notes: str, generated_text: str) -> str:
        forbidden_terms = self._forbidden_terms(project_display_name)
        forbidden_text = "\n".join(f"- {term}" for term in forbidden_terms)
        source_text = self._title_source_text(generated_text) or self._title_source_text(rough_notes)
        if not source_text:
            return "TBD"

        system_content = (
            "Du erzeugst kurze deutsche Titel fuer Zeiterfassungseintraege.\n"
            "Rules:\n"
            "- Erzeuge einen spezifischen Titel mit 2 bis 8 Woertern.\n"
            "- Schreibe nicht den Prefix [TITLE]; nur den Titelwert.\n"
            "- Verwende keine eckigen Klammern, Projektcodes, Kundennamen, Dauer, Datum oder Uhrzeit.\n"
            "- Antworte nur als JSON mit diesem Schema: {\"title\": string}."
        )
        user_content = (
            f"Projekt:\n{project_display_name}\n\n"
            f"Verbotene Begriffe, niemals in den Titel schreiben:\n{forbidden_text}\n\n"
            f"Inhalt:\n{source_text}"
        )

        try:
            raw_generated, _ = await self._post_chat(system_content=system_content, user_content=user_content)
        except OllamaError:
            return self._fallback_title(source_text, forbidden_terms)

        title = self._extract_json_field(raw_generated, "title") or self._extract_json_field(raw_generated, "text") or raw_generated
        return self._sanitize_title(title, fallback_source=source_text, forbidden_terms=forbidden_terms)

    async def parse_speech_entries(
        self,
        *,
        transcript: str,
        current_local_date: str,
        timezone_name: str,
        known_projects: list[str],
    ) -> list[dict[str, Any]]:
        if not transcript.strip():
            raise OllamaError("Add a transcript before extracting entries.")

        system_content = (
            "Extract one structured time entry for each booking the speaker describes. "
            "Do not improve the writing; another local step will improve the booking text later.\n"
            "Return only JSON with this exact shape: "
            '{"entries":[{"date":"YYYY-MM-DD","start_time":"HH:MM","end_date":"YYYY-MM-DD",'
            '"end_time":"HH:MM","project_display_name":"","account_mention":"","rough_notes":""}]}\n'
            "Rules:\n"
            "- Keep rough_notes limited to the work performed, in the speaker's original language. "
            "Do not include account names, dates, or times in rough_notes. Remove first-person narration and time-frame filler; keep only the concrete work action and object.\n"
            "- Example: from 'Ich habe von 13 bis 14 Uhr für die Halter AG gearbeitet und habe in diesem Zeitfenster einen OpenShift Cluster aufgesetzt', use rough_notes 'OpenShift Cluster aufgesetzt'.\n"
            "- Preserve technical product names and infrastructure terms from the transcript. "
            "Use their standard spelling and capitalization when clearly recognizable, such as OpenShift, Kubernetes, Docker, Helm, and Terraform. "
            "Do not replace them with generic words or omit them.\n"
            "- Match a spoken customer or company name to the closest matching customer name in the available accounts, even if the speaker uses a legal name such as 'Halter AG' while the account says 'Halter OSV'.\n"
            "- For each entry, copy only that entry's own spoken customer/account phrase into account_mention. Include words such as 'presales' if they were said for that entry. Never copy a customer mentioned in another entry.\n"
            "- If matching accounts for this customer include both Support and Presales, choose Support by default (usually code DLSE). Choose Presales (usually code DLPS) only when the speaker explicitly says presales or pre-sales. If only one account matches this customer, choose it even if it is a Presales account.\n"
            "- Use only an exact project_display_name from the available accounts. If no account clearly matches, return an empty string; never invent an account code or customer.\n"
            "- Use the current local date when the speaker gives no date. Interpret spoken times as 24-hour local time.\n"
            "- Assume unspecified hours describe daytime work, not evening or night. For ambiguous short-hour ranges, choose the interpretation that fits a normal workday: '3 to 4' means 15:00 to 16:00, '9 to 10' means 09:00 to 10:00, and '1 to 2' means 13:00 to 14:00. Explicit morning, afternoon, evening, AM/PM, or 24-hour instructions override this rule.\n"
            "- Use empty strings for start_time or end_time when they were not stated clearly. Do not guess missing times.\n"
            "- Set end_date only for an explicitly different date or an overnight booking; otherwise use the date field.\n"
            "- Split distinct account/time bookings into separate entries. Do not create more than 12 entries."
        )
        projects = "\n".join(f"- {project}" for project in known_projects) or "(none yet)"
        user_content = (
            f"Current local date: {current_local_date}\n"
            f"Time zone: {timezone_name}\n"
            f"Available accounts:\n{projects}\n\n"
            f"Speech transcript:\n{transcript.strip()}"
        )
        raw_generated, _ = await self._post_chat(
            system_content=system_content,
            user_content=user_content,
            num_predict=max(self.settings.ollama_num_predict, 768),
        )
        payload = self._extract_json_payload(raw_generated)
        entries = payload.get("entries") if payload else None
        if not isinstance(entries, list):
            raise OllamaError("The transcript could not be split into time entries. Try adding clearer time ranges.")
        return [entry for entry in entries[:12] if isinstance(entry, dict)]

    async def _post_chat(
        self,
        *,
        system_content: str,
        user_content: str,
        num_predict: int | None = None,
    ) -> tuple[str, dict[str, object]]:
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
                "num_predict": num_predict or self.settings.ollama_num_predict,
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
            generated = message["content"]
        if generated is None and isinstance(data.get("response"), str):
            generated = data["response"]
        if not isinstance(generated, str):
            raise OllamaError("Ollama response did not contain generated text.")
        return generated, data

    def _effective_system_instruction(self, system_instruction: str | None = None) -> str:
        return system_instruction.strip() if system_instruction and system_instruction.strip() else self.settings.system_instruction

    @staticmethod
    def _body_system_instruction(system_instruction: str, *, suppress_title: bool) -> str:
        if not suppress_title:
            return system_instruction
        return (
            f"{system_instruction}\n"
            "- Schreibe im JSON-Wert text keine [TITLE]-Zeile; die TITLE-Zeile wird separat erzeugt."
        )

    @staticmethod
    def _split_lines(value: str) -> list[str]:
        return value.replace("\r\n", "\n").replace("\r", "\n").split("\n")

    @staticmethod
    def _should_preserve_line_without_generation(value: str) -> bool:
        return bool(TITLE_LINE_PATTERN.match(value))

    @staticmethod
    def _contains_title_line(value: str) -> bool:
        return any(TITLE_LINE_PATTERN.match(line) for line in value.replace("\r\n", "\n").replace("\r", "\n").split("\n"))

    @staticmethod
    def _is_gpu_aas_jira_entry(value: str) -> bool:
        lines = OllamaService._split_lines(value)
        if not lines:
            return False

        title_line = lines[0].strip()
        # Accept the escaped line break form used in booking text as well.
        if title_line.endswith("\\"):
            title_line = title_line[:-1].rstrip()
        if not GPUAAS_TITLE_PATTERN.fullmatch(title_line):
            return False

        for line in lines[1:]:
            jira_line = line.strip()
            if jira_line.endswith("\\"):
                jira_line = jira_line[:-1].rstrip()
            if GPUAAS_JIRA_TICKET_PATTERN.fullmatch(jira_line):
                return True
        return False

    @staticmethod
    def _should_generate_title_line(system_instruction: str) -> bool:
        return bool(GENERATED_TITLE_DIRECTIVE_PATTERN.search(system_instruction))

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
        return OllamaService._extract_json_field(value, "text") or value.strip()

    @staticmethod
    def _extract_json_field(value: str, field_name: str) -> str | None:
        payload = OllamaService._extract_json_payload(value)
        if isinstance(payload, dict) and isinstance(payload.get(field_name), str):
            return payload[field_name]
        return None

    @staticmethod
    def _extract_json_payload(value: str) -> dict[str, object] | None:
        cleaned = value.strip()
        try:
            payload = json.loads(cleaned)
        except json.JSONDecodeError:
            match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
            if match is None:
                return None
            try:
                payload = json.loads(match.group(0))
            except json.JSONDecodeError:
                return None
        return payload if isinstance(payload, dict) else None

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
    def _remove_metadata_tags(value: str) -> str:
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

    @staticmethod
    def _title_source_text(value: str) -> str:
        lines = []
        for line in value.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
            if TITLE_LINE_PATTERN.match(line):
                continue
            cleaned = TIME_SPAN_TAG_PATTERN.sub("", line)
            cleaned = BREAK_TAG_PATTERN.sub("", cleaned)
            cleaned = BRACKETED_TEXT_PATTERN.sub("", cleaned)
            cleaned = re.sub(r"\s+", " ", cleaned).strip(" -:;,.\n\t ")
            if cleaned:
                lines.append(cleaned)
        return " ".join(lines).strip()

    @classmethod
    def _sanitize_title(cls, value: str, *, fallback_source: str, forbidden_terms: list[str]) -> str:
        cleaned = cls._clean_response(value)
        cleaned = re.sub(r"^\s*\[TITLE\]\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = TIME_SPAN_TAG_PATTERN.sub("", cleaned)
        cleaned = BREAK_TAG_PATTERN.sub("", cleaned)
        cleaned = BRACKETED_TEXT_PATTERN.sub("", cleaned)
        cleaned = cls._remove_forbidden_terms(cleaned, forbidden_terms)
        cleaned = re.sub(r"\s+", " ", cleaned).strip(" \"'`-:;,.\n\t ")
        if not cleaned:
            return cls._fallback_title(fallback_source, forbidden_terms)
        return cls._trim_title(cleaned)

    @classmethod
    def _fallback_title(cls, value: str, forbidden_terms: list[str]) -> str:
        cleaned = cls._title_source_text(value)
        cleaned = cls._remove_forbidden_terms(cleaned, forbidden_terms)
        first_sentence = re.split(r"[.!?]\s+", cleaned, maxsplit=1)[0]
        return cls._trim_title(first_sentence) or "TBD"

    @staticmethod
    def _trim_title(value: str) -> str:
        words = value.split()
        trimmed = " ".join(words[:8])
        return trimmed[:80].rstrip(" \"'`-:;,.") or "TBD"
