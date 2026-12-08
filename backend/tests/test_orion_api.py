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


def test_ide_language_detection_execution_preview_and_terminal(client: TestClient):
    headers, _ = _register_and_auth(client, "idedev@example.com", "IDEDev")

    # 1. Universal language detection (extension + extensionless content fallback)
    assert client.post("/api/workspace/detect-language", headers=headers, json={"path": "index.html"}).json()["id"] == "html"
    assert client.post("/api/workspace/detect-language", headers=headers, json={"path": "program.c"}).json()["id"] == "c"
    assert client.post("/api/workspace/detect-language", headers=headers, json={"path": "Main.java"}).json()["id"] == "java"
    content_det = client.post(
        "/api/workspace/detect-language",
        headers=headers,
        json={"path": "extensionless_script", "content": "def hello():\n    return 'hi'\n"},
    ).json()
    assert content_det["id"] == "python"

    # 2. HTML project starter + signed preview URL asset serving
    web_proj = client.post("/api/projects", headers=headers, json={"name": "MyWebsite", "language": "html"}).json()
    wpid = web_proj["id"]
    run_cfg = client.get(f"/api/workspace/run-config?project_id={wpid}&active_file=index.html", headers=headers).json()
    assert run_cfg["recommended_action"] == "preview_html"
    assert run_cfg["html_entry"] == "index.html"

    tok_res = client.post("/api/workspace/preview-token", headers=headers, json={"project_id": wpid, "entry_file": "index.html"})
    assert tok_res.status_code == 200
    preview_path = tok_res.json()["preview_path"]
    html_resp = client.get(preview_path)
    assert html_resp.status_code == 200 and "<html" in html_resp.text.lower()
    token_only = tok_res.json()["preview_token"]
    css_resp = client.get(f"/api/workspace/preview/{token_only}/style.css")
    assert css_resp.status_code == 200 and "text/css" in css_resp.headers["content-type"]

    # 3. Real Python execution
    client.post(
        "/api/workspace/write",
        headers=headers,
        json={"project_id": wpid, "path": "hello.py", "content": "print('ORION_PY_REAL_42')\n"},
    )
    py_run = client.post("/api/workspace/run", headers=headers, json={"project_id": wpid, "file_path": "hello.py"}).json()
    assert py_run["status"] == "SUCCESS"
    assert "ORION_PY_REAL_42" in py_run["stdout"]
    assert len(py_run["compiler_logs"]) >= 1

    # 4. Real Node.js JavaScript execution
    client.post(
        "/api/workspace/write",
        headers=headers,
        json={"project_id": wpid, "path": "hello.js", "content": "console.log('ORION_JS_REAL_99');\n"},
    )
    js_run = client.post("/api/workspace/run", headers=headers, json={"project_id": wpid, "file_path": "hello.js"}).json()
    assert js_run["status"] == "SUCCESS"
    assert "ORION_JS_REAL_99" in js_run["stdout"]

    # 5. Real Java compilation + execution + real compiler diagnostics on syntax error
    client.post(
        "/api/workspace/write",
        headers=headers,
        json={
            "project_id": wpid,
            "path": "Main.java",
            "content": 'public class Main {\n  public static void main(String[] args) {\n    System.out.println("ORION_JAVA_OK");\n  }\n}\n',
        },
    )
    java_run = client.post("/api/workspace/run", headers=headers, json={"project_id": wpid, "file_path": "Main.java"}).json()
    if run_cfg["toolchain"].get("javac"):
        assert java_run["status"] == "SUCCESS"
        assert "ORION_JAVA_OK" in java_run["stdout"]

        client.post(
            "/api/workspace/write",
            headers=headers,
            json={
                "project_id": wpid,
                "path": "Broken.java",
                "content": "public class Broken {\n  public static void main(String[] args) {\n    int x = \n  }\n}\n",
            },
        )
        java_bad = client.post("/api/workspace/build", headers=headers, json={"project_id": wpid, "file_path": "Broken.java"}).json()
        assert java_bad["status"] == "COMPILATION_ERROR"
        assert len(java_bad["problems"]) >= 1

    # 6. Real Go execution (when installed) + Missing GCC honest behavior (never fabricated)
    if run_cfg["toolchain"].get("go"):
        client.post(
            "/api/workspace/write",
            headers=headers,
            json={"project_id": wpid, "path": "main.go", "content": 'package main\nimport "fmt"\nfunc main(){ fmt.Println("ORION_GO_OK") }\n'},
        )
        go_run = client.post("/api/workspace/run", headers=headers, json={"project_id": wpid, "file_path": "main.go"}).json()
        assert go_run["status"] == "SUCCESS"
        assert "ORION_GO_OK" in go_run["stdout"]

    if not run_cfg["toolchain"].get("gcc"):
        client.post("/api/workspace/write", headers=headers, json={"project_id": wpid, "path": "prog.c", "content": "#include <stdio.h>\nint main(){return 0;}\n"})
        c_run = client.post("/api/workspace/run", headers=headers, json={"project_id": wpid, "file_path": "prog.c"}).json()
        assert c_run["status"] == "MISSING_TOOLCHAIN"
        assert "not found" in c_run["stderr"].lower()

    # 7. Real SQL execution via isolated :memory: SQLite
    client.post(
        "/api/workspace/write",
        headers=headers,
        json={"project_id": wpid, "path": "query.sql", "content": "SELECT 21 * 2 AS answer;\n"},
    )
    sql_run = client.post("/api/workspace/run", headers=headers, json={"project_id": wpid, "file_path": "query.sql"}).json()
    assert sql_run["status"] == "SUCCESS"
    assert "42" in sql_run["stdout"]

    # 8. Genuine allowlisted terminal + shell injection rejection
    term_ok = client.post("/api/workspace/terminal", headers=headers, json={"project_id": wpid, "command": "ls", "cwd": "."}).json()
    assert term_ok["status"] == "SUCCESS" and "index.html" in term_ok["stdout"]

    term_bad = client.post("/api/workspace/terminal", headers=headers, json={"project_id": wpid, "command": "ls && whoami", "cwd": "."}).json()
    assert term_bad["status"] == "FAILED"


