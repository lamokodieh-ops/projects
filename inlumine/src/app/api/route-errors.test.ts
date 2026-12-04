import { describe, it, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

// How the JSON routes answer bad input, missing records and database failures

const alumnus = { id: "user-1", email: "a@example.com", name: "Abena", role: "COLLEGE_MATE", status: "ACTIVE" };
const staff = { ...alumnus, id: "staff-1", role: "SYSTEM_USER" };
let sessionUser = alumnus;
mock.module("next-auth", { namedExports: { getServerSession: async () => ({ user: sessionUser, expires: "" }) } });

const db = {
  user: { findFirst: mock.fn(async (): Promise<object | null> => ({ id: "user-2" })) },
  connection: {
    findFirst: mock.fn(async (): Promise<object | null> => null),
    create: mock.fn(async () => ({ id: "conn-1" })),
  },
  notification: { create: mock.fn(async () => ({})) },
  opportunity: {
    findUnique: mock.fn(async (): Promise<object | null> => ({ id: "opp-1" })),
    update: mock.fn(async () => ({ id: "opp-1", status: "APPROVED" })),
  },
  socialPost: { create: mock.fn(async () => ({ id: "post-1" })) },
  auditLog: { create: mock.fn(async (_args: { data: { action: string; targetId?: string } }) => ({})) },
};
mock.module("@/lib/prisma", { namedExports: { prisma: db } });

function jsonRequest(body: string) {
  return new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json" }, body });
}

async function failingDatabase<T>(run: () => Promise<T>) {
  const logged = mock.method(console, "error", () => {});
  try {
    return { result: await run(), logged: logged.mock.callCount() };
  } finally {
    logged.mock.restore();
  }
}

describe("POST /api/connections", () => {
  beforeEach(() => {
    sessionUser = alumnus;
    db.user.findFirst.mock.mockImplementation(async () => ({ id: "user-2" }));
    db.connection.create.mock.resetCalls();
  });

  it("returns 400 for a body that is not JSON", async () => {
    const { POST } = await import("./connections/route");
    assert.equal((await POST(jsonRequest("{not json"))).status, 400);
  });

  it("returns 404 when the person asked is not an alumnus", async () => {
    db.user.findFirst.mock.mockImplementation(async () => null);
    const { POST } = await import("./connections/route");
    const res = await POST(jsonRequest(JSON.stringify({ recipientId: "staff-1" })));
    assert.equal(res.status, 404);
    assert.equal(db.connection.create.mock.callCount(), 0);
  });

  it("sends the request to an alumnus", async () => {
    const { POST } = await import("./connections/route");
    const res = await POST(jsonRequest(JSON.stringify({ recipientId: "user-2" })));
    assert.equal(res.status, 201);
  });
});

describe("PATCH /api/opportunities/[id]", () => {
  beforeEach(() => {
    sessionUser = staff;
    db.opportunity.findUnique.mock.mockImplementation(async () => ({ id: "opp-1" }));
    db.opportunity.update.mock.mockImplementation(async () => ({ id: "opp-1", status: "APPROVED" }));
  });

  async function moderate(id: string, body: unknown) {
    const { PATCH } = await import("./opportunities/[id]/route");
    return PATCH(jsonRequest(JSON.stringify(body)), { params: Promise.resolve({ id }) });
  }

  it("returns 404 for an opportunity that does not exist", async () => {
    db.opportunity.findUnique.mock.mockImplementation(async () => null);
    assert.equal((await moderate("missing", { action: "approve" })).status, 404);
  });

  it("returns 400 for an unknown action", async () => {
    assert.equal((await moderate("opp-1", { action: "delete" })).status, 400);
  });

  it("records approvals and closures in the audit log", async () => {
    db.auditLog.create.mock.resetCalls();
    assert.equal((await moderate("opp-1", { action: "approve" })).status, 200);
    assert.equal((await moderate("opp-1", { action: "close" })).status, 200);
    const logged = db.auditLog.create.mock.calls.map((c) => [c.arguments[0].data.action, c.arguments[0].data.targetId]);
    assert.deepEqual(logged, [
      ["APPROVE_OPPORTUNITY", "opp-1"],
      ["CLOSE_OPPORTUNITY", "opp-1"],
    ]);
  });

  it("logs a database failure and answers with a 500", async () => {
    db.opportunity.update.mock.mockImplementation(async () => {
      throw new Error("database is locked");
    });
    const { result, logged } = await failingDatabase(() => moderate("opp-1", { action: "approve" }));
    assert.equal(result.status, 500);
    assert.equal(logged, 1);
  });
});

describe("POST /api/social", () => {
  beforeEach(() => {
    sessionUser = alumnus;
  });

  it("logs a database failure and answers with a 500, not Invalid input", async () => {
    db.socialPost.create.mock.mockImplementation(async () => {
      throw new Error("database is locked");
    });
    const { POST } = await import("./social/route");
    const { result, logged } = await failingDatabase(() => POST(jsonRequest(JSON.stringify({ content: "Hello" }))));
    assert.equal(result.status, 500);
    assert.notEqual((await result.json()).error, "Invalid input.");
    assert.equal(logged, 1);
  });
});
