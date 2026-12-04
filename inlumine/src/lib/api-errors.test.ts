import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { errorResponse } from "./api-errors";

describe("errorResponse", () => {
  it("answers input that fails the schema with a 400", async () => {
    const parsed = z.object({ title: z.string() }).safeParse({});
    assert.equal(parsed.success, false);
    const res = errorResponse(parsed.error, "Could not save.");
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: "Invalid input." });
  });

  it("answers a body that is not JSON with a 400", async () => {
    const res = errorResponse(new SyntaxError("Unexpected token"), "Could not save.");
    assert.equal(res.status, 400);
  });

  it("logs anything else and answers with a plain 500", async () => {
    const logged = mock.method(console, "error", () => {});
    const res = errorResponse(new Error("connection refused at 10.0.0.5"), "Could not save.");
    logged.mock.restore();
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: "Could not save." });
    assert.equal(logged.mock.callCount(), 1);
  });
});
