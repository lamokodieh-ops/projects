"""Tests for the retrieval side: embedding batches, chunking and prompts."""

import importlib.util
import unittest
from types import SimpleNamespace
from unittest import mock

from config import CHUNK_SIZE

HAVE_NUMPY = importlib.util.find_spec("numpy") is not None


@unittest.skipUnless(HAVE_NUMPY, "needs numpy")
class OpenAIEmbeddingBatchTests(unittest.TestCase):
    def test_batches_stay_inside_openai_request_limits(self):
        from llm_client import OPENAI_EMBED_BATCH

        # OpenAI takes at most 2048 inputs and 300,000 tokens per request.
        # Worst case is one token per character.
        self.assertLessEqual(OPENAI_EMBED_BATCH, 2048)
        self.assertLessEqual(OPENAI_EMBED_BATCH * CHUNK_SIZE, 300_000)

    def test_large_materials_are_embedded_in_batches_in_order(self):
        from llm_client import OPENAI_EMBED_BATCH, llm

        sizes = []

        def create(model, input):
            sizes.append(len(input))
            return SimpleNamespace(data=[SimpleNamespace(embedding=[float(text.split()[1])]) for text in input])

        fake_client = SimpleNamespace(embeddings=SimpleNamespace(create=create))
        texts = [f"chunk {i}" for i in range(2 * OPENAI_EMBED_BATCH + 7)]
        with mock.patch.object(llm, "embed_provider", "openai"), mock.patch.object(llm, "_openai", fake_client):
            vectors = llm.embed(texts)
        self.assertEqual(sizes, [OPENAI_EMBED_BATCH, OPENAI_EMBED_BATCH, 7])
        self.assertEqual(vectors, [[float(i)] for i in range(len(texts))])


if __name__ == "__main__":
    unittest.main()
