from __future__ import annotations

from config import TOP_K
from llm_client import llm
from rag.store import MaterialStore


def retrieve_chunks(material_id: int, query: str, top_k: int = TOP_K) -> list[dict]:
    store = MaterialStore(material_id)
    _rebuild_if_model_changed(store)
    vectors = llm.embed([query])
    if not vectors:
        return []
    hits = store.search(vectors[0], top_k=top_k)
    # Serialize scores for JSON/SSE
    return [
        {
            "id": h["id"],
            "text": h["text"],
            "score": round(float(h.get("score", 0.0)), 4),
        }
        for h in hits
    ]


def _rebuild_if_model_changed(store: MaterialStore) -> None:
    """Re-embed a material whose index was built by another embedding model.

    Vectors from two models can't be compared (mock and OpenAI vectors are not even the
    same length), so switching from mock to live mode used to break every older reading.
    The chunk text is saved next to the vectors, so the index can be rebuilt in place.
    """
    model = llm.embed_model
    if store.indexed_model() == model:
        return
    texts = [chunk["text"] for chunk in store.load_chunks()]
    if texts:
        store.save(texts, llm.embed(texts), model=model)
