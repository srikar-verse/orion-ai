import datetime
from typing import Optional, List
from pydantic import BaseModel, EmailStr, Field


# Auth Schemas
class UserRegister(BaseModel):
    email: EmailStr
    username: str = Field(..., min_length=2, max_length=64)
    password: str = Field(..., min_length=6, max_length=72)


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class GoogleLoginRequest(BaseModel):
    credential: str


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str = Field(..., min_length=8)
    new_password: str = Field(..., min_length=6, max_length=72)


class Token(BaseModel):
    access_token: str
    token_type: str
    user: "UserResponse"


class UserResponse(BaseModel):
    id: int
    email: str
    username: str
    avatar_url: Optional[str] = None
    tier: str
    created_at: datetime.datetime

    class Config:
        from_attributes = True


Token.model_rebuild()


class PasswordUpdate(BaseModel):
    old_password: str
    new_password: str = Field(..., min_length=6, max_length=72)


class ProfileUpdate(BaseModel):
    username: str = Field(..., min_length=2, max_length=64)
    avatar_url: Optional[str] = None


# Project Schemas
class ProjectCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    description: Optional[str] = ""
    language: Optional[str] = "python"
    framework: Optional[str] = None
    initialize_starter: bool = True


class ProjectUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=100)
    description: Optional[str] = None
    language: Optional[str] = None
    framework: Optional[str] = None


class ProjectResponse(BaseModel):
    id: int
    user_id: int
    name: str
    slug: Optional[str] = None
    path: str
    description: Optional[str] = None
    language: Optional[str] = "python"
    framework: Optional[str] = None
    is_active: int = 1
    created_at: datetime.datetime
    updated_at: datetime.datetime

    class Config:
        from_attributes = True


# Chat Schemas
class ChatSessionCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    project_id: Optional[int] = None


class ChatSessionResponse(BaseModel):
    id: int
    project_id: Optional[int] = None
    title: str
    created_at: datetime.datetime
    updated_at: datetime.datetime

    class Config:
        from_attributes = True


class ChatMessageCreate(BaseModel):
    content: str = Field(..., min_length=1)
    double_verify: bool = False
    project_id: Optional[int] = None
    use_memory: bool = True


class ChatMessageResponse(BaseModel):
    id: int
    role: str
    content: str
    verification_notes: Optional[str] = None
    provider: Optional[str] = None
    created_at: datetime.datetime

    class Config:
        from_attributes = True


# Document Schemas
class DocumentResponse(BaseModel):
    id: int
    filename: str
    file_size: int
    mime_type: str
    extracted_text: Optional[str] = None
    created_at: datetime.datetime

    class Config:
        from_attributes = True


# Saved Document Schemas
class SavedDocumentCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    content: str
    type: str


class SavedDocumentResponse(BaseModel):
    id: int
    title: str
    content: str
    type: str
    created_at: datetime.datetime

    class Config:
        from_attributes = True


# Usage Analytics
class UsageRecordResponse(BaseModel):
    chat_count: int
    upload_count: int
    chat_limit: int
    upload_limit: int
    tier: str


# Memory Schemas
class MemoryItemCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=150)
    content: str = Field(..., min_length=1, max_length=8000)
    category: str = "context"  # preference, decision, requirement, context, pinned_file
    project_id: Optional[int] = None
    source: str = "manual"


class MemoryItemUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=150)
    content: Optional[str] = Field(None, min_length=1, max_length=8000)
    category: Optional[str] = None
    project_id: Optional[int] = None


class MemoryItemResponse(BaseModel):
    id: int
    user_id: int
    project_id: Optional[int] = None
    category: str
    title: str
    content: str
    source: str
    created_at: datetime.datetime
    updated_at: datetime.datetime

    class Config:
        from_attributes = True


# Agent & Workspace Schemas
class AgentOrchestrateRequest(BaseModel):
    prompt: str = Field(..., min_length=1)
    project_id: Optional[int] = None
    project_path: Optional[str] = "."
    double_verify: bool = False


class AgentStepResponse(BaseModel):
    id: int
    agent_name: str
    status: str
    task_description: str
    output_text: Optional[str] = None
    diff_content: Optional[str] = None
    command_run: Optional[str] = None
    result_data: Optional[str] = None
    duration_ms: Optional[int] = None
    retry_count: Optional[int] = 0
    logs_json: Optional[str] = None
    created_at: datetime.datetime

    class Config:
        from_attributes = True


