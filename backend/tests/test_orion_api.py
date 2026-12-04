import os
import sys
import json
import tempfile
import shutil
import pytest

# Configure isolated test environment BEFORE importing app modules
_TEST_TMP = tempfile.mkdtemp(prefix="orion_pytest_")
os.environ["ENVIRONMENT"] = "development"
os.environ["DATABASE_URL"] = f"sqlite:///{os.path.join(_TEST_TMP, 'test_orion.db').replace(os.sep, '/')}"
os.environ["ORION_WORKSPACES_ROOT"] = os.path.join(_TEST_TMP, "workspaces")
os.environ["SECRET_KEY"] = "test-only-secret-key-at-least-32-chars"
os.environ["ALLOW_DEV_BILLING"] = "false"

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from fastapi.testclient import TestClient  # noqa: E402
from main import app  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c
    shutil.rmtree(_TEST_TMP, ignore_errors=True)


def _register_and_auth(client: TestClient, email: str, username: str, password: str = "SecurePass123!"):
    r = client.post("/api/auth/register", json={"email": email, "username": username, "password": password})
    assert r.status_code == 200, r.text
    data = r.json()
    token = data["access_token"]
    return {"Authorization": f"Bearer {token}"}, data["user"]


def test_health_and_root(client: TestClient):
    r_root = client.get("/")
    assert r_root.status_code == 200
    assert r_root.json()["database"] == "connected"

    r_health = client.get("/health")
    assert r_health.status_code == 200
    body = r_health.json()
    assert body["status"] == "healthy"
    assert body["database"]["connected"] is True
    assert "ai_providers" in body
    assert "sandbox" in body


def test_auth_security_and_ownership_isolation(client: TestClient):
    headers_a, user_a = _register_and_auth(client, "alice@example.com", "Alice")
    headers_b, user_b = _register_and_auth(client, "bob@example.com", "Bob")

    # Duplicate email rejected
    dup = client.post("/api/auth/register", json={"email": "alice@example.com", "username": "Dup", "password": "Password123!"})
    assert dup.status_code == 400

    # Login works
    login = client.post("/api/auth/login", json={"email": "alice@example.com", "password": "SecurePass123!"})
    assert login.status_code == 200

    # Wrong password rejected
    bad_login = client.post("/api/auth/login", json={"email": "alice@example.com", "password": "WrongPassword"})
    assert bad_login.status_code == 401

    # Unverified Google login bypass is blocked when GOOGLE_CLIENT_ID is unset
    g_res = client.post("/api/auth/google", json={"credential": '{"email": "alice@example.com"}'})
    assert g_res.status_code == 503

    # Password reset flow generates token and resets cleanly
    fp = client.post("/api/auth/forgot-password", json={"email": "bob@example.com"})
    assert fp.status_code == 200
    dev_tok = fp.json().get("dev_reset_token")
    assert dev_tok
    rp = client.post("/api/auth/reset-password", json={"token": dev_tok, "new_password": "NewBobPassword123!"})
    assert rp.status_code == 200
    assert client.post("/api/auth/login", json={"email": "bob@example.com", "password": "NewBobPassword123!"}).status_code == 200

    # Alice creates a project; Bob cannot read/delete it
    proj_a = client.post("/api/projects", headers=headers_a, json={"name": "Alice Secret App", "language": "python"}).json()
    assert client.get(f"/api/projects/{proj_a['id']}", headers=headers_b).status_code == 404
    assert client.delete(f"/api/projects/{proj_a['id']}", headers=headers_b).status_code == 404


def test_project_files_sandbox_and_debugger(client: TestClient):
    headers, _ = _register_and_auth(client, "dev@example.com", "DevUser")
    proj = client.post("/api/projects", headers=headers, json={"name": "Calc API", "language": "python"}).json()
    pid = proj["id"]

    # Path traversal blocked
    trav = client.post("/api/workspace/read", headers=headers, json={"path": "../../backend/.env", "project_id": pid})
    assert trav.status_code == 403

    # Root deletion blocked
    root_del = client.post("/api/workspace/delete", headers=headers, json={"path": ".", "project_id": pid})
    assert root_del.status_code == 400

    # Nested folder & file CRUD + static syntax check
    assert client.post("/api/workspace/create-folder", headers=headers, json={"path": "src", "project_id": pid}).status_code == 200
    w_res = client.post(
        "/api/workspace/write",
        headers=headers,
        json={"path": "src/calc.py", "content": "def add(a, b):\n    return a + b\n", "project_id": pid},
    )
    assert w_res.status_code == 200
    assert w_res.json()["static_check"]["valid"] is True

    # Search works
    s_res = client.post("/api/workspace/search", headers=headers, json={"query": "add", "project_id": pid})
    assert s_res.status_code == 200
    assert any(r["path"] == "src/calc.py" for r in s_res.json()["results"])

    # Rename & Duplicate
    assert client.post("/api/workspace/duplicate", headers=headers, json={"path": "src/calc.py", "project_id": pid}).status_code == 200
    assert client.post("/api/workspace/rename", headers=headers, json={"old_path": "src/calc_copy.py", "new_path": "src/calc_v2.py", "project_id": pid}).status_code == 200

    # Sandbox execution is either isolated or cleanly disabled with explanation (never unsafe host shell!)
    run_res = client.post("/api/workspace/run-command", headers=headers, json={"file_path": "src/calc.py", "language": "python", "project_id": pid})
    assert run_res.status_code == 200
    assert run_res.json()["status"] in ("DISABLED", "SUCCESS")

    # Apply fix & Undo fix with backup
    fix_res = client.post(
        "/api/workspace/apply-fix",
        headers=headers,
        json={
            "target_file": "src/calc.py",
            "original_code": "return a + b",
            "fixed_code": "return int(a) + int(b)",
            "project_id": pid,
        },
    )
    assert fix_res.status_code == 200
    assert fix_res.json()["backup_saved"] is True

    undo_res = client.post("/api/workspace/undo-fix", headers=headers, json={"target_file": "src/calc.py", "project_id": pid})
    assert undo_res.status_code == 200
    read_back = client.post("/api/workspace/read", headers=headers, json={"path": "src/calc.py", "project_id": pid}).json()
    assert "return a + b" in read_back["content"]


