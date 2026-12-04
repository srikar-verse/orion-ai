# Orion AI

**Orion AI** is a full-stack AI-powered software engineering workspace built with **Next.js 14 (TypeScript)**, **FastAPI (Python)**, and **SQLAlchemy (SQLite / PostgreSQL)**.

## Core Capabilities

- **Context-Aware AI Chat:** Persistent multi-turn conversations, SSE streaming, document attachment, persistent memory injection, abortable generation, retry without duplicate prompts, and optional Double-Engine Verification.
- **Multi-Agent Orchestration:** Real Planner, Coding, Debugging, Testing, Review, and Documentation agents with complexity detection, selective delegation, live SSE step streaming, timings, unified diffs, and persisted task logs.
- **Coding Assistant & Project IDE:** Isolated per-user/project workspaces, nested collapsible folder tree, content search, multi-tab code editor, 11 languages (`Python`, `C`, `C++`, `Java`, `JavaScript`, `TypeScript`, `HTML`, `CSS`, `SQL`, `JSON`, `Markdown`), 9 AI code actions, AST/stacktrace debugging with `.orion_backups` undo, static syntax validation, and Docker-isolated code execution.
- **Persistent Memory System:** User- and project-scoped architectural decisions, requirements, preferences, and pinned workspace files persisted in SQLite/PostgreSQL.
- **Workspace & Knowledge Documents:** Real PDF (`pypdf`), DOCX (`python-docx`), text, and Gemini Vision OCR ingestion plus streaming template generation (`note`, `report`, `email`, `idea`, `resume`).
- **Authentication & Billing Security:** Bcrypt + PyJWT auth, verified Google OAuth ID token login, password reset token workflow, explicit CORS, and Stripe Checkout + webhook signature verification (explicitly gated when unconfigured).

---

## Local Setup (Windows PowerShell)

### 1. Backend (FastAPI)

```powershell
cd backend
.\venv\Scripts\Activate.ps1
# If first time:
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

Open `http://localhost:3000`. Backend API docs are at `http://localhost:8000/docs`, and health status is at `http://localhost:8000/health`.

---

## Running Tests & Quality Checks

### Backend Tests (`pytest`)
```powershell
cd backend
.\venv\Scripts\pytest.exe -v
```

### Frontend TypeScript, Lint & Production Build
```powershell
cd frontend
npx.cmd tsc --noEmit
npm.cmd run lint
npm.cmd run build
```

---

## Deployment Architecture

- **Frontend (`frontend/`)** -> **Netlify** using [netlify.toml](netlify.toml) (`@netlify/plugin-nextjs`). Set `NEXT_PUBLIC_API_URL` to your deployed backend URL.
- **Backend (`backend/`)** -> **Render** (or Railway / Fly.io / Docker) using [render.yaml](render.yaml) or [backend/Dockerfile](backend/Dockerfile). Set `ENVIRONMENT=production`, `SECRET_KEY`, `DATABASE_URL` (e.g., Supabase PostgreSQL), `ALLOWED_ORIGINS`, and AI keys.
- **Database** -> **Supabase PostgreSQL** (or Render Postgres).

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for full step-by-step instructions and environment variable tables.
