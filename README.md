# Orion AI 🌌

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Next.js](https://img.shields.io/badge/Frontend-Next.js%2014-black)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688)](https://fastapi.tiangolo.com/)
[![Tailwind CSS v4](https://img.shields.io/badge/Styling-Tailwind%20v4-38bdf8)](https://tailwindcss.com/)
[![Python](https://img.shields.io/badge/Python-3.10+-3776ab)](https://www.python.org/)

Orion AI is a premium, production-ready full-stack AI SaaS platform built for scale, performance, and visual elegance. Featuring a glassmorphic dark-theme dashboard, real-time Server-Sent Events (SSE) AI streaming, coding diagnostics, OCR file parsing, workspace content creation templates, usage telemetry tracking, and Stripe subscription simulations.

---

## 📚 Project Documentation Hub

All detailed technical documentation is organized in the [`docs/`](docs/) directory:

- 🏗️ **[System Architecture](docs/ARCHITECTURE.md)** — Architectural topology, SSE stream mechanics, ER diagrams, and security models.
- 📡 **[API Documentation](docs/API_DOCUMENTATION.md)** — RESTful endpoints, SSE streaming specs, auth headers, and request/response payloads.
- 🛠️ **[Setup & Deployment Guide](docs/SETUP_GUIDE.md)** — Comprehensive local development setup, Docker Compose deployment, and troubleshooting.
- 🤝 **[Contributing Guidelines](docs/CONTRIBUTING.md)** — Branch naming conventions, code standards, and Pull Request workflow.
- 📜 **[License](LICENSE)** — MIT License terms.

---

## 🚀 Technology Stack

### Frontend (Client)
- **Next.js 14** (React 18, App Router, TypeScript, React Server Components)
- **Tailwind CSS v4.0** (Native performance, CSS variable configuration system)
- **Framer Motion** (Smooth micro-animations, theme transitions, page loading)
- **Lucide React** (Vector iconography)
- **React Hot Toast** (Modular floating status notifications)

### Backend (Server)
- **FastAPI** (Python 3.10+, asynchronous routing, Pydantic v2 data validations)
- **SQLAlchemy** (Database connection abstraction engine, automatic schema creator)
- **PyJWT** (Secure authentication payload encryption and validations)
- **Passlib & Bcrypt** (Secure salt password hashing)

### Database & Billing
- **PostgreSQL** (Production database, Dockerized)
- **SQLite** (Default local runtime database, zero configuration)
- **Stripe Sandbox** (Subscription billing gateway simulator)

---

## 🛠️ Project Directory Structure

```
orion-ai/
├── backend/                  # FastAPI Python backend server
│   ├── app/
│   │   ├── api/              # API Routers (auth, chat, documents, workspace, agents, stripe, user)
│   │   ├── core/             # Configuration loaders, security protocols, DB engine
│   │   ├── models/           # SQLAlchemy database schemas
│   │   ├── schemas/          # Pydantic validation input/output structures
│   │   └── services/         # AI Service, usage tracking, OCR parser
│   ├── requirements.txt      # Python runtime packages
│   ├── Dockerfile            # Backend deployment blueprint
│   ├── main.py               # Central FastAPI server gateway
│   └── verify_backend.py     # Automated database smoke tester
├── frontend/                 # Next.js 14 React client app
│   ├── app/                  # App Router pages, layouts, and styles
│   ├── components/           # Reusable UI fragments, modals, widgets
│   ├── context/              # Global session hooks (AuthContext, ThemeProvider)
│   ├── services/             # API client & SSE parser
│   ├── package.json          # Node dependencies configuration
│   └── Dockerfile            # Frontend compilation blueprint
├── docs/                     # Comprehensive technical documentation
│   ├── ARCHITECTURE.md       # Architecture & ER diagrams
│   ├── API_DOCUMENTATION.md  # Complete REST & SSE API specification
│   ├── SETUP_GUIDE.md        # Local & Docker installation guide
│   └── CONTRIBUTING.md       # Contribution guidelines
├── .gitignore                # Target ignores for node_modules, venv, DB, envs
├── docker-compose.yml        # Production multi-container coordinator
├── LICENSE                   # MIT License
└── README.md                 # System index
```

---

## 🏎️ Quick Start Guide

### Docker Compose (Recommended)
```bash
# Clone repository
git clone https://github.com/your-username/orion-ai.git
cd orion-ai

# Boot up container cluster
docker-compose up --build
```
- **Frontend App:** [http://localhost:3000](http://localhost:3000)
- **Backend Swagger Docs:** [http://localhost:8000/docs](http://localhost:8000/docs)

---

## 📄 License

Distributed under the MIT License. See [`LICENSE`](LICENSE) for more details.
