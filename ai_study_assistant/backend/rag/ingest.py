from __future__ import annotations

import re
from io import BytesIO

from config import CHUNK_OVERLAP, CHUNK_SIZE

# Where a chunk may end, best first: a paragraph, a sentence, a line, a word.
# Each pattern matches the end of the text to keep, just before the whitespace.
_CHUNK_ENDS = (
    re.compile(r"\S(?=\n\n)"),
    re.compile(r"[.!?][\"')\]]*(?=\s)"),
    re.compile(r"\S(?=\n)"),
    re.compile(r"\S(?=\s)"),
)
# Where the overlap may start, best first: after a sentence, else after any space.
_CHUNK_STARTS = (
    re.compile(r"[.!?][\"')\]]*\s+"),
    re.compile(r"\s+"),
)


def extract_text_from_pdf(data: bytes) -> str:
    # Imported here so the chunker can be used (and tested) without pypdf installed
    from pypdf import PdfReader

    reader = PdfReader(BytesIO(data))
    parts = []
    for page in reader.pages:
        text = page.extract_text() or ""
        parts.append(text)
    return "\n\n".join(parts).strip()


def normalize_text(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def chunk_text(text: str, chunk_size: int = CHUNK_SIZE, overlap: int = CHUNK_OVERLAP) -> list[str]:
    text = normalize_text(text)
    if not text:
        return []
    if len(text) <= chunk_size:
        return [text]

    chunks: list[str] = []
    start = 0
    n = len(text)
    while start < n:
        end = min(start + chunk_size, n)
        if end < n:
            end = start + _cut_point(text[start:end], chunk_size)
        chunk = text[start:end].strip()
        if chunk:
            chunks.append(chunk)
        if end >= n:
            break
        start = max(_overlap_start(text, end, overlap), start + 1)
    return chunks


def _cut_point(window: str, chunk_size: int) -> int:
    """How much of the window to keep: up to its last paragraph, sentence, line or word end.

    A boundary only counts past 40% of the window, so chunks don't come out tiny.
    With no such boundary (one very long word), the whole window is kept.
    """
    floor = chunk_size * 0.4
    for pattern in _CHUNK_ENDS:
        cut = max((match.end() for match in pattern.finditer(window)), default=0)
        if cut > floor:
            return cut
    return len(window)


def _overlap_start(text: str, end: int, overlap: int) -> int:
    """Start the next chunk inside the last `overlap` characters, on a sentence or word.

    Starting exactly `overlap` characters back used to cut words in half, and those
    passages are what the margin shows next to an answer.
    """
    low = max(0, end - overlap)
    window = text[low:end]
    for pattern in _CHUNK_STARTS:
        match = pattern.search(window)
        if match and match.end() < len(window):
            return low + match.end()
    return end