def _parse_ide_sse(raw_text: str):
    import json
    meta = {}
    chunks = []
    for line in raw_text.splitlines():
        if not line.startswith("data: "):
            continue
        payload = line[6:].strip()
        if payload == "[DONE]":
            break
        try:
            obj = json.loads(payload)
            if "ide_context" in obj:
                meta = obj["ide_context"]
            if "content" in obj:
                chunks.append(obj["content"])
        except Exception:
            pass
    return meta, "".join(chunks)


def test_integrated_ai_coding_assistant_tests_1_to_7(client: TestClient):
    headers, _ = _register_and_auth(client, "ideai@example.com", "IDEAITester")
    proj = client.post("/api/projects", headers=headers, json={"name": "MyWebsite", "language": "html"}).json()
    pid = proj["id"]

    # Create a distinct Python file for Tests 1, 2, 5, 6
    py_lines = [f"# spacer line {i}" for i in range(1, 20)]
    py_lines.append("magic_orion_result = compute_fibonacci(n_items)")
    py_lines.extend([
        "def compute_fibonacci(limit):",
        "    a, b = 0, 1",
        "    for _ in range(limit):",
        "        a, b = b, a + b",
        "    return a",
    ])
    py_code = "\n".join(py_lines) + "\n"
    client.post("/api/workspace/write", headers=headers, json={"project_id": pid, "path": "calc.py", "content": py_code})

    # TEST 1: Open Python file -> "Explain this program." (using latest unsaved buffer)
    t1 = client.post(
        "/api/chat/ide/stream",
        headers=headers,
        json={
            "project_id": pid,
            "message": "Explain this program.",
            "active_file": "calc.py",
            "language": "Python",
            "editor_content": py_code,
        },
    )
    assert t1.status_code == 200 and "data: [DONE]" in t1.text
    meta1, text1 = _parse_ide_sse(t1.text)
    assert meta1["active_file"] == "calc.py"
    assert "fibonacci" in text1.lower() or "compute_fibonacci" in text1.lower()

    # TEST 2: Select one line -> "Explain this line."
    t2 = client.post(
        "/api/chat/ide/stream",
        headers=headers,
        json={
            "project_id": pid,
            "message": "Explain this line.",
            "active_file": "Main.java",
            "language": "Java",
            "editor_content": "public class Main {\n  public static void main(String[] args) {\n    int result = a + b;\n  }\n}\n",
            "selected_code": "int result = a + b;",
            "selection_range": {"startLineNumber": 3, "endLineNumber": 3},
            "cursor_line": 3,
        },
    )
    assert t2.status_code == 200
    meta2, text2 = _parse_ide_sse(t2.text)
    assert meta2["scope"] == "selection" and meta2["used_selection"] is True
    assert "result" in text2.lower() and ("a" in text2.lower() and "b" in text2.lower())

    # TEST 3: Ask "Write a C program to find the largest of three numbers."
    t3 = client.post(
        "/api/chat/ide/stream",
        headers=headers,
        json={
            "project_id": pid,
            "message": "Write a C program to find the largest of three numbers.",
            "active_file": "calc.py",
            "language": "Python",
            "editor_content": py_code,
        },
    )
    assert t3.status_code == 200
    _, text3 = _parse_ide_sse(t3.text)
    assert "```c" in text3.lower() and "#include" in text3

    # TEST 4: Ask "Create a CSS file for my existing HTML."
    custom_html = '<!DOCTYPE html><html><body><div class="hero-card"><h1 id="orion-title">Orion Web</h1></div></body></html>\n'
    client.post("/api/workspace/write", headers=headers, json={"project_id": pid, "path": "index.html", "content": custom_html})
    t4 = client.post(
        "/api/chat/ide/stream",
        headers=headers,
        json={
            "project_id": pid,
            "message": "Create a CSS file for my existing HTML.",
            "active_file": "index.html",
            "language": "HTML",
            "editor_content": custom_html,
            "open_tabs": ["index.html"],
        },
    )
    assert t4.status_code == 200
    meta4, text4 = _parse_ide_sse(t4.text)
    assert "index.html" in meta4["files_included"]
    assert "```css" in text4.lower() or "hero-card" in text4 or "orion-title" in text4

    # TEST 5: Introduce Python syntax error, run real engine, ask "Fix this error."
    broken_py = "def broken_fn(x):\n    if x > 0\n        return x\n"
    client.post("/api/workspace/write", headers=headers, json={"project_id": pid, "path": "broken.py", "content": broken_py})
    run_err = client.post("/api/workspace/run", headers=headers, json={"project_id": pid, "file_path": "broken.py"}).json()
    assert run_err["status"] == "FAILED" and len(run_err["problems"]) >= 1

    t5 = client.post(
        "/api/chat/ide/stream",
        headers=headers,
        json={
            "project_id": pid,
            "message": "Fix this error.",
            "active_file": "broken.py",
            "language": "Python",
            "editor_content": broken_py,
            "execution_status": run_err["status"],
            "runtime_errors": run_err["stderr"],
            "problems": run_err["problems"],
        },
    )
    assert t5.status_code == 200
    meta5, text5 = _parse_ide_sse(t5.text)
    assert meta5["scope"] == "debug" and meta5["included_errors"] is True
    assert ":" in text5 or "syntax" in text5.lower()

    # TEST 6: Unsaved line 20 explanation ("Explain line 20.")
    t6 = client.post(
        "/api/chat/ide/stream",
        headers=headers,
        json={
            "project_id": pid,
            "message": "Explain line 20.",
            "active_file": "calc.py",
            "language": "Python",
            "editor_content": py_code,
        },
    )
    assert t6.status_code == 200
    meta6, text6 = _parse_ide_sse(t6.text)
    assert meta6["scope"] == "line_reference"
    assert "magic_orion_result" in text6 or "compute_fibonacci" in text6

    # TEST 7: "Optimize this project." inspects multiple workspace files
    t7 = client.post(
        "/api/chat/ide/stream",
        headers=headers,
        json={
            "project_id": pid,
            "message": "Optimize this project.",
            "active_file": "index.html",
            "language": "HTML",
            "editor_content": custom_html,
            "open_tabs": ["index.html", "calc.py"],
        },
    )
    assert t7.status_code == 200
    meta7, text7 = _parse_ide_sse(t7.text)
    assert meta7["scope"] == "project"
    assert len(meta7["files_included"]) >= 2
    assert len(text7.strip()) > 20


