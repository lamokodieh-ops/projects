from __future__ import annotations

import os
from pathlib import Path

from flask import Blueprint, current_app, jsonify, request

from config import MAX_UPLOAD_BYTES, UPLOAD_DIR, ensure_dirs, upload_too_large
from db import create_material, get_material, list_generations, list_materials
from llm_client import llm
from rag.ingest import chunk_text, extract_text_from_pdf, normalize_text
from rag.store import MaterialStore
from routes.inputs import json_object, text_field

materials_bp = Blueprint("materials", __name__)

# Plain-text notes. Anything else that is not a PDF would be read as junk text.
TEXT_SUFFIXES = {".txt", ".md"}


@materials_bp.get("/api/materials")
def api_list_materials():
    return jsonify({"materials": list_materials(), **llm.status()})


@materials_bp.get("/api/materials/<int:material_id>")
def api_get_material(material_id: int):
    material = get_material(material_id)
    if not material:
        return jsonify({"error": "Material not found"}), 404
    return jsonify(
        {
            "material": material,
            "generations": list_generations(material_id),
            **llm.status(),
        }
    )


@materials_bp.post("/api/materials")
def api_create_material():
    ensure_dirs()
    title = None
    text = None
    source_type = "text"
    filename = None
    raw = None

    if request.content_type and "multipart/form-data" in request.content_type:
        file = request.files.get("file")
        title = (request.form.get("title") or "").strip() or None
        if file and file.filename:
            filename = Path(file.filename).name
            suffix = Path(filename).suffix.lower()
            if suffix != ".pdf" and suffix not in TEXT_SUFFIXES:
                return jsonify({"error": "Upload a PDF, .txt or .md file, or paste the text."}), 400
            raw = file.read()
            if upload_too_large(len(raw)):
                return jsonify({"error": f"File too large (max {MAX_UPLOAD_BYTES // (1024 * 1024)}MB)."}), 413
            if suffix == ".pdf":
                source_type = "pdf"
                try:
                    text = extract_text_from_pdf(raw)
                except Exception:  # noqa: BLE001 - pypdf raises many error types for broken or locked files
                    current_app.logger.warning("Could not read an uploaded PDF", exc_info=True)
                    return jsonify({"error": "Could not read this PDF. Try another file or paste the text."}), 400
            else:
                source_type = "text"
                text = raw.decode("utf-8", errors="ignore")
            if not title:
                title = Path(filename).stem.replace("_", " ").strip() or "Uploaded material"
        else:
            pasted = (request.form.get("text") or "").strip()
            if pasted:
                text = pasted
                title = title or (request.form.get("title") or "Pasted notes").strip()
    else:
        data = json_object()
        text = text_field(data, "text")
        title = text_field(data, "title")
        if text is None or title is None:
            return jsonify({"error": "title and text must be text."}), 400
        title = title or "Pasted notes"
        source_type = "text"

    text = normalize_text(text or "")
    if not text:
        return jsonify({"error": "No text extracted. Upload a PDF/TXT or paste content."}), 400
    if not title:
        title = "Untitled material"

    chunks = chunk_text(text)
    if not chunks:
        return jsonify({"error": "Could not chunk material."}), 400

    # Embed before saving the row, so a failed call to the embedding provider
    # doesn't leave a material in the library that has no index behind it.
    try:
        vectors = llm.embed(chunks)
    except Exception:  # noqa: BLE001 - providers fail in many ways (network, auth, rate limits)
        current_app.logger.exception("Embedding failed for a new material (%d chunks)", len(chunks))
        return jsonify({"error": "Could not index this material. Try again."}), 502

    if raw is not None:
        filename = _keep_upload(raw, filename)

    material = create_material(
        title=title,
        source_type=source_type,
        filename=filename,
        char_count=len(text),
        chunk_count=len(chunks),
    )
    MaterialStore(material["id"]).save(chunks, vectors, model=llm.embed_model)

    # update chunk_count already set; return with llm status
    return jsonify({"material": material, **llm.status()}), 201


def _keep_upload(raw: bytes, filename: str) -> str:
    """Save a copy of the uploaded file without overwriting an earlier one. Returns the stored name."""
    dest = UPLOAD_DIR / filename
    stem, ext = dest.stem, dest.suffix
    i = 1
    while dest.exists():
        dest = UPLOAD_DIR / f"{stem}_{i}{ext}"
        i += 1
    dest.write_bytes(raw)
    return dest.name