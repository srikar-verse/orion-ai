import asyncio
import datetime
import json
import logging
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from app.core.database import SessionLocal, get_db
from app.core.security import get_current_user
from app.models.models import User, ChatSession, ChatMessage, Document, AgentSettings
from app.schemas.schemas import (
    ChatSessionCreate,
    ChatSessionResponse,
    ChatMessageCreate,
    ChatMessageResponse,
    IDEChatRequest,
)
from app.services.ai_service import AIService
from app.services.context_service import ContextManager
from app.services.ide_context_manager import IDEContextManager
from app.services.project_service import ProjectWorkspaceService
from app.services.usage_service import UsageService

logger = logging.getLogger("orion.chat")
router = APIRouter(prefix="/api/chat", tags=["chat"])


def _get_user_preferred_provider(db: Session, user_id: int, override: Optional[str] = None) -> str:
    if override and override.strip().lower() in ("auto", "gemini", "openai"):
        return override.strip().lower()
    cfg = db.query(AgentSettings).filter(AgentSettings.user_id == user_id).first()
    if cfg and cfg.preferred_provider in ("auto", "gemini", "openai"):
        return cfg.preferred_provider
    return "auto"


@router.post("/assistant/stream")
async def stream_assistant_response(
    payload: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    message = (payload.get("message") or "").strip()
    if not message:
        raise HTTPException(status_code=400, detail="Message is required")

    if not UsageService.can_chat(db, current_user):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Daily chat quota limit exceeded. Upgrade to Orion Pro for unlimited chats.",
        )

    context_page = payload.get("context_page")
    context_hints = payload.get("context_hints", {})
    context_hints["tier"] = current_user.tier
    project_id = payload.get("project_id")
    memory_block = ContextManager.build_context_prompt_block(db, current_user.id, project_id=project_id, query=message)

    pref_provider = _get_user_preferred_provider(db, current_user.id, payload.get("preferred_provider"))
    UsageService.increment_chat(db, current_user.id)

    async def event_generator():
        try:
            async for chunk in AIService.stream_assistant(
                message=message,
                context_page=context_page,
                context_hints=context_hints,
                user_tier=current_user.tier,
                memory_context=memory_block,
                preferred_provider=pref_provider,
            ):
                yield chunk
        except Exception as exc:
            logger.warning("Assistant stream error: %s", exc)
            yield f"data: {json.dumps({'error': str(exc)})}\n\n"
            yield "data: [DONE]\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@router.get("/sessions", response_model=List[ChatSessionResponse])