def _wait_for_output(client: TestClient, headers: dict, session_id: str, needle: str, timeout_s: float = 10.0):
    import time
    deadline = time.time() + timeout_s
    last = {}
    while time.time() < deadline:
        last = client.get(f"/api/workspace/exec/{session_id}?since=0", headers=headers).json()
        if needle in last.get("stdout", "") or last.get("status") != "RUNNING":
            return last
        time.sleep(0.08)
    return last


def _wait_for_exit(client: TestClient, headers: dict, session_id: str, timeout_s: float = 12.0):
    import time
    deadline = time.time() + timeout_s
    last = {}
    while time.time() < deadline:
        last = client.get(f"/api/workspace/exec/{session_id}?since=0", headers=headers).json()
        if last.get("status") != "RUNNING":
            return last
        time.sleep(0.08)
    return last


def test_interactive_stdin_streaming_and_stop(client: TestClient):
    headers, _ = _register_and_auth(client, "stdin@example.com", "StdinTester")
    proj = client.post("/api/projects", headers=headers, json={"name": "Interactive Lab", "language": "python"}).json()
    pid = proj["id"]

    # 1. Python sequential input() -> immediate prompt flush BEFORE newline -> stdin delivery -> next prompt -> exit
    py_interactive = (
        'name = input("Enter your name: ")\n'
        'age = input("Enter age: ")\n'
        'print("Hello", name, "age", age)\n'
    )
    client.post("/api/workspace/write", headers=headers, json={"project_id": pid, "path": "greet.py", "content": py_interactive})
    s1 = client.post("/api/workspace/exec/start", headers=headers, json={"project_id": pid, "file_path": "greet.py"}).json()
    assert s1["status"] == "RUNNING"
    sid1 = s1["session_id"]

    p1 = _wait_for_output(client, headers, sid1, "Enter your name:")
    assert p1["status"] == "RUNNING" and "Enter your name:" in p1["stdout"]

    assert client.post(f"/api/workspace/exec/{sid1}/input", headers=headers, json={"data": "Srikar"}).status_code == 200
    p2 = _wait_for_output(client, headers, sid1, "Enter age:")
    assert p2["status"] == "RUNNING" and "Enter age:" in p2["stdout"]

    assert client.post(f"/api/workspace/exec/{sid1}/input", headers=headers, json={"data": "21"}).status_code == 200
    done1 = _wait_for_exit(client, headers, sid1)
    assert done1["status"] == "SUCCESS" and done1["exit_code"] == 0
    assert "Hello Srikar age 21" in done1["stdout"]

    # Verify SSE stream replays cleanly after completion
    sse_res = client.get(f"/api/workspace/exec/{sid1}/stream?since=0", headers=headers)
    assert sse_res.status_code == 200 and "data: [DONE]" in sse_res.text
    import json as _json
    sse_stdout = "".join(
        _json.loads(ln[6:]).get("text", "")
        for ln in sse_res.text.splitlines()
        if ln.startswith("data: {") and _json.loads(ln[6:]).get("stream") == "stdout"
    )
    assert "Hello Srikar age 21" in sse_stdout

    # 2. Java Scanner interactive input
    run_cfg = client.get(f"/api/workspace/run-config?project_id={pid}", headers=headers).json()
    if run_cfg["toolchain"].get("javac"):
        java_code = (
            'import java.util.Scanner;\n'
            'public class InteractiveJava {\n'
            '  public static void main(String[] args) {\n'
            '    Scanner sc = new Scanner(System.in);\n'
            '    System.out.println("JAVA_PROMPT");\n'
            '    String v = sc.nextLine();\n'
            '    System.out.println("JAVA_GOT:" + v);\n'
            '  }\n'
            '}\n'
        )
        client.post("/api/workspace/write", headers=headers, json={"project_id": pid, "path": "InteractiveJava.java", "content": java_code})
        s_j = client.post("/api/workspace/exec/start", headers=headers, json={"project_id": pid, "file_path": "InteractiveJava.java"}).json()
        assert s_j["status"] == "RUNNING"
        sj_id = s_j["session_id"]
        _wait_for_output(client, headers, sj_id, "JAVA_PROMPT")
        client.post(f"/api/workspace/exec/{sj_id}/input", headers=headers, json={"data": "OrionScanner"})
        done_j = _wait_for_exit(client, headers, sj_id)
        assert done_j["status"] == "SUCCESS" and "JAVA_GOT:OrionScanner" in done_j["stdout"]

    # 3. Node.js readline / process.stdin interactive input + EOF close
    js_code = (
        "const readline = require('readline');\n"
        "const rl = readline.createInterface({ input: process.stdin, output: process.stdout });\n"
        "rl.question('JS_PROMPT ', (ans) => { console.log('JS_GOT:' + ans); rl.close(); });\n"
    )
    client.post("/api/workspace/write", headers=headers, json={"project_id": pid, "path": "interactive.js", "content": js_code})
    s_n = client.post("/api/workspace/exec/start", headers=headers, json={"project_id": pid, "file_path": "interactive.js"}).json()
    assert s_n["status"] == "RUNNING"
    sn_id = s_n["session_id"]
    _wait_for_output(client, headers, sn_id, "JS_PROMPT")
    client.post(f"/api/workspace/exec/{sn_id}/input", headers=headers, json={"data": "NodeInput99"})
    got_n = _wait_for_output(client, headers, sn_id, "JS_GOT:NodeInput99")
    assert "JS_GOT:NodeInput99" in got_n["stdout"]
    client.post(f"/api/workspace/exec/{sn_id}/input", headers=headers, json={"data": "", "append_newline": False, "eof": True})
    done_n = _wait_for_exit(client, headers, sn_id)
    assert done_n["status"] == "SUCCESS"

    # 4. Go fmt.Scanln interactive input (when go toolchain is present)
    if run_cfg["toolchain"].get("go"):
        go_code = (
            'package main\nimport "fmt"\nfunc main() {\n'
            '    var s string\n'
            '    fmt.Println("GO_PROMPT")\n'
            '    fmt.Scanln(&s)\n'
            '    fmt.Println("GO_GOT:" + s)\n'
            '}\n'
        )
        client.post("/api/workspace/write", headers=headers, json={"project_id": pid, "path": "interactive_go.go", "content": go_code})
        s_g = client.post("/api/workspace/exec/start", headers=headers, json={"project_id": pid, "file_path": "interactive_go.go"}).json()
        assert s_g["status"] == "RUNNING"
        sg_id = s_g["session_id"]
        _wait_for_output(client, headers, sg_id, "GO_PROMPT")
        client.post(f"/api/workspace/exec/{sg_id}/input", headers=headers, json={"data": "Gopher88"})
        done_g = _wait_for_exit(client, headers, sg_id)
        assert done_g["status"] == "SUCCESS" and "GO_GOT:Gopher88" in done_g["stdout"]

    # 5. Interactive Stop terminates a waiting process cleanly
    client.post("/api/workspace/write", headers=headers, json={"project_id": pid, "path": "wait_forever.py", "content": "x = input('HOLD:')\n"})
    s_stop = client.post("/api/workspace/exec/start", headers=headers, json={"project_id": pid, "file_path": "wait_forever.py"}).json()
    ss_id = s_stop["session_id"]
    _wait_for_output(client, headers, ss_id, "HOLD:")
    stop_res = client.post(f"/api/workspace/exec/{ss_id}/stop", headers=headers).json()
    assert stop_res["status"] == "STOPPED"
    done_s = _wait_for_exit(client, headers, ss_id)
    assert done_s["status"] == "STOPPED"


