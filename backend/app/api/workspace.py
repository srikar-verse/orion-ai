import json
import logging
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.models import User, SavedDocument
from app.schemas.schemas import SavedDocumentCreate, SavedDocumentResponse
from app.services.ai_service import AIService
from app.services.usage_service import UsageService

logger = logging.getLogger("orion.workspace_docs")
router = APIRouter(prefix="/api/workspace", tags=["workspace"])


@router.post("/generate")
async def generate_document(
    payload: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    template_type = payload.get("template_type", "report")
    inputs = payload.get("inputs", {})

    if not UsageService.can_chat(db, current_user):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Daily quota limit exceeded. Upgrade to Orion Pro for unlimited document generations.",
        )

    UsageService.increment_chat(db, current_user.id)

    async def document_generator():
        try:
            async for chunk in AIService.stream_workspace_document(template_type, inputs):
                yield chunk
        except Exception as exc:
            logger.exception("Document generation stream error: %s", exc)
            yield f"data: {json.dumps({'error': str(exc)})}\n\n"
            yield "data: [DONE]\n\n"

    return StreamingResponse(document_generator(), media_type="text/event-stream")


@router.get("/documents", response_model=List[SavedDocumentResponse])
def get_saved_documents(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return (
        db.query(SavedDocument)
        .filter(SavedDocument.user_id == current_user.id)
        .order_by(SavedDocument.created_at.desc())
        .all()
    )


@router.post("/documents", response_model=SavedDocumentResponse)
def save_document(
    doc_data: SavedDocumentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    saved_doc = SavedDocument(
        user_id=current_user.id,
        title=doc_data.title.strip(),
        content=doc_data.content,
        type=doc_data.type,
    )
    db.add(saved_doc)
    db.commit()
    db.refresh(saved_doc)
    return saved_doc


@router.get("/documents/{doc_id}", response_model=SavedDocumentResponse)
def get_saved_document(
    doc_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    doc = db.query(SavedDocument).filter(SavedDocument.id == doc_id, SavedDocument.user_id == current_user.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Saved document not found")
    return doc


@router.put("/documents/{doc_id}", response_model=SavedDocumentResponse)
def update_saved_document(
    doc_id: int,
    doc_data: SavedDocumentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    doc = db.query(SavedDocument).filter(SavedDocument.id == doc_id, SavedDocument.user_id == current_user.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Saved document not found")

    doc.title = doc_data.title.strip()
    doc.content = doc_data.content
    doc.type = doc_data.type
    db.commit()
    db.refresh(doc)
    return doc


@router.delete("/documents/{doc_id}")
def delete_saved_document(
    doc_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    doc = db.query(SavedDocument).filter(SavedDocument.id == doc_id, SavedDocument.user_id == current_user.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Saved document not found")
    db.delete(doc)
    db.commit()
    return {"status": "success", "message": "Saved document deleted successfully"}
