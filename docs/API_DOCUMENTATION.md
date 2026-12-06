# Orion AI — API Documentation

The Orion AI FastAPI backend exposes REST endpoints and Server-Sent Events (SSE) streams for authentication, multi-agent orchestration, AI chat/coding, isolated per-project workspaces, document OCR/parsing, memory context, analytics, and Stripe billing.

- **Local Base URL**: `http://localhost:8000`
- **Swagger UI**: `http://localhost:8000/docs`
- **ReDoc**: `http://localhost:8000/redoc`

---

## Authentication Header

Protected routes require a JWT Bearer token returned from `/api/auth/register`, `/api/auth/login`, or `/api/auth/google`:

```http
Authorization: Bearer <YOUR_JWT_TOKEN>
```

---

## 1. System & Health (`/`, `/health`)

- `GET /` — Returns basic service status (`online` / `degraded`), `system`, `version`, and `database` connectivity.
- `GET /health` — Structured readiness check returning `status`, `version`, `environment`, `database.connected`, `ai_providers`, `sandbox` (`mode`, `execution_enabled`, `docker_available`), and `billing.stripe_configured`.

---

## 2. Authentication (`/api/auth`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | No | Create account (`email`, `username`, `password`) and return JWT + user profile |
| `POST` | `/api/auth/login` | No | Authenticate (`email`, `password`) and return JWT + user profile |
| `POST` | `/api/auth/forgot-password` | No | Create a persistent time-limited `PasswordResetToken` (`dev_reset_token` exposed only in non-production) |
| `POST` | `/api/auth/reset-password` | No | Reset password using a valid reset `token` and `new_password` |
| `GET` | `/api/auth/google/status` | No | Report whether `GOOGLE_CLIENT_ID` is configured (`enabled`, `client_id_configured`) |
| `POST` | `/api/auth/google` | No | Verify a signed Google ID token (`credential`) via `google.oauth2.id_token` (returns `503` when Google OAuth is unconfigured) |

---

## 3. User Profile, Usage & Analytics (`/api/user`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/user/me` | Yes | Return authenticated user details |
| `PUT` | `/api/user/profile` | Yes | Update `username` and `avatar_url` |
| `PUT` | `/api/user/password` | Yes | Change password after verifying current password |
| `GET` | `/api/user/usage` | Yes | Return daily chat/file/code usage counters and UTC reset date |
| `GET` | `/api/user/analytics` | Yes | Return real database usage and entity counts (`projects`, `chat_sessions`, `chat_messages`, `agent_tasks`, `completed_tasks`, `failed_tasks`, `uploaded_documents`, `saved_documents`, `memories`) |

---

## 4. Projects (`/api/projects`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/projects` | Yes | List user-owned projects |
| `POST` | `/api/projects` | Yes | Create a project and initialize an isolated workspace directory (`user_{id}/project_{id}`) |
| `GET` | `/api/projects/{project_id}` | Yes | Get single project owned by user |
| `PUT` | `/api/projects/{project_id}` | Yes | Update project metadata (`name`, `description`, `language`) |
| `DELETE` | `/api/projects/{project_id}` | Yes | Delete project metadata and workspace |

---

## 5. AI Chat & Coding Stream (`/api/chat`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/chat/assistant/stream` | Yes | Stream assistant drawer response via SSE (`text/event-stream`) |
| `GET` | `/api/chat/sessions` | Yes | List user chat sessions |
| `POST` | `/api/chat/sessions` | Yes | Create a new chat session (`title`, optional `project_id`) |
| `PUT` | `/api/chat/sessions/{session_id}` | Yes | Rename a chat session |
| `DELETE` | `/api/chat/sessions/{session_id}` | Yes | Delete a chat session and its messages |
| `GET` | `/api/chat/sessions/{session_id}/messages` | Yes | Retrieve ordered messages in a session |
| `POST` | `/api/chat/sessions/{session_id}/stream` | Yes | Stream persisted AI reply (`content`, `double_verify`, `use_memory`, `retry`) via SSE |
| `POST` | `/api/chat/code/stream` | Yes | Stream Coding Assistant explanation/generation (`prompt`, `code`, `language`, `action`, `project_id`, `double_verify`) via SSE |
| `POST` | `/api/chat/ide/stream` | Yes | Stream live IDE context-aware AI chat connected to unsaved editor buffer, selection, cursor line, project files, and compiler errors via SSE |