def test_api_key_masking_and_error_classification(client: TestClient):
    from app.core.config import settings
    from app.services.ai_service import _classify_provider_error

    headers, _ = _register_and_auth(client, "keyaudit@example.com", "KeyAuditUser")
    prov = client.get("/api/user/providers", headers=headers)
    assert prov.status_code == 200
    body = prov.json()
    assert "providers" in body
    gem = body["providers"]["gemini"]
    oa = body["providers"]["openai"]
    if settings.GEMINI_API_KEY:
        assert settings.GEMINI_API_KEY not in json.dumps(body)
        assert "..." in gem["key_hint"]
    if settings.OPENAI_API_KEY:
        assert settings.OPENAI_API_KEY not in json.dumps(body)
        assert "..." in oa["key_hint"]

    bad_prov = client.post("/api/user/providers/test", headers=headers, json={"provider": "unknown_ai"})
    assert bad_prov.status_code == 400

    assert _classify_provider_error("gemini", "m", Exception("401 UNAUTHENTICATED: API_KEY_INVALID"))["category"] == "auth_error"
    assert _classify_provider_error("openai", "m", Exception("Error code: 429 - You have no credits remaining."))["category"] == "quota_exhausted"
    assert _classify_provider_error("gemini", "m", Exception("429 Too Many Requests: rate limit exceeded"))["retry_same"] is True
    assert _classify_provider_error("gemini", "m", Exception("404 NOT_FOUND: model no longer available"))["category"] == "model_not_found"
    assert _classify_provider_error("gemini", "m", TimeoutError("ReadTimeout"))["category"] == "timeout"
    assert _classify_provider_error("gemini", "m", Exception("503 Service Unavailable"))["category"] == "upstream_unavailable"
    assert _classify_provider_error("openai", "m", Exception("ConnectError: getaddrinfo failed"))["category"] == "network_error"


