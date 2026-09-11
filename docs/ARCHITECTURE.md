# Orion AI — System Architecture 🏗️

This document details the architectural design, system topology, dataflow pipelines, security model, and schema structures for the **Orion AI** full-stack SaaS platform.

---

## 📐 System Overview

Orion AI is built as a micro-decoupled full-stack application featuring a dynamic React/Next.js frontend and an asynchronous FastAPI Python backend core.

```
+-----------------------------------------------------------------------+
|                           CLIENT TIER                                 |
|                                                                       |
|   +---------------------------------------------------------------+   |
|   |         Next.js 14 Client App (App Router + Tailwind v4)      |   |
|   |  - Glassmorphic UI & Dark Theme Dashboard                     |   |
|   |  - React Context (AuthContext & ThemeProvider)                |   |
|   |  - SSE Event Stream Reader (fetch & ReadableStream reader)    |   |
|   +-------------------------------+-------------------------------+   |
+-----------------------------------|-----------------------------------+
                                    | REST & Server-Sent Events (SSE)
                                    v
+-----------------------------------------------------------------------+
|                           SERVER TIER                                 |
|                                                                       |
|   +---------------------------------------------------------------+   |
|   |                  FastAPI Async Gateway (Python)               |   |
|   |  - Middleware: CORS, Security Header Inspection               |   |
|   |  - Auth Core: PyJWT + Passlib/Bcrypt Passwords                |   |
|   |  - Services: AI Generator (Mock/LLM), File OCR, Telemetry     |   |
|   +-------------------------------+-------------------------------+   |
+-----------------------------------|-----------------------------------+
                                    |
            +-----------------------+-----------------------+
            | SQLAlchemy ORM                                | Stripe API Gateway
            v                                               v
+-----------------------+                       +-----------------------+
|    DATABASE TIER      |                       |    EXTERNAL SERVICES  |
| SQLite (Local) or     |                       | Stripe Sandbox /      |
| PostgreSQL (Docker)   |                       | Payment Webhooks      |
+-----------------------+                       +-----------------------+
```

---

## ⚡ Core Engine & Dataflow Pipelines

### 1. Server-Sent Events (SSE) Streaming Flow
Orion AI streams AI response tokens in real-time to eliminate UI latency perceptions during long text generations.

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Frontend as Next.js Client
    participant API as FastAPI Server
    participant AIService as AI Service Engine
    participant DB as SQLite/PostgreSQL

    User->>Frontend: Submit prompt / Document inquiry
    Frontend->>API: POST /api/chat/stream (Bearer JWT + payload)
    API->>API: Verify JWT token & check daily telemetry quotas
    alt Quota Exceeded
        API-->>Frontend: 429 Too Many Requests (JSON)
    else Quota Valid
        API->>AIService: Request generator stream chunking
        loop Streaming Response Chunks
            AIService-->>API: Yield event chunk data
            API-->>Frontend: HTTP 200 SSE (`data: {"text": "..."}`)
            Frontend-->>User: Render real-time typing animation
        end
        API->>DB: Log conversation message & increment telemetry counter
    end
```

---

### 2. Document Parsing & OCR Pipeline
Uploaded documents undergo content extraction and chunking for reference-grounded AI responses.

```mermaid
graph TD
    A[File Upload input] --> B{Check Content-Type}
    B -->|text/plain, .txt| C[Direct UTF-8 Parser]
    B -->|application/pdf| D[PDF Text Extraction Service]
    B -->|image/png, jpg, webp| E[OCR Processing Engine]
    C --> F[Text Chunking & Token Indexer]
    D --> F
    E --> F
    F --> G[(Database Storage & File Ref ID)]
```

---

## 🔒 Security Architecture

| Security Layer | Implementation Detail |
| :--- | :--- |
| **Password Hashing** | Passlib with `bcrypt` salt rounds for secure authentication database storage. |
| **Token Verification** | `PyJWT` stateless JSON Web Tokens passed via HTTP `Authorization: Bearer <JWT>`. |
| **CSRF & CORS** | Expressive FastAPI CORS headers explicitly matching frontend client origins. |
| **Quota Telemetry** | Daily request limit check enforced per user account tier (Free vs Pro). |

---

## 🗄️ Database Schema & ORM Models

The database models are powered by SQLAlchemy. Below is the Entity Relationship Model overview:

### Entity Relationship Model

```
+------------------+         +----------------------+
|      Users       | 1     * |    Chat History      |
+------------------+---------+----------------------+
| id (PK)          |         | id (PK)              |
| email (Unique)   |         | user_id (FK)         |
| hashed_password  |         | session_id           |
| full_name        |         | prompt               |
| tier (Free/Pro)  |         | response             |
| created_at       |         | created_at           |
+--------+---------+         +----------------------+
         |
         | 1
         |
         | *
+--------+---------+         +----------------------+
|    Documents     | 1     * | Workspace Documents  |
+------------------+---------+----------------------+
| id (PK)          |         | id (PK)              |
| user_id (FK)     |         | user_id (FK)         |
| filename         |         | template_id          |
| file_type        |         | title                |
| extracted_text   |         | content              |
| file_size        |         | created_at           |
| created_at       |         +----------------------+
+------------------+
```

---

## 🎨 Tech Stack Blueprint

- **Frontend**: Next.js 14 (App Router), TypeScript, Tailwind CSS v4, Framer Motion, Lucide Icons, React Hot Toast.
- **Backend**: FastAPI, Asynchronous Python 3.10+, Pydantic v2 validation schemas, SQLAlchemy ORM.
- **Database**: PostgreSQL (Production) / SQLite (Development).
- **Containerization**: Docker & Docker Compose multi-container setup.
