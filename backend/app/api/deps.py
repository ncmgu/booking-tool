from functools import lru_cache

from app.config import Settings, get_settings
from app.services.ollama import OllamaService
from app.services.speech_to_text import SpeechToTextService


def get_ollama_service() -> OllamaService:
    settings = get_settings()
    return OllamaService(settings, timeout_seconds=settings.ollama_timeout_seconds)


def get_app_settings() -> Settings:
    return get_settings()


@lru_cache
def get_speech_to_text_service() -> SpeechToTextService:
    return SpeechToTextService(get_settings())