---

## 6. Multi-Agent Orchestration (`/api/agents`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/agents/orchestrate` | Yes | Stream multi-agent pipeline (`Planner -> Coder -> Debugger -> Tester -> Reviewer -> Docs`) via SSE (`prompt`, `project_id`, optional `context_code`, `double_verify`) |
| `GET` | `/api/agents/tasks` | Yes | List persisted `AgentTask` records for the current user |
| `GET` | `/api/agents/tasks/{task_id}` | Yes | Retrieve task status and ordered `AgentExecutionStep` records |
| `GET` | `/api/agents/settings` | Yes | Get user's multi-agent preferences (`default_mode`, `auto_apply_fixes`, `enable_double_verify`) |
| `PUT` | `/api/agents/settings` | Yes | Update multi-agent preferences |

---

## 7. Isolated Workspace & IDE Control (`/api/workspace`)

All filesystem routes scope paths strictly inside `WORKSPACES_ROOT/user_{id}/project_{project_id}` via `safe_resolve_within`.

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/workspace/sandbox-status` | Yes | Report `SandboxService` status (`sandbox_mode`, `execution_enabled`, `docker_available`) |
| `GET` | `/api/workspace/languages` | Yes | List supported workspace languages and file metadata |
| `GET` | `/api/workspace/dependencies` | Yes | Read `requirements.txt` / `package.json` dependency summary for active project |
| `GET` | `/api/workspace/tree` | Yes | Return directory tree for `project_id` |
| `POST` | `/api/workspace/search` | Yes | Search filenames and text across project workspace |
| `POST` | `/api/workspace/read` | Yes | Read UTF-8 file content within project |
| `POST` | `/api/workspace/write` | Yes | Create or update file content within project |
| `POST` | `/api/workspace/static-check` | Yes | Run non-executing AST/JSON/syntax validation via `SandboxService.static_validate_file` |
| `POST` | `/api/workspace/create-folder` | Yes | Create nested directory within project |
| `POST` | `/api/workspace/upload-file` | Yes | Upload a file (`multipart/form-data`) into project directory |
| `POST` | `/api/workspace/rename` | Yes | Rename or move file/directory within project |
| `POST` | `/api/workspace/delete-info` | Yes | Preview impact before deleting file/directory |
| `POST` | `/api/workspace/delete` | Yes | Delete file/directory within project |
| `POST` | `/api/workspace/duplicate` | Yes | Duplicate a file inside the project |
| `POST` | `/api/workspace/detect-language` | Yes | Detect language by filename/extension or code content heuristics |
| `GET` | `/api/workspace/run-config` | Yes | Inspect project entry points, `package.json` scripts, smart run action, and host toolchains |
| `POST` | `/api/workspace/build` | Yes | Compile/check active file and return structured compiler diagnostics (`problems[]`) |
| `POST` | `/api/workspace/run` | Yes | Compile/execute active file or `npm_script` (or trigger HTML preview) via Docker or trusted local runner |
| `POST` | `/api/workspace/stop` | Yes | Terminate active process by `run_id` |
| `POST` | `/api/workspace/exec/start` | Yes | Start a persistent interactive execution session with live `stdin`/`stdout`/`stderr` |
| `GET` | `/api/workspace/exec/{session_id}` | Yes | Poll incremental stdout/stderr/stdin events and process status (`since` sequence) |
| `GET` | `/api/workspace/exec/{session_id}/stream` | Yes | Stream real-time stdout/stderr/stdin/exit events via SSE (`text/event-stream`) |
| `POST` | `/api/workspace/exec/{session_id}/input` | Yes | Write live keyboard `stdin` bytes (or `eof`) into a running program |
| `POST` | `/api/workspace/exec/{session_id}/stop` | Yes | Stop an active interactive execution session |
| `POST` | `/api/workspace/terminal` | Yes | Execute allowlisted developer CLI commands scoped inside project `cwd` in trusted local mode |
| `POST` | `/api/workspace/import-zip` | Yes | Extract an uploaded `.zip` project archive safely into workspace |
| `POST` | `/api/workspace/import-files` | Yes | Batch-import folder files preserving nested structure |
| `POST` | `/api/workspace/preview-token` | Yes | Mint signed short-lived token for live HTML/CSS/JS workspace preview |
| `GET` | `/api/workspace/preview/{preview_token}/{asset_path}` | Token | Serve live HTML/CSS/JS/image assets cleanly with JS error bridge |
| `POST` | `/api/workspace/run-command` | Yes | Run file execution or allowlisted command via Docker sandbox or trusted local runner (`DISABLED` in public prod without Docker) |
| `GET` | `/api/workspace/git-status` | Yes | Run `git status` inside project directory when `.git` exists |
| `POST` | `/api/workspace/debug` | Yes | Diagnose traceback/error and produce AI unified diff patch |
| `POST` | `/api/workspace/apply-fix` | Yes | Apply fix with automatic `.orion_backups` snapshot |
| `POST` | `/api/workspace/undo-fix` | Yes | Restore previous `.orion_backups` file snapshot |
| `POST` | `/api/workspace/install-dependency` | Yes | Validate package name and append safely to `requirements.txt` or `package.json` |
| `GET` | `/api/workspace/recent-changes` | Yes | Retrieve recent per-user IDE file change logs |

---

## 8. Workspace Document Generation & Saved Docs (`/api/workspace`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/workspace/generate` | Yes | Generate structured technical specification, architecture doc, README, or report via AI |
| `GET` | `/api/workspace/documents` | Yes | List user's saved generated documents |
| `POST` | `/api/workspace/documents` | Yes | Save a generated document |
| `GET` | `/api/workspace/documents/{doc_id}` | Yes | Retrieve a saved document |
| `PUT` | `/api/workspace/documents/{doc_id}` | Yes | Update a saved document |
| `DELETE` | `/api/workspace/documents/{doc_id}` | Yes | Delete a saved document |

