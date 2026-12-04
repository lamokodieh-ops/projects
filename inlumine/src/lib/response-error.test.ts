import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { responseError } from "./response-error";

describe("responseError", () => {
  it("uses the error the API sent", async () => {
    const res = Response.json({ error: "Invalid department." }, { status: 400 });
    assert.equal(await responseError(res, "Fallback"), "Invalid department.");
  });

  it("falls back when the reply is not JSON", async () => {
    const res = new Response("<h1>Bad gateway</h1>", { status: 502 });
    assert.equal(await responseError(res, "Fallback"), "Fallback");
  });

  it("falls back when the JSON has no error message", async () => {
    const res = Response.json({ ok: false }, { status: 500 });
    assert.equal(await responseError(res, "Fallback"), "Fallback");
  });
});
