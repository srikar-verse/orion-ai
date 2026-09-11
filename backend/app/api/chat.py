from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.models import User, ChatSession, ChatMessage
from app.schemas.schemas import ChatSessionCreate, ChatSessionResponse, ChatMessageCreate, ChatMessageResponse
from app.services.usage_service import UsageService
from app.services.ai_service import AIService
import json

router = APIRouter(prefix="/api/chat", tags=["chat"])

# ─────────────────────────────────────────────────────────────────────────────
# Floating Assistant Bot — Stateless single-turn SSE endpoint
# ─────────────────────────────────────────────────────────────────────────────

@router.post("/assistant/stream")
async def stream_assistant_response(
    payload: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Lightweight stateless SSE endpoint for the floating Orion Assistant widget.
    No session history — fast single-turn response.
    Provider chain: Gemini → OpenAI → Local Engine.
    
    Payload:
        message       (str)  – User's message
        context_page  (str)  – Current page path e.g. '/dashboard/coding'
        context_hints (dict) – Additional hints (tier, etc.)
    """
    message = payload.get("message", "").strip()
    if not message:
        raise HTTPException(status_code=400, detail="Message is required")

    context_page  = payload.get("context_page")
    context_hints = payload.get("context_hints", {})

    # Inject the user's tier into context hints
    context_hints["tier"] = current_user.tier

    async def event_generator():
        try:
            async for chunk in AIService.stream_assistant(
                message=message,
                context_page=context_page,
                context_hints=context_hints,
                user_tier=current_user.tier,
            ):
                yield chunk
        except Exception as e:
            yield f"data: {json.dumps({'error': str(e)})}\n\n"
            yield "data: [DONE]\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@router.get("/sessions", response_model=List[ChatSessionResponse])
def get_sessions(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Fetch all conversations for the user, ordered by latest updates."""
    return db.query(ChatSession)\
             .filter(ChatSession.user_id == current_user.id)\
             .order_by(ChatSession.updated_at.desc())\
             .all()

@router.post("/sessions", response_model=ChatSessionResponse)
def create_session(session_data: ChatSessionCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Create a new chat session thread."""
    session = ChatSession(
        user_id=current_user.id,
        title=session_data.title
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return session

@router.put("/sessions/{session_id}", response_model=ChatSessionResponse)
def rename_session(session_id: int, session_data: ChatSessionCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Rename an existing conversation thread."""
    session = db.query(ChatSession).filter(ChatSession.id == session_id, ChatSession.user_id == current_user.id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Chat session not found")
    session.title = session_data.title
    db.commit()
    db.refresh(session)
    return session

@router.delete("/sessions/{session_id}")
def delete_session(session_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Delete a conversation thread."""
    session = db.query(ChatSession).filter(ChatSession.id == session_id, ChatSession.user_id == current_user.id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Chat session not found")
    db.delete(session)
    db.commit()
    return {"status": "success", "message": "Chat session deleted"}

@router.get("/sessions/{session_id}/messages", response_model=List[ChatMessageResponse])
def get_messages(session_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Fetch all messages inside a specific conversation thread."""
    session = db.query(ChatSession).filter(ChatSession.id == session_id, ChatSession.user_id == current_user.id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Chat session not found")
    return db.query(ChatMessage)\
             .filter(ChatMessage.session_id == session_id)\
             .order_by(ChatMessage.created_at.asc())\
             .all()

@router.post("/sessions/{session_id}/stream")
async def stream_chat_response(
    session_id: int,
    payload: ChatMessageCreate,
    doc_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Securely stream AI assistant message response via Server-Sent Events (SSE). Checks daily chat limits first."""
    # Verify session ownership
    session = db.query(ChatSession).filter(ChatSession.id == session_id, ChatSession.user_id == current_user.id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Chat session not found")

    # Limit check
    if not UsageService.can_chat(db, current_user):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Daily chat quota limit exceeded. Upgrade to Orion Pro for unlimited chats."
        )

    # Save User message to database
    user_msg = ChatMessage(
        session_id=session_id,
        role="user",
        content=payload.content
    )
    db.add(user_msg)
    db.commit()

    # Dynamic document context retrieval
    doc_context = None
    if doc_id:
        from app.models.models import Document
        doc = db.query(Document).filter(Document.id == doc_id, Document.user_id == current_user.id).first()
        if doc and doc.extracted_text:
            doc_context = doc.extracted_text

    # Fetch dialogue history context
    history_messages = db.query(ChatMessage)\
                         .filter(ChatMessage.session_id == session_id)\
                         .order_by(ChatMessage.created_at.asc())\
                         .all()
    history = [{"role": msg.role, "content": msg.content} for msg in history_messages[:-1]] # exclude current user message

    # Increment counter
    UsageService.increment_chat(db, current_user.id)

    async def event_generator():
        assistant_content = []
        try:
            async for chunk in AIService.stream_chat(history, payload.content, doc_context):
                if chunk.startswith("data: "):
                    body = chunk[6:].strip()
                    if body == "[DONE]":
                        break
                    try:
                        data_dict = json.loads(body)
                        content_piece = data_dict.get("content", "")
                        assistant_content.append(content_piece)
                    except Exception:
                        pass
                yield chunk
            
            # Save Assistant complete answer to DB on successful completion
            full_reply = "".join(assistant_content)
            if full_reply:
                # Need a separate session or local handle because yielding spans async requests
                db_session = SessionLocal()
                try:
                    assistant_msg = ChatMessage(
                        session_id=session_id,
                        role="assistant",
                        content=full_reply
                    )
                    db_session.add(assistant_msg)
                    # Update session modified timestamp
                    sess = db_session.query(ChatSession).filter(ChatSession.id == session_id).first()
                    if sess:
                        # Triggers database update
                        sess.title = sess.title 
                    db_session.commit()
                finally:
                    db_session.close()
                    
            yield "data: [DONE]\n\n"
        except Exception as e:
            yield f"data: {json.dumps({'error': str(e)})}\n\n"
            yield "data: [DONE]\n\n"

    # Require local import since SessionLocal creates the session
    from app.core.database import SessionLocal

    return StreamingResponse(event_generator(), media_type="text/event-stream")

@router.post("/code/stream")
async def stream_coding_response(
    payload: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Streams coding suggestions (Explain, Refactor, Optimize, Generate, Debug)."""
    language = payload.get("language", "Python")
    action = payload.get("action", "Explain")
    code = payload.get("code", "")

    if not code:
        raise HTTPException(status_code=400, detail="Code content is required")

    # Limit check
    if not UsageService.can_chat(db, current_user):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Daily chat quota limit exceeded. Upgrade to Orion Pro for unlimited operations."
        )

    # Increment counter
    UsageService.increment_chat(db, current_user.id)

    async def code_generator():
        async for chunk in AIService.stream_code_action(language, action, code):
            yield chunk

    return StreamingResponse(code_generator(), media_type="text/event-stream")
