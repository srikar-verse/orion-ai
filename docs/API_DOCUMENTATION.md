# Orion AI — API Documentation 📡

The Orion AI backend exposes a RESTful API along with Server-Sent Events (SSE) streaming endpoints.

- **Base URL (Local)**: `http://localhost:8000`
- **Interactive Swagger Docs**: `http://localhost:8000/docs`
- **ReDoc UI**: `http://localhost:8000/redoc`

---

## 🔐 Authentication Header

For authenticated routes, pass the JWT token in the HTTP Authorization header:

```http
Authorization: Bearer <YOUR_JWT_TOKEN>
```

---

## 1. Authentication Endpoints (`/api/auth`)

### 1.1 Register User
- **Endpoint**: `POST /api/auth/register`
- **Auth Required**: No
- **Request Body**:
```json
{
  "email": "user@example.com",
  "password": "SecurePassword123!",
  "full_name": "Jane Doe"
}
```
- **Response (201 Created)**:
```json
{
  "access_token": "eyJhbGciOiJIUzI1Ni...",
  "token_type": "bearer",
  "user": {
    "id": 1,
    "email": "user@example.com",
    "full_name": "Jane Doe",
    "tier": "free"
  }
}
```

---

### 1.2 Login User
- **Endpoint**: `POST /api/auth/login`
- **Auth Required**: No
- **Request Body**:
```json
{
  "email": "user@example.com",
  "password": "SecurePassword123!"
}
```
- **Response (200 OK)**:
```json
{
  "access_token": "eyJhbGciOiJIUzI1Ni...",
  "token_type": "bearer"
}
```

---

### 1.3 Get Current User Profile
- **Endpoint**: `GET /api/auth/me`
- **Auth Required**: Yes
- **Response (200 OK)**:
```json
{
  "id": 1,
  "email": "user@example.com",
  "full_name": "Jane Doe",
  "tier": "pro",
  "chats_today": 4,
  "files_today": 1
}
```

---

## 2. Chat & AI Streaming Endpoints (`/api/chat`)

### 2.1 Stream AI Chat Response (SSE)
- **Endpoint**: `POST /api/chat/stream`
- **Auth Required**: Yes
- **Request Body**:
```json
{
  "prompt": "Explain Quantum Computing in 3 bullet points.",
  "document_id": null,
  "session_id": "sess_9823412"
}
```
- **Response**: `text/event-stream` (Server-Sent Events)
```http
HTTP/1.1 200 OK
Content-Type: text/event-stream

data: {"token": "Quantum "}
data: {"token": "computing "}
data: {"token": "uses "}
data: {"token": "qubits..."}
data: [DONE]
```

---

### 2.2 Get Chat History
- **Endpoint**: `GET /api/chat/history`
- **Auth Required**: Yes
- **Response (200 OK)**:
```json
[
  {
    "id": 101,
    "session_id": "sess_9823412",
    "prompt": "What is Python?",
    "response": "Python is a high-level programming language...",
    "created_at": "2026-09-11T12:00:00Z"
  }
]
```

---

## 3. Document Management & OCR (`/api/documents`)

### 3.1 Upload Document
- **Endpoint**: `POST /api/documents/upload`
- **Auth Required**: Yes
- **Content-Type**: `multipart/form-data`
- **Form Parameters**: `file` (File binary: PDF, TXT, DOCX, PNG, JPG)
- **Response (200 OK)**:
```json
{
  "id": 12,
  "filename": "q4_financials.pdf",
  "file_type": "application/pdf",
  "extracted_text_preview": "Q4 Revenue reached $4.2M...",
  "file_size": 248900
}
```

---

### 3.2 List User Documents
- **Endpoint**: `GET /api/documents/list`
- **Auth Required**: Yes
- **Response (200 OK)**:
```json
[
  {
    "id": 12,
    "filename": "q4_financials.pdf",
    "file_type": "application/pdf",
    "created_at": "2026-09-11T14:00:00Z"
  }
]
```

---

## 4. Coding Diagnostics Agent (`/api/agents`)

### 4.1 Run Code Diagnostics
- **Endpoint**: `POST /api/agents/diagnose`
- **Auth Required**: Yes
- **Request Body**:
```json
{
  "code": "def fib(n):\n return fib(n-1) + fib(n-2)",
  "language": "python",
  "action": "optimize"
}
```
- **Response (200 OK)**:
```json
{
  "status": "success",
  "diagnostics": {
    "bugs_detected": ["Infinite recursion risk for base cases n<=1"],
    "time_complexity_before": "O(2^n)",
    "time_complexity_after": "O(n)",
    "refactored_code": "def fib(n, memo={}):\n  if n <= 1: return n\n  if n not in memo:\n    memo[n] = fib(n-1, memo) + fib(n-2, memo)\n  return memo[n]"
  }
}
```

---

## 5. Workspace & Templates (`/api/workspace`)

### 5.1 List Workspace Templates
- **Endpoint**: `GET /api/workspace/templates`
- **Auth Required**: Yes
- **Response (200 OK)**: Returns template metadata list (Business Report, Resume, Technical Spec, Client Email).

---

## 6. Telemetry & Stripe Billing (`/api/user`, `/api/stripe`)

### 6.1 Create Stripe Checkout Session
- **Endpoint**: `POST /api/stripe/create-checkout-session`
- **Auth Required**: Yes
- **Response (200 OK)**:
```json
{
  "checkout_url": "http://localhost:3000/dashboard?billing_status=success",
  "session_id": "cs_test_123456"
}
```