def test_chat_memory_documents_and_agents(client: TestClient):
    headers, _ = _register_and_auth(client, "chatdev@example.com", "ChatDev")

    # Persistent memory CRUD
    mem = client.post(
        "/api/context/memories",
        headers=headers,
        json={"title": "ORM Choice", "content": "Always use SQLAlchemy 2.0 parameterized queries.", "category": "decision"},
    )
    assert mem.status_code == 200
    mem_id = mem.json()["id"]
    assert len(client.get("/api/context/memories", headers=headers).json()) >= 1

    # Chat session create, rename, stream, retry, persist
    sess = client.post("/api/chat/sessions", headers=headers, json={"title": "New Conversation"}).json()
    sid = sess["id"]

    stream_res = client.post(
        f"/api/chat/sessions/{sid}/stream",
        headers=headers,
        json={"content": "Reply with exactly: ORION_CHAT_OK", "double_verify": False, "use_memory": True},
    )
    assert stream_res.status_code == 200
    assert "data: [DONE]" in stream_res.text

    msgs = client.get(f"/api/chat/sessions/{sid}/messages", headers=headers).json()
    assert len(msgs) == 2
    assert msgs[0]["role"] == "user"
    assert msgs[1]["role"] == "assistant"

    # Retry should not duplicate the user prompt
    retry_res = client.post(
        f"/api/chat/sessions/{sid}/stream?retry=true",
        headers=headers,
        json={"content": "Reply with exactly: ORION_CHAT_OK", "double_verify": False, "use_memory": True},
    )
    assert retry_res.status_code == 200
    msgs_after = client.get(f"/api/chat/sessions/{sid}/messages", headers=headers).json()
    assert len(msgs_after) == 2

    # Code stream
    code_stream = client.post(
        "/api/chat/code/stream",
        headers=headers,
        json={"language": "Python", "action": "Explain", "code": "def f(x): return x * 2"},
    )
    assert code_stream.status_code == 200
    assert "data: [DONE]" in code_stream.text

    # Workspace document generate + save CRUD
    gen_res = client.post("/api/workspace/generate", headers=headers, json={"template_type": "note", "inputs": {"topic": "Release Checklist"}})
    assert gen_res.status_code == 200
    assert "data: [DONE]" in gen_res.text

    saved = client.post("/api/workspace/documents", headers=headers, json={"title": "Sprint Note", "content": "# Sprint\n- Ship Orion", "type": "note"})
    assert saved.status_code == 200
    doc_id = saved.json()["id"]
    assert client.get(f"/api/workspace/documents/{doc_id}", headers=headers).status_code == 200

    # Multi-Agent Orchestration SSE + persisted steps
    orch_res = client.post(
        "/api/agents/orchestrate",
        headers=headers,
        json={"prompt": "Write documentation overview for main.py", "double_verify": False},
    )
    assert orch_res.status_code == 200
    assert "orchestrator_start" in orch_res.text
    assert "data: [DONE]" in orch_res.text

    tasks = client.get("/api/agents/tasks", headers=headers).json()
    assert len(tasks) >= 1
    task_detail = client.get(f"/api/agents/tasks/{tasks[0]['id']}", headers=headers).json()
    assert len(task_detail["steps"]) >= 1

    # Delete memory
    assert client.delete(f"/api/context/memories/{mem_id}", headers=headers).status_code == 200


def test_billing_security_gates(client: TestClient):
    headers, _ = _register_and_auth(client, "bill@example.com", "BillUser")
    st = client.get("/api/stripe/status", headers=headers)
    assert st.status_code == 200
    assert st.json()["mode"] == "unavailable"

    # Dev upgrade shortcut must be blocked when ALLOW_DEV_BILLING=false
    upg = client.post("/api/stripe/upgrade", headers=headers, json={})
    assert upg.status_code == 403

    # Unverified webhook must be rejected
    wh = client.post("/api/stripe/webhook", json={"type": "checkout.session.completed"})
    assert wh.status_code in (400, 503)
