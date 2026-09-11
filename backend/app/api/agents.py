from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.models import User, AgentTask, AgentExecutionStep, AgentSettings
from app.schemas.schemas import (
    AgentOrchestrateRequest,
    AgentTaskResponse,
    AgentStepResponse,
    AgentSettingsSchema
)
from app.services.agent_service import MultiAgentEngine

router = APIRouter(prefix="/api/agents", tags=["agents"])

@router.post("/orchestrate")
async def orchestrate_task(
    payload: AgentOrchestrateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Trigger Orchestrator agent to coordinate multi-agent workflow over SSE."""
    return StreamingResponse(
        MultiAgentEngine.stream_orchestration(
            db=db,
            user=current_user,
            prompt=payload.prompt,
            project_path=payload.project_path or "."
        ),
        media_type="text/event-stream"
    )

@router.get("/tasks", response_model=List[AgentTaskResponse])
def get_agent_tasks(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Retrieve history of agent orchestration tasks for user."""
    tasks = db.query(AgentTask).filter(AgentTask.user_id == current_user.id).order_by(AgentTask.created_at.desc()).all()
    return tasks

@router.get("/tasks/{task_id}", response_model=AgentTaskResponse)
def get_agent_task_details(
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Retrieve execution step details for a specific task."""
    task = db.query(AgentTask).filter(AgentTask.id == task_id, AgentTask.user_id == current_user.id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Agent task not found")
    return task

@router.get("/settings", response_model=AgentSettingsSchema)
def get_agent_settings(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Get user's agent permission & security configuration."""
    settings = MultiAgentEngine.get_or_create_settings(db, current_user.id)
    return AgentSettingsSchema(
        allow_file_modification=bool(settings.allow_file_modification),
        allow_command_execution=bool(settings.allow_command_execution),
        allow_package_installation=bool(settings.allow_package_installation),
        require_confirmation_changes=bool(settings.require_confirmation_changes),
        require_confirmation_commands=bool(settings.require_confirmation_commands)
    )

@router.put("/settings", response_model=AgentSettingsSchema)
def update_agent_settings(
    payload: AgentSettingsSchema,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Update user's agent security & permission flags."""
    settings = MultiAgentEngine.get_or_create_settings(db, current_user.id)
    settings.allow_file_modification = 1 if payload.allow_file_modification else 0
    settings.allow_command_execution = 1 if payload.allow_command_execution else 0
    settings.allow_package_installation = 1 if payload.allow_package_installation else 0
    settings.require_confirmation_changes = 1 if payload.require_confirmation_changes else 0
    settings.require_confirmation_commands = 1 if payload.require_confirmation_commands else 0
    db.commit()
    db.refresh(settings)
    return payload
