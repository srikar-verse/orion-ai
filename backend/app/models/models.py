import datetime
from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey, Date
from sqlalchemy.orm import relationship
from app.core.database import Base


def _utcnow():
    return datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True, index=True, nullable=False)
    username = Column(String, nullable=False)
    hashed_password = Column(String, nullable=False)
    avatar_url = Column(String, nullable=True)
    tier = Column(String, default="free")  # "free" or "pro"
    stripe_customer_id = Column(String, nullable=True)
    stripe_subscription_id = Column(String, nullable=True)
    created_at = Column(DateTime, default=_utcnow)

    sessions = relationship("ChatSession", back_populates="user", cascade="all, delete-orphan")
    documents = relationship("Document", back_populates="user", cascade="all, delete-orphan")
    saved_documents = relationship("SavedDocument", back_populates="user", cascade="all, delete-orphan")
    usage = relationship("UsageRecord", back_populates="user", uselist=False, cascade="all, delete-orphan")
    projects = relationship("Project", back_populates="user", cascade="all, delete-orphan")
    agent_tasks = relationship("AgentTask", back_populates="user", cascade="all, delete-orphan")
    agent_settings = relationship("AgentSettings", back_populates="user", uselist=False, cascade="all, delete-orphan")
    memories = relationship("MemoryItem", back_populates="user", cascade="all, delete-orphan")
    reset_tokens = relationship("PasswordResetToken", back_populates="user", cascade="all, delete-orphan")


class Project(Base):
    __tablename__ = "projects"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=False)
    name = Column(String, nullable=False)
    slug = Column(String, nullable=True)
    path = Column(String, nullable=False, default=".")
    description = Column(Text, nullable=True)
    language = Column(String, nullable=True, default="python")
    framework = Column(String, nullable=True)
    is_active = Column(Integer, default=1)
    created_at = Column(DateTime, default=_utcnow)
    updated_at = Column(DateTime, default=_utcnow, onupdate=_utcnow)

    user = relationship("User", back_populates="projects")
    agent_tasks = relationship("AgentTask", back_populates="project", cascade="all, delete-orphan")
    memories = relationship("MemoryItem", back_populates="project", cascade="all, delete-orphan")


class AgentTask(Base):
    __tablename__ = "agent_tasks"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=False)
    project_id = Column(Integer, ForeignKey("projects.id"), index=True, nullable=True)
    title = Column(String, nullable=False)
    prompt = Column(Text, nullable=False)
    status = Column(String, default="WAITING")  # WAITING, PLANNING, RUNNING, COMPLETED, FAILED, REQUIRES_ATTENTION
    complexity = Column(String, default="moderate")  # simple, moderate, complex
    plan_json = Column(Text, nullable=True)
    orchestrator_summary = Column(Text, nullable=True)
    double_verify_enabled = Column(Integer, default=0)
    verification_status = Column(String, nullable=True)
    verification_notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=_utcnow)
    updated_at = Column(DateTime, default=_utcnow, onupdate=_utcnow)

    user = relationship("User", back_populates="agent_tasks")
    project = relationship("Project", back_populates="agent_tasks")
    steps = relationship("AgentExecutionStep", back_populates="task", cascade="all, delete-orphan")


class AgentExecutionStep(Base):
    __tablename__ = "agent_execution_steps"

    id = Column(Integer, primary_key=True, index=True)
    task_id = Column(Integer, ForeignKey("agent_tasks.id"), index=True, nullable=False)
    agent_name = Column(String, nullable=False)
    status = Column(String, default="WAITING")  # WAITING, PLANNING, RUNNING, COMPLETED, FAILED, REQUIRES_ATTENTION
    task_description = Column(Text, nullable=False)
    output_text = Column(Text, nullable=True)
    diff_content = Column(Text, nullable=True)
    command_run = Column(String, nullable=True)
    result_data = Column(Text, nullable=True)
    duration_ms = Column(Integer, nullable=True)
    retry_count = Column(Integer, default=0)
    logs_json = Column(Text, nullable=True)
    created_at = Column(DateTime, default=_utcnow)

    task = relationship("AgentTask", back_populates="steps")


class AgentSettings(Base):
    __tablename__ = "agent_settings"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), unique=True, nullable=False)
    allow_file_modification = Column(Integer, default=1)
    allow_command_execution = Column(Integer, default=1)
    allow_package_installation = Column(Integer, default=1)
    require_confirmation_changes = Column(Integer, default=1)
    require_confirmation_commands = Column(Integer, default=1)
    preferred_provider = Column(String, default="auto")
    double_verify_default = Column(Integer, default=0)

    user = relationship("User", back_populates="agent_settings")


class ChatSession(Base):
    __tablename__ = "chat_sessions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=False)
    project_id = Column(Integer, nullable=True)
    title = Column(String, nullable=False)
    created_at = Column(DateTime, default=_utcnow)
    updated_at = Column(DateTime, default=_utcnow, onupdate=_utcnow)

    user = relationship("User", back_populates="sessions")
    messages = relationship("ChatMessage", back_populates="session", cascade="all, delete-orphan")


class ChatMessage(Base):
    __tablename__ = "chat_messages"

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(Integer, ForeignKey("chat_sessions.id"), index=True, nullable=False)
    role = Column(String, nullable=False)  # "user" or "assistant"
    content = Column(Text, nullable=False)
    verification_notes = Column(Text, nullable=True)
    provider = Column(String, nullable=True)
    created_at = Column(DateTime, default=_utcnow)

    session = relationship("ChatSession", back_populates="messages")


class Document(Base):
    __tablename__ = "documents"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=False)
    filename = Column(String, nullable=False)
    file_size = Column(Integer, nullable=False)
    mime_type = Column(String, nullable=False)
    extracted_text = Column(Text, nullable=True)
    created_at = Column(DateTime, default=_utcnow)

    user = relationship("User", back_populates="documents")


class SavedDocument(Base):
    __tablename__ = "saved_documents"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=False)
    title = Column(String, nullable=False)
    content = Column(Text, nullable=False)
    type = Column(String, nullable=False)  # "report", "email", "note", "doc", "resume", "idea"
    created_at = Column(DateTime, default=_utcnow)

    user = relationship("User", back_populates="saved_documents")


class UsageRecord(Base):
    __tablename__ = "usage_records"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), unique=True, nullable=False)
    chat_count = Column(Integer, default=0)
    upload_count = Column(Integer, default=0)
    last_reset_date = Column(Date, default=lambda: datetime.datetime.now(datetime.timezone.utc).date())

    user = relationship("User", back_populates="usage")


class MemoryItem(Base):
    __tablename__ = "memories"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=False)
    project_id = Column(Integer, ForeignKey("projects.id"), index=True, nullable=True)
    category = Column(String, nullable=False, default="context")  # preference, decision, requirement, context, pinned_file
    title = Column(String, nullable=False)
    content = Column(Text, nullable=False)
    source = Column(String, nullable=False, default="manual")  # manual, chat, agent
    created_at = Column(DateTime, default=_utcnow)
    updated_at = Column(DateTime, default=_utcnow, onupdate=_utcnow)

    user = relationship("User", back_populates="memories")
    project = relationship("Project", back_populates="memories")


class PasswordResetToken(Base):
    __tablename__ = "password_reset_tokens"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=False)
    token_hash = Column(String, nullable=False, index=True)
    expires_at = Column(DateTime, nullable=False)
    used = Column(Integer, default=0)
    created_at = Column(DateTime, default=_utcnow)

    user = relationship("User", back_populates="reset_tokens")