def test_postgres_and_sqlite_indexes_and_query_plans(client: TestClient):
    from sqlalchemy import inspect, text
    from app.core.database import engine

    insp = inspect(engine)
    session_indexes = {idx["name"] for idx in insp.get_indexes("chat_sessions")}
    memory_indexes = {idx["name"] for idx in insp.get_indexes("memories")}
    task_indexes = {idx["name"] for idx in insp.get_indexes("agent_tasks")}
    step_indexes = {idx["name"] for idx in insp.get_indexes("agent_execution_steps")}

    assert "ix_chat_sessions_user_updated" in session_indexes
    assert "ix_memories_user_proj_updated" in memory_indexes
    assert "ix_memories_pinned_lookup" in memory_indexes
    assert "ix_agent_tasks_user_created" in task_indexes
    assert "ix_agent_steps_task_id_id" in step_indexes

    with engine.connect() as conn:
        plan_rows = conn.execute(
            text("EXPLAIN QUERY PLAN SELECT id, title FROM chat_sessions WHERE user_id = 1 ORDER BY updated_at DESC LIMIT 20")
        ).fetchall()
        plan_text = " ".join(str(r) for r in plan_rows)
        assert "ix_chat_sessions_user_updated" in plan_text

        pin_rows = conn.execute(
            text(
                "EXPLAIN QUERY PLAN SELECT id FROM memories "
                "WHERE user_id = 1 AND project_id = 1 AND category = 'pinned_file' AND title = 'main.py'"
            )
        ).fetchall()
        pin_text = " ".join(str(r) for r in pin_rows)
        assert "ix_memories_pinned_lookup" in pin_text


