from app.config import Settings, get_settings
from app.services.ollama import OllamaService


def get_ollama_service() -> OllamaService:
    settings = get_settings()
    return OllamaService(settings, timeout_seconds=settings.ollama_timeout_seconds)


def get_app_settings() -> Settings:
    return get_settings()
