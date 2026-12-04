import { describe, it, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

const admin = { id: "admin-1", email: "admin@example.com", name: "Admin", role: "SUPER_ADMIN", status: "ACTIVE" };
mock.module("next-auth", { namedExports: { getServerSession: async () => ({ user: admin, expires: "" }) } });

let target: { id: string } | null = null;
const findUnique = mock.fn(async () => target);
const update = mock.fn(async () => ({}));
const created = mock.fn(async () => ({}));
mock.module("@/lib/prisma", {
  namedExports: {
    prisma: {
      user: { findUnique, update },
      alumniProfile: { updateMany: mock.fn(async () => ({ count: 1 })) },
      notification: { create: created },
      auditLog: { create: created },
    },
  },
});

async function patch(id: string, body: unknown) {
  const { PATCH } = await import("./route");
  const req = new Request(`http://localhost/api/admin/users/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const res = await PATCH(req, { params: Promise.resolve({ id }) });
  return { status: res.status, body: await res.json() };
}

describe("PATCH /api/admin/users/[id]", () => {
  beforeEach(() => {
    target = { id: "user-2" };
    findUnique.mock.resetCalls();
    update.mock.resetCalls();
    update.mock.mockImplementation(async () => ({}));
  });

  it("will not let an admin suspend their own account", async () => {
    target = { id: "admin-1" };
    const res = await patch("admin-1", { status: "SUSPENDED" });
    assert.equal(res.status, 403);
    assert.equal(typeof res.body.error, "string");
    assert.equal(update.mock.callCount(), 0);
  });

  it("will not let an admin change their own role", async () => {
    target = { id: "admin-1" };
    const res = await patch("admin-1", { role: "STUDENT" });
    assert.equal(res.status, 403);
    assert.equal(update.mock.callCount(), 0);
  });

  it("returns 404 for a user that does not exist", async () => {
    target = null;
    const res = await patch("missing", { status: "SUSPENDED" });
    assert.equal(res.status, 404);
    assert.equal(update.mock.callCount(), 0);
  });

  it("suspends another user", async () => {
    const res = await patch("user-2", { status: "SUSPENDED" });
    assert.equal(res.status, 200);
    assert.equal(update.mock.callCount(), 1);
  });

  it("logs a database failure and answers with a 500", async () => {
    update.mock.mockImplementation(async () => {
      throw new Error("database is locked");
    });
    const logged = mock.method(console, "error", () => {});
    const res = await patch("user-2", { status: "SUSPENDED" });
    logged.mock.restore();
    assert.equal(res.status, 500);
    assert.equal(typeof res.body.error, "string");
    assert.equal(logged.mock.callCount(), 1);
  });
});
