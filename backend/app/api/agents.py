from typing import List
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session, selectinload
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.models import User, AgentTask
from app.schemas.schemas import (
    AgentOrchestrateRequest,
    AgentTaskResponse,
    AgentSettingsSchema,
)
from app.services.agent_service import MultiAgentEngine
from app.services.usage_service import UsageService

router = APIRouter(prefix="/api/agents", tags=["agents"])


@router.post("/orchestrate")
async def orchestrate_task(
    payload: AgentOrchestrateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not UsageService.can_chat(db, current_user):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Daily quota limit exceeded. Upgrade to Orion Pro for unlimited multi-agent orchestration.",
        )

    UsageService.increment_chat(db, current_user.id)

    return StreamingResponse(
        MultiAgentEngine.stream_orchestration(
            user_id=current_user.id,
            prompt=payload.prompt,
            project_id=payload.project_id,
            double_verify=payload.double_verify,
        ),
        media_type="text/event-stream",
    )


@router.get("/tasks", response_model=List[AgentTaskResponse])
def get_agent_tasks(
    limit: int = Query(50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return (
        db.query(AgentTask)
        .options(selectinload(AgentTask.steps))
        .filter(AgentTask.user_id == current_user.id)
        .order_by(AgentTask.created_at.desc())
        .limit(limit)
        .all()
    )


@router.get("/tasks/{task_id}", response_model=AgentTaskResponse)
def get_agent_task_details(
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = (
        db.query(AgentTask)
        .options(selectinload(AgentTask.steps))
        .filter(AgentTask.id == task_id, AgentTask.user_id == current_user.id)
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Agent task not found")
    return task


@router.get("/settings", response_model=AgentSettingsSchema)
def get_agent_settings(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cfg = MultiAgentEngine.get_or_create_settings(db, current_user.id)
    return AgentSettingsSchema(
        allow_file_modification=bool(cfg.allow_file_modification),
        allow_command_execution=bool(cfg.allow_command_execution),
        allow_package_installation=bool(cfg.allow_package_installation),
        require_confirmation_changes=bool(cfg.require_confirmation_changes),
        require_confirmation_commands=bool(cfg.require_confirmation_commands),
        preferred_provider=cfg.preferred_provider or "auto",
        double_verify_default=bool(cfg.double_verify_default),
    )


@router.put("/settings", response_model=AgentSettingsSchema)
def update_agent_settings(
    payload: AgentSettingsSchema,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cfg = MultiAgentEngine.get_or_create_settings(db, current_user.id)
    cfg.allow_file_modification = 1 if payload.allow_file_modification else 0
    cfg.allow_command_execution = 1 if payload.allow_command_execution else 0
    cfg.allow_package_installation = 1 if payload.allow_package_installation else 0
    cfg.require_confirmation_changes = 1 if payload.require_confirmation_changes else 0
    cfg.require_confirmation_commands = 1 if payload.require_confirmation_commands else 0
    cfg.preferred_provider = payload.preferred_provider or "auto"
    cfg.double_verify_default = 1 if payload.double_verify_default else 0
    db.commit()
    db.refresh(cfg)
    return payload
