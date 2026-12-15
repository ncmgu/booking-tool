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
- Bewahre Tags in eckigen Klammern exakt, zum Beispiel "[TITLE]".
- Tags im Format [P...] sind Pausenmetadaten und duerfen nie im Buchungstext erscheinen.
- Zeilen, die mit "[TITLE]" beginnen, muessen exakt unveraendert uebernommen werden.
- Wenn mehrere Rohnotiz-Zeilen uebergeben werden, muss jede Zeile erhalten bleiben und eine eigene finale Zeile ergeben.
- Usually produce one sentence, maximum two short sentences.
- Keep the result below 300 characters.
- Describe only work explicitly present in the notes.
- Do not invent results, meetings, technologies, customers or decisions.
- Use clear professional language.
- Remove filler words and repetition.
- Bevorzuge eine kurze Tätigkeitsphrase statt eines Berichts in der Ich-Form. Entferne Fülltext wie "Ich habe" und "in diesem Zeitfenster".
- Preserve relevant technical terminology.
- Do not include the project code or customer name.
- Do not include the duration, date or time.
- Do not use bullet points.
- Output only the final booking text without quotation marks or explanation.

Example:
Rough notes: build the login page [P12001300]
Final text: Login-Seite erstellt

Rough notes: Habe in diesem Zeitfenster einen OpenShift Cluster aufgesetzt
Final text: OpenShift Cluster aufgesetzt
"""


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = Field(default="sqlite:///./data/booking-tool.sqlite3", alias="DATABASE_URL")
    ollama_base_url: str = Field(default="http://ollama:11434", alias="OLLAMA_BASE_URL")
    ollama_model: str = Field(default="qwen3.5:9b", alias="OLLAMA_MODEL")
    ollama_timeout_seconds: float = Field(default=90.0, alias="OLLAMA_TIMEOUT_SECONDS")
    ollama_num_predict: int = Field(default=160, alias="OLLAMA_NUM_PREDICT")
    stt_model: str = Field(default="small", alias="STT_MODEL")
    stt_device: str = Field(default="cpu", alias="STT_DEVICE")
    stt_compute_type: str = Field(default="int8", alias="STT_COMPUTE_TYPE")
    stt_model_cache: str = Field(default="/models/faster-whisper", alias="STT_MODEL_CACHE")
    stt_model_path: str | None = Field(default=None, alias="STT_MODEL_PATH")
    stt_hotwords: str = Field(
        default=(
            "OpenShift, Kubernetes, container, containers, Docker, Helm, Argo CD, GitOps, Terraform, Ansible, "
            "Linux, pod, pods, cluster, namespace, deployment, CI/CD, API, microservices, AWS, Azure, "
            "PostgreSQL, GitLab, GitHub Actions, Jenkins, Istio, Prometheus, Grafana, Red Hat"
        ),
        alias="STT_HOTWORDS",
    )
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