def get_sessions(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return (
        db.query(ChatSession)
        .filter(ChatSession.user_id == current_user.id)
        .order_by(ChatSession.updated_at.desc())
        .all()
    )


@router.post("/sessions", response_model=ChatSessionResponse)
def create_session(
    session_data: ChatSessionCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = ChatSession(
        user_id=current_user.id,
        project_id=session_data.project_id,
        title=session_data.title.strip(),
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return session


@router.put("/sessions/{session_id}", response_model=ChatSessionResponse)
def rename_session(
    session_id: int,
    session_data: ChatSessionCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = (
        db.query(ChatSession)
        .filter(ChatSession.id == session_id, ChatSession.user_id == current_user.id)
        .first()
    )
    if not session:
        raise HTTPException(status_code=404, detail="Chat session not found")
    session.title = session_data.title.strip()
    if session_data.project_id is not None:
        session.project_id = session_data.project_id
    session.updated_at = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
    db.commit()
    db.refresh(session)
    return session


@router.delete("/sessions/{session_id}")
def delete_session(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = (
        db.query(ChatSession)
        .filter(ChatSession.id == session_id, ChatSession.user_id == current_user.id)
        .first()
    )
    if not session:
        raise HTTPException(status_code=404, detail="Chat session not found")
    db.delete(session)
    db.commit()
    return {"status": "success", "message": "Chat session deleted"}


@router.get("/sessions/{session_id}/messages", response_model=List[ChatMessageResponse])
def get_messages(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = (
        db.query(ChatSession)
        .filter(ChatSession.id == session_id, ChatSession.user_id == current_user.id)
        .first()
    )
    if not session:
        raise HTTPException(status_code=404, detail="Chat session not found")
    return (
        db.query(ChatMessage)
        .filter(ChatMessage.session_id == session_id)
        .order_by(ChatMessage.created_at.asc(), ChatMessage.id.asc())
        .all()
    )


def _persist_assistant_message(
    session_id: int,
    full_reply: str,
    provider: Optional[str] = None,
    verification_notes: Optional[str] = None,
) -> None:
    if not full_reply:
        return
    db_sess = SessionLocal()
    try:
        db_sess.add(
            ChatMessage(
                session_id=session_id,
                role="assistant",
                content=full_reply,
                provider=provider,
                verification_notes=verification_notes,
            )
        )
        sess = db_sess.query(ChatSession).filter(ChatSession.id == session_id).first()
        if sess:
            sess.updated_at = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
        db_sess.commit()
    finally:
        db_sess.close()


@router.post("/sessions/{session_id}/stream")
async def stream_chat_response(
    session_id: int,
    payload: ChatMessageCreate,
    doc_id: Optional[int] = Query(None),
    retry: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = (
        db.query(ChatSession)
        .filter(ChatSession.id == session_id, ChatSession.user_id == current_user.id)
        .first()
    )
    if not session:
        raise HTTPException(status_code=404, detail="Chat session not found")

    if not UsageService.can_chat(db, current_user):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Daily chat quota limit exceeded. Upgrade to Orion Pro for unlimited chats.",
        )

    if retry:
        # Remove the last assistant message if retrying, without duplicating the user prompt
        last_msg = (
            db.query(ChatMessage)
            .filter(ChatMessage.session_id == session_id)
            .order_by(ChatMessage.created_at.desc(), ChatMessage.id.desc())
            .first()
        )
        if last_msg and last_msg.role == "assistant":
            db.delete(last_msg)
            db.commit()
    else:
        user_msg = ChatMessage(
            session_id=session_id,
            role="user",
            content=payload.content,
        )
        db.add(user_msg)
        # Auto-name generic default threads from first message
        if session.title.startswith("Thread #") or session.title == "New Conversation":
            session.title = payload.content.strip().splitlines()[0][:55]
        session.updated_at = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
        db.commit()

    doc_context = None
    if doc_id:
        doc = db.query(Document).filter(Document.id == doc_id, Document.user_id == current_user.id).first()
        if doc and doc.extracted_text:
            doc_context = doc.extracted_text

    proj_id = payload.project_id if payload.project_id is not None else session.project_id
    memory_context = (
        ContextManager.build_context_prompt_block(db, current_user.id, project_id=proj_id, query=payload.content)
        if payload.use_memory
        else ""
    )

    history_messages = (
        db.query(ChatMessage)
        .filter(ChatMessage.session_id == session_id)
        .order_by(ChatMessage.created_at.asc(), ChatMessage.id.asc())
        .all()
    )
    if history_messages and history_messages[-1].role == "user":
        history = [{"role": m.role, "content": m.content} for m in history_messages[:-1]]
    else:
        history = [{"role": m.role, "content": m.content} for m in history_messages]

    pref_provider = _get_user_preferred_provider(db, current_user.id)
    UsageService.increment_chat(db, current_user.id)
    user_tier = current_user.tier

    async def event_generator():
        assistant_content: List[str] = []
        provider_used: Optional[str] = None
        verification_notes: Optional[str] = None
        saved = False
        try:
            async for chunk in AIService.stream_chat(
                messages=history,
                user_prompt=payload.content,
                document_context=doc_context,
                memory_context=memory_context,
                user_tier=user_tier,
                double_verify=payload.double_verify,
                preferred_provider=pref_provider,
            ):
                if chunk.startswith("data: "):
                    body = chunk[6:].strip()
                    if body != "[DONE]":
                        try:
                            data_dict = json.loads(body)
                            if "content" in data_dict:
                                assistant_content.append(data_dict["content"])
                            if "provider" in data_dict:
                                provider_used = data_dict["provider"]
                            if "verification" in data_dict:
                                ver = data_dict["verification"] or {}
                                verification_notes = json.dumps(ver)
                        except Exception:
                            pass
                yield chunk

            full_reply = "".join(assistant_content)
            _persist_assistant_message(session_id, full_reply, provider_used, verification_notes)
            saved = True
        except asyncio.CancelledError:
            partial = "".join(assistant_content).strip()
            if partial and not saved:
                _persist_assistant_message(session_id, partial + "\n\n*[Generation stopped]*", provider_used, None)
            raise
        except Exception as exc:
            logger.exception("Chat streaming error: %s", exc)
            partial = "".join(assistant_content).strip()
            if partial and not saved:
                _persist_assistant_message(session_id, partial, provider_used, None)
            yield f"data: {json.dumps({'error': str(exc)})}\n\n"
            yield "data: [DONE]\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@router.post("/code/stream")
async def stream_coding_response(
    payload: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    language = payload.get("language", "Python")
    action = payload.get("action", "Explain")
    code = (payload.get("code") or "").strip()
    target_language = payload.get("target_language")
    instructions = payload.get("instructions")
    double_verify = bool(payload.get("double_verify", False))
    project_id = payload.get("project_id")

    if not code:
        raise HTTPException(status_code=400, detail="Code or specification content is required")

    if not UsageService.can_chat(db, current_user):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Daily chat quota limit exceeded. Upgrade to Orion Pro for unlimited operations.",
        )

    memory_context = ContextManager.build_context_prompt_block(db, current_user.id, project_id=project_id, query=code[:300])
    pref_provider = _get_user_preferred_provider(db, current_user.id, payload.get("preferred_provider"))
    UsageService.increment_chat(db, current_user.id)

    async def code_generator():
        try:
            async for chunk in AIService.stream_code_action(
                language=language,
                action=action,
                code=code,
                target_language=target_language,
                instructions=instructions,
                double_verify=double_verify,
                memory_context=memory_context,
                preferred_provider=pref_provider,
            ):
                yield chunk
        except Exception as exc:
            logger.exception("Code stream error: %s", exc)
            yield f"data: {json.dumps({'error': str(exc)})}\n\n"
            yield "data: [DONE]\n\n"

    return StreamingResponse(code_generator(), media_type="text/event-stream")


@router.post("/ide/stream")
async def stream_ide_chat_endpoint(
    payload: IDEChatRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Project-aware, editor-connected IDE coding assistant SSE stream."""
    if not UsageService.can_chat(db, current_user):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Daily chat quota limit exceeded. Upgrade to Orion Pro for unlimited IDE chats.",
        )

    try:
        project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))

    ide_context_block, ide_meta = IDEContextManager.build_ide_prompt_context(
        proj_dir=proj_dir,
        project_name=project.name,
        message=payload.message,
        active_file=payload.active_file,
        language=payload.language,
        editor_content=payload.editor_content,
        selected_code=payload.selected_code,
        selection_range=payload.selection_range,
        cursor_line=payload.cursor_line,
        cursor_column=payload.cursor_column,
        open_tabs=payload.open_tabs,
        execution_status=payload.execution_status,
        compiler_output=payload.compiler_output,
        runtime_errors=payload.runtime_errors,
        problems=payload.problems,
        mode=payload.mode,
    )

    memory_context = ContextManager.build_context_prompt_block(
        db, current_user.id, project_id=project.id, query=payload.message[:300]
    )
    pref_provider = _get_user_preferred_provider(db, current_user.id)
    UsageService.increment_chat(db, current_user.id)

    clean_history = [
        {"role": str(m.get("role", "user")), "content": str(m.get("content", ""))}
        for m in (payload.history or [])[-8:]
        if m.get("role") in ("user", "assistant") and m.get("content")
    ]

    async def ide_generator():
        try:
            async for chunk in AIService.stream_ide_chat(
                message=payload.message,
                ide_context_block=ide_context_block,
                ide_meta=ide_meta,
                history=clean_history,
                memory_context=memory_context,
                double_verify=payload.double_verify,
                preferred_provider=pref_provider,
            ):
                yield chunk
        except Exception as exc:
            logger.exception("IDE chat stream error: %s", exc)
            yield f"data: {json.dumps({'error': str(exc)})}\n\n"
            yield "data: [DONE]\n\n"

    return StreamingResponse(ide_generator(), media_type="text/event-stream")
