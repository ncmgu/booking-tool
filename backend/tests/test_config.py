from app.config import DEFAULT_SYSTEM_INSTRUCTION


def test_default_prompt_requires_german_and_preserves_tags() -> None:
    assert "immer auf Deutsch" in DEFAULT_SYSTEM_INSTRUCTION
    assert "technische Fachbegriffe" in DEFAULT_SYSTEM_INSTRUCTION
    assert '"deployment"' in DEFAULT_SYSTEM_INSTRUCTION
    assert "__KEEP_TAG_0__" in DEFAULT_SYSTEM_INSTRUCTION
    assert '"[TITLE]"' in DEFAULT_SYSTEM_INSTRUCTION
    assert 'mit "[TITLE]" beginnen' in DEFAULT_SYSTEM_INSTRUCTION
    assert "jede Zeile erhalten" in DEFAULT_SYSTEM_INSTRUCTION
    assert "Login-Seite erstellt [P12001300]" in DEFAULT_SYSTEM_INSTRUCTION