def test_supabase_ssl_and_netlify_cors_config(monkeypatch):
    import importlib
    import app.core.config as cfg_mod

    monkeypatch.setenv("DATABASE_URL", "postgres://postgres.abc:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres")
    monkeypatch.setenv("FRONTEND_URL", "https://orion.netlify.app/")
    monkeypatch.setenv("ALLOWED_ORIGINS", "http://localhost:3000")
    reloaded = importlib.reload(cfg_mod)
    try:
        assert reloaded.settings.DATABASE_URL.startswith("postgresql://")
        assert "sslmode=require" in reloaded.settings.DATABASE_URL
        assert "https://orion.netlify.app" in reloaded.settings.ALLOWED_ORIGINS
        assert "http://localhost:3000" in reloaded.settings.ALLOWED_ORIGINS

        sqla_url = reloaded.settings.get_sqlalchemy_database_url()
        assert sqla_url.startswith("postgresql+psycopg://")
        assert "sslmode=require" in sqla_url
    finally:
        monkeypatch.delenv("DATABASE_URL", raising=False)
        monkeypatch.delenv("FRONTEND_URL", raising=False)
        monkeypatch.delenv("ALLOWED_ORIGINS", raising=False)
        importlib.reload(cfg_mod)


def test_database_url_validation_and_diagnostics(monkeypatch):
    import importlib
    import pytest as _pytest
    import app.core.config as cfg_mod
    from app.core.database import check_db_diagnostics, _sanitize_db_error

    # Placeholder rejection
    with _pytest.raises(RuntimeError, match="unreplaced placeholder"):
        cfg_mod.Settings.get_sqlalchemy_database_url(
            "postgresql://postgres.ref:[YOUR-DATABASE-PASSWORD]@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres"
        )

    # Secret redaction in diagnostic helper
    redacted = _sanitize_db_error(Exception("postgresql://postgres.ref:SuperSecretPw123@host:5432/postgres failed"))
    assert "SuperSecretPw123" not in redacted
    assert "***@" in redacted

    # Production requires DATABASE_URL (no silent SQLite fallback)
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("DATABASE_URL", "")
    try:
        with _pytest.raises(RuntimeError, match="DATABASE_URL environment variable is missing"):
            importlib.reload(cfg_mod)
    finally:
        monkeypatch.setenv("ENVIRONMENT", "development")
        monkeypatch.delenv("DATABASE_URL", raising=False)
        importlib.reload(cfg_mod)

    diag = check_db_diagnostics()
    assert diag["connected"] is True
    assert diag["dialect"] == "sqlite"


