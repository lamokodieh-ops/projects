import { describe, it, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

// Input the routes should refuse before it reaches the database

const alumnus = { id: "user-1", email: "a@example.com", name: "Abena", role: "COLLEGE_MATE", status: "ACTIVE" };
mock.module("next-auth", { namedExports: { getServerSession: async () => ({ user: alumnus, expires: "" }) } });

const created = mock.fn(async () => ({ id: "row-1" }));
mock.module("@/lib/prisma", {
  namedExports: {
    prisma: {
      opportunity: { create: created },
      socialPost: { create: created },
      user: { findUnique: mock.fn(async () => null), update: created },
    },
  },
});

function send(method: string, body: unknown) {
  return new Request("http://localhost/api", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

const opportunity = {
  type: "INTERNSHIP",
  title: "Example internship",
  description: "A made-up role for a test.",
  company: "Example Co.",
  location: "Accra",
  department: "",
};

describe("input limits", () => {
  beforeEach(() => created.mock.resetCalls());

  it("posts an opportunity open to every department", async () => {
    const { POST } = await import("./opportunities/route");
    assert.equal((await POST(send("POST", opportunity))).status, 201);
  });

  it("refuses an opportunity with an unknown department or an overlong company", async () => {
    const { POST } = await import("./opportunities/route");
    assert.equal((await POST(send("POST", { ...opportunity, department: "Astrology" }))).status, 400);
    assert.equal((await POST(send("POST", { ...opportunity, company: "x".repeat(201) }))).status, 400);
    assert.equal(created.mock.callCount(), 0);
  });

  it("refuses a post that is only spaces", async () => {
    const { POST } = await import("./social/route");
    assert.equal((await POST(send("POST", { content: "   \n  " }))).status, 400);
    assert.equal(created.mock.callCount(), 0);
  });

  it("refuses a new password longer than register allows", async () => {
    const { PATCH } = await import("./profile/password/route");
    assert.equal((await PATCH(send("PATCH", { current: "Alumni123!", next: "x".repeat(101) }))).status, 400);
  });
});
