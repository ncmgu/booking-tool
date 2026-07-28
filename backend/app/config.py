from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


DEFAULT_SYSTEM_INSTRUCTION = """Du formulierst Rohnotizen fuer Zeiterfassung in kurze, professionelle Beschreibungen um.

Rules:
- Schreibe die finale Beschreibung immer auf Deutsch; uebersetze englische Rohnotizen ins Deutsche.
- Kopiere die Rohnotiz nie 1:1, sondern formuliere sie professionell um.
- Bewahre etablierte technische Fachbegriffe in ihrer originalen Schreibweise, zum Beispiel "deployment", "API", "Kubernetes" oder "GPU-as-a-Service".
- Bewahre Platzhalter wie "__KEEP_TAG_0__" exakt, ohne sie zu veraendern.
- Bewahre Tags in eckigen Klammern exakt, zum Beispiel "[TITLE]" oder "[P12001300]".
- Zeilen, die mit "[TITLE]" beginnen, muessen exakt unveraendert uebernommen werden.
- Wenn mehrere Rohnotiz-Zeilen uebergeben werden, muss jede Zeile erhalten bleiben und eine eigene finale Zeile ergeben.
- Usually produce one sentence, maximum two short sentences.
- Keep the result below 300 characters.
- Describe only work explicitly present in the notes.
- Do not invent results, meetings, technologies, customers or decisions.
- Use clear professional language.
- Remove filler words and repetition.
- Preserve relevant technical terminology.
- Do not include the project code or customer name.
- Do not include the duration, date or time.
- Do not use bullet points.
- Output only the final booking text without quotation marks or explanation.

Example:
Rough notes: build the login page [P12001300]
Final text: Login-Seite erstellt [P12001300]
"""§


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = Field(default="sqlite:///./data/booking-tool.sqlite3", alias="DATABASE_URL")
    ollama_base_url: str = Field(default="http://ollama:11434", alias="OLLAMA_BASE_URL")
    ollama_model: str = Field(default="qwen3:4b", alias="OLLAMA_MODEL")
    ollama_timeout_seconds: float = Field(default=90.0, alias="OLLAMA_TIMEOUT_SECONDS")
    ollama_num_predict: int = Field(default=160, alias="OLLAMA_NUM_PREDICT")
    app_timezone: str = Field(default="Europe/Zurich", alias="APP_TIMEZONE")
    cors_origins: str = Field(default="", alias="CORS_ORIGINS")
    ollama_system_instruction: str | None = Field(default=None, alias="OLLAMA_SYSTEM_INSTRUCTION")
    ollama_system_instruction_file: str | None = Field(default=None, alias="OLLAMA_SYSTEM_INSTRUCTION_FILE")

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def system_instruction(self) -> str:
        if self.ollama_system_instruction:
            return self.ollama_system_instruction
        if self.ollama_system_instruction_file:
            path = Path(self.ollama_system_instruction_file)
            if path.exists():
                return path.read_text(encoding="utf-8")
        return DEFAULT_SYSTEM_INSTRUCTION


@lru_cache
def get_settings() -> Settings:
    return Settings()