---

## 9. Memory & Context (`/api/context`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/context/` | Yes | List pinned workspace files for a project |
| `POST` | `/api/context/add` | Yes | Pin a workspace file path into active project memory |
| `POST` | `/api/context/remove` | Yes | Unpin a workspace file from context |
| `DELETE` | `/api/context/clear` | Yes | Clear pinned workspace files |
| `GET` | `/api/context/memories` | Yes | List persistent user/project `MemoryItem` records |
| `POST` | `/api/context/memories` | Yes | Create persistent memory note (`key`, `content`, optional `project_id`) |
| `PUT` | `/api/context/memories/{memory_id}` | Yes | Update memory item |
| `DELETE` | `/api/context/memories/{memory_id}` | Yes | Delete memory item |

---

## 10. Uploaded Documents & OCR (`/api/documents`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/documents/upload` | Yes | Upload PDF, DOCX, TXT/MD/code, or PNG/JPG for real extraction (`pypdf`, `python-docx`, UTF-8 text, or Gemini Vision OCR) |
| `GET` | `/api/documents` | Yes | List user's uploaded documents |
| `DELETE` | `/api/documents/{doc_id}` | Yes | Delete uploaded document |
| `GET` | `/api/documents/{doc_id}/summary` | Yes | Generate AI summary of extracted document text |

---

## 11. Stripe Billing (`/api/stripe`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/stripe/status` | Yes | Return `billing_configured`, `webhook_configured`, `mode` (`stripe` / `development_simulation` / `unavailable`), and `current_tier` |
| `POST` | `/api/stripe/checkout` | Yes | Create Stripe Checkout Session when Stripe keys are configured (`503` if unconfigured) |
| `POST` | `/api/stripe/upgrade` | Yes | Non-production dev-only tier upgrade (`403` when `IS_PRODUCTION` or `ALLOW_DEV_BILLING=false`) |
| `POST` | `/api/stripe/downgrade` | Yes | Non-production dev-only tier downgrade |
| `POST` | `/api/stripe/webhook` | No (Signed) | Verify `stripe-signature` via `stripe.Webhook.construct_event` and update subscription tier |