class AgentTaskResponse(BaseModel):
    id: int
    project_id: Optional[int] = None
    title: str
    prompt: str
    status: str
    complexity: Optional[str] = "moderate"
    plan_json: Optional[str] = None
    orchestrator_summary: Optional[str] = None
    double_verify_enabled: Optional[int] = 0
    verification_status: Optional[str] = None
    verification_notes: Optional[str] = None
    created_at: datetime.datetime
    updated_at: datetime.datetime
    steps: List[AgentStepResponse] = []

    class Config:
        from_attributes = True


class AgentSettingsSchema(BaseModel):
    allow_file_modification: bool = True
    allow_command_execution: bool = True
    allow_package_installation: bool = True
    require_confirmation_changes: bool = True
    require_confirmation_commands: bool = True
    preferred_provider: str = "auto"
    double_verify_default: bool = False


class ReadFileRequest(BaseModel):
    path: str
    project_id: Optional[int] = None


class WriteFileRequest(BaseModel):
    path: str
    content: str
    project_id: Optional[int] = None


class DeleteFileRequest(BaseModel):
    path: str
    project_id: Optional[int] = None


class RunCommandRequest(BaseModel):
    command: Optional[str] = None
    file_path: Optional[str] = None
    language: Optional[str] = None
    project_id: Optional[int] = None
    timeout_seconds: Optional[int] = 15


class RunTestsRequest(BaseModel):
    project_id: Optional[int] = None
    test_framework: Optional[str] = None


class CreateFolderRequest(BaseModel):
    path: str
    project_id: Optional[int] = None


class RenamePathRequest(BaseModel):
    old_path: str
    new_path: str
    project_id: Optional[int] = None


class DuplicatePathRequest(BaseModel):
    path: str
    project_id: Optional[int] = None


class SearchFilesRequest(BaseModel):
    query: str
    project_id: Optional[int] = None


class ApplyFixRequest(BaseModel):
    target_file: str
    fixed_code: str
    original_code: str
    run_command: Optional[str] = None
    project_id: Optional[int] = None


class UndoFixRequest(BaseModel):
    target_file: str
    project_id: Optional[int] = None


class InstallDependencyRequest(BaseModel):
    ecosystem: str
    package_name: str
    project_id: Optional[int] = None


class DetectLanguageRequest(BaseModel):
    path: Optional[str] = None
    content: Optional[str] = None
    language_id: Optional[str] = None


class ExecuteRequest(BaseModel):
    project_id: Optional[int] = None
    file_path: Optional[str] = None
    language: Optional[str] = None
    npm_script: Optional[str] = None
    build_only: bool = False
    stdin: Optional[str] = ""
    timeout_seconds: Optional[int] = 15


class CodeExecuteRequest(BaseModel):
    source_code: Optional[str] = None
    language: Optional[str] = None
    language_id: Optional[int] = None
    stdin: str = ""
    project_id: Optional[int] = None
    file_path: Optional[str] = None
    build_only: bool = False
    cpu_time_limit: Optional[float] = None
    wall_time_limit: Optional[float] = None
    memory_limit: Optional[int] = None


class StopExecutionRequest(BaseModel):
    run_id: Optional[str] = None


class TerminalCommandRequest(BaseModel):
    project_id: Optional[int] = None
    command: str
    cwd: str = "."
    timeout_seconds: int = 20


class PreviewTokenRequest(BaseModel):
    project_id: Optional[int] = None
    entry_file: Optional[str] = None


class ImportFileItem(BaseModel):
    path: str
    content: str


class ImportFilesRequest(BaseModel):
    project_id: Optional[int] = None
    files: List[ImportFileItem]


class IDEChatRequest(BaseModel):
    project_id: Optional[int] = None
    message: str = Field(..., min_length=1)
    history: List[dict] = []
    active_file: Optional[str] = None
    language: Optional[str] = None
    editor_content: Optional[str] = None
    selected_code: Optional[str] = None
    selection_range: Optional[dict] = None
    cursor_line: Optional[int] = 1
    cursor_column: Optional[int] = 1
    open_tabs: List[str] = []
    execution_status: Optional[str] = None
    compiler_output: Optional[str] = None
    runtime_errors: Optional[str] = None
    problems: List[dict] = []
    double_verify: bool = False
    mode: Optional[str] = None


class ExecInputRequest(BaseModel):
    data: str = ""
    append_newline: bool = True
    eof: bool = False
