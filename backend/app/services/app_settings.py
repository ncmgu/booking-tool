from __future__ import annotations

from sqlalchemy.orm import Session

from app.config import Settings
from app.database import utcnow
from app.models.app_setting import AppSetting

SYSTEM_INSTRUCTION_KEY = "ollama_system_instruction"


def get_system_instruction_override(db: Session) -> str | None:
    setting = db.get(AppSetting, SYSTEM_INSTRUCTION_KEY)
    if setting is None or not setting.value.strip():
        return None
    return setting.value


def get_effective_system_instruction(db: Session, settings: Settings) -> str:
    return get_system_instruction_override(db) or settings.system_instruction


def has_custom_system_instruction(db: Session) -> bool:
    return get_system_instruction_override(db) is not None


def save_system_instruction_override(db: Session, value: str | None) -> str | None:
    setting = db.get(AppSetting, SYSTEM_INSTRUCTION_KEY)
    if value is None or not value.strip():
        if setting is not None:
            db.delete(setting)
        db.commit()
        return None

    now = utcnow()
    if setting is None:
        setting = AppSetting(key=SYSTEM_INSTRUCTION_KEY, value=value, updated_at=now)
        db.add(setting)
    else:
        setting.value = value
        setting.updated_at = now
    db.commit()
    return value