def test_ip_rate_limit_middleware(client: TestClient, monkeypatch):
    from app.core.config import settings
    import main as main_mod

    monkeypatch.setattr(settings, "AUTH_RATE_LIMIT_PER_MIN", 3)
    with main_mod._RATE_LOCK:
        main_mod._RATE_BUCKETS.clear()

    try:
        for _ in range(3):
            res = client.get("/api/auth/google/status")
            assert res.status_code == 200
        blocked = client.get("/api/auth/google/status")
        assert blocked.status_code == 429
        assert blocked.json()["code"] == "rate_limit_exceeded"
        assert "Retry-After" in blocked.headers
    finally:
        with main_mod._RATE_LOCK:
            main_mod._RATE_BUCKETS.clear()


def test_judge0_real_execution_suite_tests_1_to_9(client: TestClient):
    import time

    # Unauthenticated access rejected cleanly
    assert client.post("/api/code/execute", json={"source_code": "print(1)", "language": "python"}).status_code == 401

    headers, _ = _register_and_auth(client, "judge0_tester@example.com", "Judge0Tester")

    # Language catalog check
    langs_res = client.get("/api/code/languages", headers=headers)
    assert langs_res.status_code == 200
    langs = langs_res.json()
    assert langs["configured"] is True
    for req_lang in ("python", "c", "cpp", "java", "javascript"):
        assert req_lang in langs["languages"]

    # Validation limits: empty & oversized rejected cleanly
    assert client.post("/api/code/execute", headers=headers, json={"source_code": "   ", "language": "python"}).status_code == 400
    assert client.post("/api/code/execute", headers=headers, json={"source_code": "x = 1\n" * 15000, "language": "python"}).status_code == 400

    # TEST 1 - PYTHON
    t1 = client.post(
        "/api/code/execute",
        headers=headers,
        json={"source_code": 'print("Hello Orion")\n', "language": "python"},
    )
    assert t1.status_code == 200
    d1 = t1.json()
    assert d1["status"] == "SUCCESS" and "Hello Orion" in d1["stdout"]
    assert d1["execution_mode"] == "judge0_sandbox"

    # TEST 2 - PYTHON INPUT (stdin)
    t2 = client.post(
        "/api/code/execute",
        headers=headers,
        json={
            "source_code": 'name = input("Enter your name: ")\nprint("Welcome", name)\n',
            "language": "python",
            "stdin": "Srikar\n",
        },
    )
    assert t2.status_code == 200
    d2 = t2.json()
    assert d2["status"] == "SUCCESS" and "Welcome Srikar" in d2["stdout"]

    # TEST 3 - C
    t3 = client.post(
        "/api/code/execute",
        headers=headers,
        json={
            "source_code": '#include <stdio.h>\nint main() {\n    printf("Hello Orion C");\n    return 0;\n}\n',
            "language": "c",
            "file_path": "main.c",
        },
    )
    assert t3.status_code == 200
    d3 = t3.json()
    assert d3["status"] == "SUCCESS" and "Hello Orion C" in d3["stdout"]
    assert d3["memory_kb"] is not None

    # TEST 4 - C++
    t4 = client.post(
        "/api/code/execute",
        headers=headers,
        json={
            "source_code": '#include <iostream>\nusing namespace std;\nint main() {\n    cout << "Hello Orion C++";\n    return 0;\n}\n',
            "language": "cpp",
            "file_path": "main.cpp",
        },
    )
    assert t4.status_code == 200
    d4 = t4.json()
    assert d4["status"] == "SUCCESS" and "Hello Orion C++" in d4["stdout"]

    # TEST 5 - JAVA
    t5 = client.post(
        "/api/code/execute",
        headers=headers,
        json={
            "source_code": 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello Orion Java");\n    }\n}\n',
            "language": "java",
            "file_path": "Main.java",
        },
    )
    assert t5.status_code == 200
    d5 = t5.json()
    assert d5["status"] == "SUCCESS" and "Hello Orion Java" in d5["stdout"]

    # JAVASCRIPT (Node.js) + Async submit/status polling verification
    sub = client.post(
        "/api/code/submit",
        headers=headers,
        json={"source_code": 'console.log("Hello Orion JS");\n', "language": "javascript"},
    )
    assert sub.status_code == 200
    sub_id = sub.json()["submission_id"]
    poll_data = None
    for _ in range(25):
        st = client.get(f"/api/code/status/{sub_id}?language=javascript", headers=headers)
        assert st.status_code == 200
        poll_data = st.json()
        if poll_data["status"] not in ("QUEUED", "RUNNING"):
            break
        time.sleep(0.4)
    assert poll_data and poll_data["status"] == "SUCCESS" and "Hello Orion JS" in poll_data["stdout"]

    # TEST 6 - INVALID SYNTAX (Compilation Error on C + build_only check)
    t6 = client.post(
        "/api/code/execute",
        headers=headers,
        json={
            "source_code": '#include <stdio.h>\nint main() {\n    printf("broken"\n    return 0;\n}\n',
            "language": "c",
            "file_path": "broken.c",
            "build_only": True,
        },
    )
    assert t6.status_code == 200
    d6 = t6.json()
    assert d6["status"] == "COMPILATION_ERROR" and d6["stderr"]
    assert len(d6["problems"]) >= 1

    # TEST 7 - RUNTIME EXCEPTION
    t7 = client.post(
        "/api/code/execute",
        headers=headers,
        json={"source_code": "print(1 / 0)\n", "language": "python", "file_path": "err.py"},
    )
    assert t7.status_code == 200
    d7 = t7.json()
    assert d7["status"] == "RUNTIME_ERROR" and "ZeroDivisionError" in d7["stderr"]

    # TEST 8 - INFINITE LOOP & TIMEOUT PROTECTION
    t8 = client.post(
        "/api/code/execute",
        headers=headers,
        json={
            "source_code": "while True:\n    pass\n",
            "language": "python",
            "cpu_time_limit": 1.0,
            "wall_time_limit": 2.0,
        },
    )
    assert t8.status_code == 200
    d8 = t8.json()
    assert d8["status"] == "TIMEOUT"

    # TEST 9 - HTML/CSS/JS PREVIEW stays independent of Judge0 compiler
    t9 = client.post(
        "/api/code/execute",
        headers=headers,
        json={"source_code": "<h1>Hello Preview</h1>", "language": "html", "file_path": "index.html"},
    )
    assert t9.status_code == 200
    assert t9.json()["status"] == "PREVIEW_READY"
    assert t9.json()["execution_mode"] == "html_preview"
