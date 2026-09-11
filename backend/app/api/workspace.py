from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.models import User, SavedDocument
from app.schemas.schemas import SavedDocumentCreate, SavedDocumentResponse
from app.services.usage_service import UsageService
from app.services.ai_service import AIService

router = APIRouter(prefix="/api/workspace", tags=["workspace"])

@router.post("/generate")
async def generate_document(
    payload: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Streams a draft workspace document based on templates (report, email, resume, idea, note). Checks chat quotas."""
    template_type = payload.get("template_type", "report")
    inputs = payload.get("inputs", {})

    if not UsageService.can_chat(db, current_user):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Daily quota limit exceeded. Upgrade to Orion Pro for unlimited document generations today."
        )

    # Increment counter
    UsageService.increment_chat(db, current_user.id)

    async def document_generator():
        async for chunk in AIService.stream_workspace_document(template_type, inputs):
            yield chunk

    return StreamingResponse(document_generator(), media_type="text/event-stream")

@router.get("/documents", response_model=List[SavedDocumentResponse])
def get_saved_documents(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Fetch list of all templates/notes saved by the active user."""
    return db.query(SavedDocument)\
             .filter(SavedDocument.user_id == current_user.id)\
             .order_by(SavedDocument.created_at.desc())\
             .all()

@router.post("/documents", response_model=SavedDocumentResponse)
def save_document(
    doc_data: SavedDocumentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Save a newly created document/template to the cloud database."""
    saved_doc = SavedDocument(
        user_id=current_user.id,
        title=doc_data.title,
        content=doc_data.content,
        type=doc_data.type
    )
    db.add(saved_doc)
    db.commit()
    db.refresh(saved_doc)
    return saved_doc

@router.get("/documents/{doc_id}", response_model=SavedDocumentResponse)
def get_saved_document(doc_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Retrieve details of a specific saved document."""
    doc = db.query(SavedDocument).filter(SavedDocument.id == doc_id, SavedDocument.user_id == current_user.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Saved document not found")
    return doc

@router.put("/documents/{doc_id}", response_model=SavedDocumentResponse)
def update_saved_document(
    doc_id: int,
    doc_data: SavedDocumentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Modify content or title of a saved workspace file."""
    doc = db.query(SavedDocument).filter(SavedDocument.id == doc_id, SavedDocument.user_id == current_user.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Saved document not found")
    
    doc.title = doc_data.title
    doc.content = doc_data.content
    doc.type = doc_data.type
    
    db.commit()
    db.refresh(doc)
    return doc

@router.delete("/documents/{doc_id}")
def delete_saved_document(doc_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Delete a saved workspace document."""
    doc = db.query(SavedDocument).filter(SavedDocument.id == doc_id, SavedDocument.user_id == current_user.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Saved document not found")
    db.delete(doc)
    db.commit()
    return {"status": "success", "message": "Saved document deleted successfully"}
