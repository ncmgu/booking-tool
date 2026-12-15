from __future__ import annotations

import os
import tempfile
from dataclasses import dataclass
from pathlib import Path
from threading import Lock

from faster_whisper import WhisperModel
from starlette.concurrency import run_in_threadpool

from app.config import Settings

ALLOWED_AUDIO_SUFFIXES = {".webm", ".mp4", ".m4a", ".wav", ".mp3", ".ogg", ".flac", ".mpeg", ".mpga"}


class SpeechToTextError(RuntimeError):
    pass


@dataclass(frozen=True)
class SpeechTranscript:
    transcript: str
    language: str | None


class SpeechToTextService:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._model: WhisperModel | None = None
        self._model_lock = Lock()
        self._inference_lock = Lock()

    async def transcribe(self, audio: bytes, filename: str | None = None) -> SpeechTranscript:
        suffix = Path(filename or "recording.webm").suffix.lower()
        if suffix not in ALLOWED_AUDIO_SUFFIXES:
            suffix = ".webm"
        return await run_in_threadpool(self._transcribe_sync, audio, suffix)

    def _get_model(self) -> WhisperModel:
        if self._model is not None:
            return self._model
        with self._model_lock:
            if self._model is None:
                Path(self.settings.stt_model_cache).mkdir(parents=True, exist_ok=True)
                try:
                    model_source = self.settings.stt_model
                    if self.settings.stt_model_path:
                        local_model_path = Path(self.settings.stt_model_path)
                        required_files = ("config.json", "model.bin", "tokenizer.json", "vocabulary.txt")
                        missing_files = [name for name in required_files if not (local_model_path / name).is_file()]
                        if missing_files:
                            raise SpeechToTextError(
                                f"Local speech model at '{local_model_path}' is missing: {', '.join(missing_files)}."
                            )
                        model_source = str(local_model_path)
                    self._model = WhisperModel(
                        model_source,
                        device=self.settings.stt_device,
                        compute_type=self.settings.stt_compute_type,
                        download_root=self.settings.stt_model_cache,
                    )
                except SpeechToTextError:
                    raise
                except Exception as exc:
                    raise SpeechToTextError(
                        f"Could not load speech model '{self.settings.stt_model}': {str(exc)[:500]}"
                    ) from exc
        return self._model

    def _transcribe_sync(self, audio: bytes, suffix: str) -> SpeechTranscript:
        temp_path: str | None = None
        try:
            with tempfile.NamedTemporaryFile(prefix="booking-tool-audio-", suffix=suffix, delete=False) as audio_file:
                audio_file.write(audio)
                temp_path = audio_file.name

            model = self._get_model()
            with self._inference_lock:
                segments, info = model.transcribe(
                    temp_path,
                    language=None,
                    task="transcribe",
                    beam_size=5,
                    hotwords=self.settings.stt_hotwords or None,
                    vad_filter=True,
                    condition_on_previous_text=False,
                )
                transcript = " ".join(segment.text.strip() for segment in segments if segment.text.strip()).strip()
            if not transcript:
                raise SpeechToTextError("No speech was detected. Try recording again closer to the microphone.")
            return SpeechTranscript(transcript=transcript, language=info.language)
        except SpeechToTextError:
            raise
        except Exception as exc:
            raise SpeechToTextError(f"Speech transcription failed: {str(exc)[:500]}") from exc
        finally:
            if temp_path is not None:
                try:
                    os.unlink(temp_path)
                except OSError:
                    pass
