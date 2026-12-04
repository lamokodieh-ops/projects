import { describe, it, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { NextAuthOptions } from "next-auth";

// The database row the token is checked against. null means the account is gone.
let account: { role: string; status: string } | null = null;
const findUnique = mock.fn(async () => account);
mock.module("@/lib/prisma", { namedExports: { prisma: { user: { findUnique } } } });

type JwtParams = Parameters<NonNullable<NonNullable<NextAuthOptions["callbacks"]>["jwt"]>>[0];

// NextAuth only passes `user` at sign-in, so it is optional here even though its type says otherwise
async function runJwt(params: Omit<JwtParams, "user" | "account"> & { user?: JwtParams["user"] }) {
  const { authOptions } = await import("./auth");
  const jwt = authOptions.callbacks?.jwt;
  assert.ok(jwt, "authOptions defines a jwt callback");
  return jwt({ account: null, ...params } as JwtParams);
}

const signedInAsAlumnus = { id: "user-1", role: "COLLEGE_MATE", status: "ACTIVE" };

describe("jwt callback", () => {
  beforeEach(() => {
    findUnique.mock.resetCalls();
    account = { role: "COLLEGE_MATE", status: "ACTIVE" };
  });

  it("copies the role and status from the user at sign-in", async () => {
    const token = await runJwt({
      token: { id: "", role: "", status: "" },
      user: { id: "user-1", email: "a@example.com", name: "A", role: "COLLEGE_MATE", status: "ACTIVE" },
    });
    assert.deepEqual(
      { id: token.id, role: token.role, status: token.status },
      { id: "user-1", role: "COLLEGE_MATE", status: "ACTIVE" }
    );
    assert.equal(findUnique.mock.callCount(), 0);
  });

  it("picks up a role change on the next request", async () => {
    account = { role: "STUDENT", status: "ACTIVE" };
    const token = await runJwt({ token: { ...signedInAsAlumnus } });
    assert.equal(token.role, "STUDENT");
  });

  it("ends the session of an account that was suspended after sign-in", async () => {
    account = { role: "COLLEGE_MATE", status: "SUSPENDED" };
    await assert.rejects(runJwt({ token: { ...signedInAsAlumnus } }));
  });

  it("ends the session of an account that no longer exists", async () => {
    account = null;
    await assert.rejects(runJwt({ token: { ...signedInAsAlumnus } }));
  });
});
