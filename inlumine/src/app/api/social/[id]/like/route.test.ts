import { describe, it, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

const alumnus = { id: "user-1", email: "a@example.com", name: "Abena", role: "COLLEGE_MATE", status: "ACTIVE" };
mock.module("next-auth", { namedExports: { getServerSession: async () => ({ user: alumnus, expires: "" }) } });

let postExists = true;
let alreadyLiked = false;
const deleteMany = mock.fn(async () => ({ count: alreadyLiked ? 1 : 0 }));
const upsert = mock.fn(async () => ({ id: "like-1" }));
const create = mock.fn(async () => ({ id: "like-1" }));
mock.module("@/lib/prisma", {
  namedExports: {
    prisma: {
      socialPost: { findUnique: async () => (postExists ? { id: "post-1" } : null) },
      postLike: {
        findUnique: async () => (alreadyLiked ? { id: "like-1" } : null),
        delete: async () => ({ id: "like-1" }),
        deleteMany,
        upsert,
        create,
        count: async () => 4,
      },
    },
  },
});

async function like(postId: string) {
  const { POST } = await import("./route");
  const res = await POST(new Request(`http://localhost/api/social/${postId}/like`, { method: "POST" }), {
    params: Promise.resolve({ id: postId }),
  });
  return { status: res.status, body: await res.json() };
}

describe("POST /api/social/[id]/like", () => {
  beforeEach(() => {
    postExists = true;
    alreadyLiked = false;
    for (const fn of [deleteMany, upsert, create]) fn.mock.resetCalls();
    upsert.mock.mockImplementation(async () => ({ id: "like-1" }));
  });

  it("returns 404 for a post that does not exist", async () => {
    postExists = false;
    const res = await like("missing");
    assert.equal(res.status, 404);
    assert.equal(upsert.mock.callCount() + create.mock.callCount(), 0);
  });

  it("likes a post with an upsert, so a second click in flight can't hit the unique index", async () => {
    const res = await like("post-1");
    assert.deepEqual(res.body, { liked: true, count: 4 });
    assert.equal(upsert.mock.callCount(), 1);
    assert.equal(create.mock.callCount(), 0);
  });

  it("unlikes a post the user already liked", async () => {
    alreadyLiked = true;
    const res = await like("post-1");
    assert.deepEqual(res.body, { liked: false, count: 4 });
    assert.equal(upsert.mock.callCount(), 0);
  });

  it("logs a database failure and answers with a 500", async () => {
    upsert.mock.mockImplementation(async () => {
      throw new Error("database is locked");
    });
    const logged = mock.method(console, "error", () => {});
    const res = await like("post-1");
    logged.mock.restore();
    assert.equal(res.status, 500);
    assert.equal(logged.mock.callCount(), 1);
  });
});
