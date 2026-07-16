from __future__ import annotations

import hashlib
import io
import re
import uuid
import zipfile
from dataclasses import dataclass
from pathlib import Path
from xml.etree import ElementTree

from app.project_models import TaskAttachment


MAX_ATTACHMENT_SIZE = 20 * 1024 * 1024
MAX_ATTACHMENTS = 5
ALLOWED_EXTENSIONS = {".txt", ".md", ".pdf", ".docx"}


@dataclass(frozen=True)
class ProcessedAttachment:
    attachment: TaskAttachment
    content: bytes
    extracted_text: str


def process_attachment(original_name: str, content: bytes) -> ProcessedAttachment:
    safe_original = Path(original_name).name
    extension = Path(safe_original).suffix.lower()
    if extension not in ALLOWED_EXTENSIONS:
        raise ValueError("Supported attachment types are .txt, .md, .pdf, and .docx")
    if not content:
        raise ValueError("Attachment is empty")
    if len(content) > MAX_ATTACHMENT_SIZE:
        raise ValueError("Each attachment must be 20 MB or smaller")
    media_type, extracted = extract_text(extension, content)
    attachment_id = f"attachment-{uuid.uuid4().hex[:12]}"
    attachment = TaskAttachment(
        id=attachment_id,
        original_name=safe_original,
        stored_name=f"db:{attachment_id}{extension}",
        media_type=media_type,
        size=len(content),
        sha256=hashlib.sha256(content).hexdigest(),
        extracted_text_path=f"db:{attachment_id}:text",
    )
    return ProcessedAttachment(attachment=attachment, content=content, extracted_text=extracted)


def extract_text(extension: str, content: bytes) -> tuple[str, str]:
    if extension in {".txt", ".md"}:
        if b"\x00" in content[:4096]:
            raise ValueError("Text attachment content does not match its extension")
        try:
            extracted = content.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise ValueError("Text attachments must use UTF-8 encoding") from exc
        return ("text/markdown" if extension == ".md" else "text/plain"), extracted
    if extension == ".pdf":
        if not content.startswith(b"%PDF-"):
            raise ValueError("PDF attachment content does not match its extension")
        try:
            from pypdf import PdfReader

            reader = PdfReader(io.BytesIO(content))
            extracted = "\n".join(page.extract_text() or "" for page in reader.pages)
        except Exception as exc:
            raise ValueError("PDF text extraction failed") from exc
        if not extracted.strip():
            raise ValueError("PDF contains no extractable text")
        return "application/pdf", extracted
    if not content.startswith(b"PK"):
        raise ValueError("DOCX attachment content does not match its extension")
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            if "[Content_Types].xml" not in archive.namelist() or "word/document.xml" not in archive.namelist():
                raise ValueError("File is not a valid DOCX document")
            root = ElementTree.fromstring(archive.read("word/document.xml"))
            extracted = "\n".join(node.text or "" for node in root.iter() if node.tag.endswith("}t"))
    except (zipfile.BadZipFile, ElementTree.ParseError) as exc:
        raise ValueError("DOCX text extraction failed") from exc
    if not extracted.strip():
        raise ValueError("DOCX contains no extractable text")
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document", re.sub(r"\n{3,}", "\n\n", extracted)
