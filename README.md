# ORION AI

**Orion AI** is a full-stack AI-powered software development platform built with **Next.js 14 (TypeScript)**, **FastAPI (Python)**, and **SQLAlchemy (SQLite / Supabase PostgreSQL)**.

---

## Architecture Overview

```text
User Browser (Laptop / Phone / Tablet)
        │
        ▼ HTTPS
Netlify Frontend (Next.js 14 + @netlify/plugin-nextjs)
        │  NEXT_PUBLIC_API_URL + Bearer JWT
        ▼ HTTPS + CORS
Render Backend API (FastAPI + Uvicorn + IP Rate Limiting)
        ├──▶ Supabase PostgreSQL (Users, Projects, Chat Sessions, Memory, Agent Tasks)
        └──▶ AI Engine (Google Gemini primary + fallback chain, optional OpenAI Double-Verify)
```

---

## Technology Stack

- **Frontend:** Next.js 14 (App Router), React 18, TypeScript, Tailwind CSS v4, Monaco Editor, React Markdown, Lucide Icons (`frontend/`)
- **Backend:** Python 3.13, FastAPI, Uvicorn, SQLAlchemy 2.0, Pydantic v2, PyJWT, Bcrypt (`backend/`)
- **Database:** SQLite (local dev) / **Supabase PostgreSQL** (`psycopg[binary]`, bounded connection pooling, composite & partial indexes)
- **AI Providers:** Google Gemini (`google-genai`: `gemini-3.5-flash-lite` primary, `gemini-3.1-flash-lite` secondary) + optional OpenAI fallback & Double-Engine Verification
- **Hosting Targets:** Netlify (frontend), Render / Docker (backend), Supabase (PostgreSQL)

---

## Core Features

- **Context-Aware AI Chat:** Multi-turn persistent conversations, Server-Sent Events (SSE) streaming, document attachment, persistent memory injection, abortable generation, retry without duplicate prompts, and optional Double-Engine Verification.
- **Multi-Agent Orchestration:** Planner, Coding, Debugging, Testing, Review, and Documentation agents with complexity detection, live SSE step progress, diffs, and persisted task histories.
- **Responsive Project IDE & Coding Assistant:** Isolated per-user project workspaces, collapsible explorer, content search, Monaco editor with universal language detection, live HTML/CSS/JS preview, mobile `Files` / `Code Editor` / `AI Chat` pane tabs, AST syntax validation, and `.orion_backups` undo snapshots.
- **Persistent User & Project Memory:** Scoped preferences, architectural decisions, and pinned files backed by indexed SQL tables.
- **Document Processing:** PDF (`pypdf`), DOCX (`python-docx`), source text, and Gemini Vision OCR extraction plus streaming workspace template generation.
- **API & Auth Security:** Bcrypt password hashing, PyJWT bearer tokens, explicit origin-checked CORS, IP sliding-window rate limiting (`429 Retry-After`), masked provider diagnostics (`/api/user/providers`), and 10MB upload caps.

---

## Local Setup (Windows PowerShell)

### 1. Backend (FastAPI)
```powershell
cd backend
.\venv\Scripts\Activate.ps1
# First-time setup if venv is missing:
# python -m venv venv
# .\venv\Scripts\pip.exe install -r requirements.txt
copy .env.example .env
# Edit backend/.env with your GEMINI_API_KEY, SECRET_KEY, and optional DATABASE_URL / OPENAI_API_KEY
.\venv\Scripts\uvicorn.exe main:app --host 127.0.0.1 --port 8000 --reload
```

### 2. Frontend (Next.js 14)
```powershell
cd frontend
npm.cmd install
copy .env.example .env.local
# Ensure NEXT_PUBLIC_API_URL=http://localhost:8000
npm.cmd run dev
```

Open `http://localhost:3000`. Backend Swagger UI is at `http://localhost:8000/docs`, and health status is at `http://localhost:8000/health`.

---

## Testing & Quality Checks

```powershell
# Backend automated suite (12 tests covering auth, IDE, streaming, DB indexes, rate limiting, key masking)
cd backend
.\venv\Scripts\python.exe -m pytest tests/test_orion_api.py -v

# Frontend TypeScript & production Next.js build
cd frontend
.\node_modules\.bin\tsc.cmd --noEmit
npm.cmd run build
```

---

## Cloud Deployment & Submission Details

- **GitHub Repository:** https://github.com/srikar-verse/orion-ai
- **Frontend Host:** Netlify ([netlify.toml](netlify.toml))
- **Backend Host:** Render ([render.yaml](render.yaml)) or Docker ([backend/Dockerfile](backend/Dockerfile))
- **Database:** Supabase PostgreSQL (`DATABASE_URL` + optional `orion_postgres_optimization.sql` index script)
- **Step-by-Step Deployment & Custom Domain Guide:** See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)

### Known Cloud Limitations
- **Public Server Code Execution:** In production (`ENVIRONMENT=production`), arbitrary OS compiler execution (`gcc`, `javac`, `python`) and host terminal commands are disabled by default when no isolated Docker daemon is available on the host. Editing, static syntax validation, SQL `:memory:` queries, live HTML/CSS/JS iframe preview, and AI Coding Assistant remain active.
- **Dual-Engine Verification:** Requires both a valid `GEMINI_API_KEY` and funded `OPENAI_API_KEY` (automatically reports single-engine status if either quota/key is unavailable).
