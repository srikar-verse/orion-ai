import datetime
from typing import Optional, List
from pydantic import BaseModel, EmailStr

# Auth Schemas
class UserRegister(BaseModel):
    email: EmailStr
    username: str
    password: str

class UserLogin(BaseModel):
    email: EmailStr
    password: str

class GoogleLoginRequest(BaseModel):
    credential: str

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

# Forward refs resolution
Token.model_rebuild()

class PasswordUpdate(BaseModel):
    old_password: str
    new_password: str

class ProfileUpdate(BaseModel):
    username: str
    avatar_url: Optional[str] = None

# Chat Schemas
class ChatSessionCreate(BaseModel):
    title: str

class ChatSessionResponse(BaseModel):
    id: int
    title: str
    created_at: datetime.datetime
    updated_at: datetime.datetime

    class Config:
        from_attributes = True

class ChatMessageCreate(BaseModel):
    content: str

class ChatMessageResponse(BaseModel):
    id: int
    role: str
    content: str
    created_at: datetime.datetime

    class Config:
        from_attributes = True

# Document Schemas
class DocumentResponse(BaseModel):
    id: int
    filename: str
    file_size: int
    mime_type: str
    created_at: datetime.datetime

    class Config:
        from_attributes = True

# Saved Document Schemas
class SavedDocumentCreate(BaseModel):
    title: str
    content: str
    type: str  # "report", "email", "note", "doc", "resume", "idea"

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

# Agent & Workspace Schemas
class AgentOrchestrateRequest(BaseModel):
    prompt: str
    project_path: Optional[str] = "."

class AgentStepResponse(BaseModel):
    id: int
    agent_name: str
    status: str
    task_description: str
    output_text: Optional[str] = None
    diff_content: Optional[str] = None
    command_run: Optional[str] = None
    result_data: Optional[str] = None
    created_at: datetime.datetime

    class Config:
        from_attributes = True

class AgentTaskResponse(BaseModel):
    id: int
    title: str
    prompt: str
    status: str
    orchestrator_summary: Optional[str] = None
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

class ReadFileRequest(BaseModel):
    path: str

class WriteFileRequest(BaseModel):
    path: str
    content: str

class DeleteFileRequest(BaseModel):
    path: str

class RunCommandRequest(BaseModel):
    command: str
    timeout_seconds: Optional[int] = 30

class RunTestsRequest(BaseModel):
    test_framework: Optional[str] = None  # pytest, jest, npm

