import io
import logging
from typing import List
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, status
from sqlalchemy.orm import Session
from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.models import User, Document
from app.schemas.schemas import DocumentResponse
from app.services.ai_service import AIService
from app.services.usage_service import UsageService

logger = logging.getLogger("orion.documents")
router = APIRouter(prefix="/api/documents", tags=["documents"])


def extract_file_text(filename: str, file_content: bytes, mime_type: str) -> str:
    """Extract real text from TXT/MD/Code/JSON, PDF, DOCX, or Image (via Gemini Vision when configured)."""
    safe_name = filename or "uploaded_file"
    ext = safe_name.rsplit(".", 1)[-1].lower() if "." in safe_name else ""

    if ext in ("txt", "md", "py", "js", "ts", "tsx", "jsx", "json", "csv", "log", "html", "css", "sql"):
        try:
            return file_content.decode("utf-8")
        except UnicodeDecodeError:
            return file_content.decode("latin-1", errors="replace")

    if ext == "pdf":
        try:
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(file_content))
            pages = []
            for i, page in enumerate(reader.pages):
                txt = (page.extract_text() or "").strip()
                if txt:
                    pages.append(f"--- Page {i + 1} ---\n{txt}")
            if pages:
                return "\n\n".join(pages)
            return "PDF parsed successfully, but no selectable text was found (it may be scanned)."
        except Exception as exc:
            logger.warning("PDF extraction failed for %s: %s", safe_name, exc)
            return f"PDF text extraction failed: {exc}"

    if ext == "docx":
        try:
            import docx
            doc = docx.Document(io.BytesIO(file_content))
            paragraphs = [p.text for p in doc.paragraphs if p.text.strip()]
            return "\n".join(paragraphs) if paragraphs else "DOCX parsed, but no paragraph text was found."
        except Exception as exc:
            logger.warning("DOCX extraction failed for %s: %s", safe_name, exc)
            return f"DOCX text extraction failed: {exc}"

    if ext in ("png", "jpg", "jpeg", "webp"):
        gemini = AIService.get_gemini_client()
        if gemini:
            try:
                from google import genai
                resp = gemini.models.generate_content(
                    model=settings.GEMINI_MODEL,
                    contents=[
                        genai.types.Part.from_bytes(data=file_content, mime_type=mime_type or f"image/{ext}"),
                        "Extract all readable text and summarize key technical details from this image faithfully.",
                    ],
                )
                if resp and resp.text:
                    return resp.text.strip()
            except Exception as exc:
                logger.warning("Gemini image OCR failed for %s: %s", safe_name, exc)
        return (
            f"Image '{safe_name}' uploaded ({len(file_content)} bytes), but OCR extraction is unavailable "
            "without an active vision-capable AI provider."
        )

    return f"Uploaded '{safe_name}' ({len(file_content)} bytes). Text extraction is not supported for '.{ext}' files."


@router.post("/upload", response_model=DocumentResponse)
async def upload_document(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not UsageService.can_upload(db, current_user):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Daily file upload limit exceeded. Upgrade to Orion Pro for unlimited document uploads.",
        )

    safe_name = file.filename or "untitled"
    chunks = []
    total = 0
    max_bytes = 10 * 1024 * 1024
    while True:
        chunk = await file.read(1024 * 256)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(status_code=400, detail="File size exceeds maximum limit of 10MB.")
        chunks.append(chunk)
    file_content = b"".join(chunks)

    extracted = extract_file_text(safe_name, file_content, file.content_type or "application/octet-stream")

    doc = Document(
        user_id=current_user.id,
        filename=safe_name,
        file_size=total,
        mime_type=file.content_type or "application/octet-stream",
        extracted_text=extracted,
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)

    UsageService.increment_upload(db, current_user.id)
    return doc


@router.get("", response_model=List[DocumentResponse])
@router.get("/", response_model=List[DocumentResponse], include_in_schema=False)
def get_documents(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return (
        db.query(Document)
        .filter(Document.user_id == current_user.id)
        .order_by(Document.created_at.desc())
        .all()
    )


@router.delete("/{doc_id}")
def delete_document(doc_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    doc = db.query(Document).filter(Document.id == doc_id, Document.user_id == current_user.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    db.delete(doc)
    db.commit()
    return {"status": "success", "message": "Document deleted successfully"}


@router.get("/{doc_id}/summary")
async def get_document_summary(doc_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    doc = db.query(Document).filter(Document.id == doc_id, Document.user_id == current_user.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    text = (doc.extracted_text or "").strip()
    if not text:
        return {"id": doc.id, "filename": doc.filename, "summary": "No extracted text available for this document."}

    ai_summary, provider, _ = await AIService.generate_text(
        prompt=f"Summarize the document `{doc.filename}` accurately in 4-6 bullet points:\n\n{text[:8000]}",
        system_prompt="You are a precise technical document summarizer. Only state facts present in the text.",
        timeout_seconds=20.0,
    )
    if ai_summary:
        return {"id": doc.id, "filename": doc.filename, "provider": provider, "summary": ai_summary}

    excerpt = text[:500] + ("..." if len(text) > 500 else "")
    return {"id": doc.id, "filename": doc.filename, "provider": "excerpt", "summary": excerpt}
