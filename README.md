# Booking Tool

A local, minimal time tracking app for creating Outlook-compatible calendar bookings. It stores projects and time entries in SQLite, optionally improves rough notes through a local Ollama model, and exports selected entries as one `.ics` file. Entries with the same account number on the same local day are combined into one Outlook event with their booking text joined and their durations summed. Account groups follow their first booking time; a later group moves forward only when needed to avoid overlapping a longer combined block.

## Architecture

- `frontend`: React, TypeScript, Vite, Tailwind CSS
- `backend`: Python 3.12, FastAPI, SQLAlchemy 2.x, Pydantic, Alembic
- `sqlite-data`: named Docker volume mounted at `/data`
- `ollama`: optional local model service reachable through `OLLAMA_BASE_URL`

No external API, cloud storage, authentication, Redis, PostgreSQL, or queue is used.

## Prerequisites

- Docker and Docker Compose
- Optional for local development: Python 3.12 and Node.js 22+

## Quick Start

```bash
cp .env.example .env
docker compose up -d --build
docker compose exec ollama ollama pull qwen3.5:9b
```

Open the UI at `http://localhost:3000`. The backend OpenAPI docs are available at `http://localhost:8000/docs`.

## Environment

`.env.example` contains the main settings:

```env
OLLAMA_BASE_URL=http://ollama:11434
OLLAMA_MODEL=qwen3.5:9b
OLLAMA_TIMEOUT_SECONDS=90
OLLAMA_NUM_PREDICT=160
APP_TIMEZONE=Europe/Zurich
VITE_API_BASE_URL=http://localhost:8000
CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
```

`OLLAMA_SYSTEM_INSTRUCTION` can override the default generation prompt. `OLLAMA_SYSTEM_INSTRUCTION_FILE` can point to a mounted text file containing the prompt.

The default `qwen3.5:9b` model is a newer, stronger option for German text generation and requires roughly 6.6–7.6 GB to download. Generation uses Ollama chat JSON mode with a bounded token budget. Increase `OLLAMA_TIMEOUT_SECONDS` if your local hardware is slow.

## Speech Entries

The UI can record short speech notes, transcribe them with multilingual Whisper `small` running locally on the CPU, and use Ollama to extract editable time-entry drafts. Review the account, times, and rough notes before adding each draft. Bare hour ranges are interpreted as daytime work hours (for example, 3–4 becomes 15:00–16:00) unless the speaker specifies otherwise. The existing booking-text improvement runs after an entry is saved.

The Whisper model downloads on first use and is cached in the `whisper-models` Docker volume. Afterward, transcription runs locally. To provide a model manually, put its faster-whisper files in `models/` and set `STT_MODEL_PATH=/local-models` in `.env`; Compose mounts that folder read-only. Configure `STT_MODEL`, `STT_DEVICE`, `STT_COMPUTE_TYPE`, and `STT_HOTWORDS` to adjust the model, runtime, and technical vocabulary. The default is `small` with CPU `int8` inference.

## Running Without Ollama

The app remains usable when Ollama is down or the model is missing. You can start only the app services:

```bash
docker compose up -d --build backend frontend
```

Users can still track time, edit booking text manually, and export `.ics` files. The UI shows a subtle status when text suggestions are unavailable.

## Pulling the Model

```bash
docker compose exec ollama ollama pull qwen3.5:9b
```

Use a different model by changing `OLLAMA_MODEL` in `.env`, then pull that model name.

## SQLite Data

The database is stored in the `sqlite-data` Docker volume at:

```text
/data/booking-tool.sqlite3
```

Back up the database:

```bash
docker compose exec backend cp /data/booking-tool.sqlite3 /data/booking-tool.backup.sqlite3
docker cp $(docker compose ps -q backend):/data/booking-tool.backup.sqlite3 ./booking-tool.backup.sqlite3
```

Reset all data:

```bash
docker compose down
docker volume rm booking-tool_sqlite-data
```

## Tests

Backend:

```bash
cd backend
python -m pip install -e ".[dev]"
pytest
```

Frontend:

```bash
cd frontend
npm install
npm test
npm run build
```

## Known Limitations

- There is no authentication; this is intended for local use.
- Ollama models are never downloaded automatically.
- The UI focuses on today’s entries, though the API supports date ranges.
- Overlap handling is intentionally lightweight: the app warns and allows explicit confirmation.
