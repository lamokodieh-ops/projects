import { describe, it, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

type SessionUser = { id: string; email: string; name: string; role: string; status: string };
let sessionUser: SessionUser | null = null;
mock.module("next-auth", {
  namedExports: { getServerSession: async () => (sessionUser ? { user: sessionUser, expires: "" } : null) },
});

const findMany = mock.fn(async () => []);
mock.module("@/lib/prisma", { namedExports: { prisma: { user: { findMany } } } });

const staff: SessionUser = { id: "staff-1", email: "s@example.com", name: "Staff", role: "SYSTEM_USER", status: "ACTIVE" };
const admin: SessionUser = { ...staff, id: "admin-1", role: "SUPER_ADMIN" };

// next/navigation's redirect() throws an error whose digest names the target, such as "NEXT_REDIRECT;replace;/admin;307;"
function redirectsTo(path: string) {
  return (err: unknown) => {
    const digest = (err as { digest?: string }).digest ?? "";
    assert.equal(digest.split(";")[2], path);
    return true;
  };
}

describe("requirePageRole", () => {
  beforeEach(() => {
    sessionUser = null;
    findMany.mock.resetCalls();
  });

  it("sends a visitor with no session to the login page", async () => {
    const { requirePageRole } = await import("./page-auth");
    await assert.rejects(requirePageRole(["SUPER_ADMIN"]), redirectsTo("/login"));
  });

  it("sends a user without the role to the fallback page", async () => {
    sessionUser = staff;
    const { requirePageRole } = await import("./page-auth");
    await assert.rejects(requirePageRole(["SUPER_ADMIN"], "/admin"), redirectsTo("/admin"));
  });

  it("returns the user when the role matches", async () => {
    sessionUser = admin;
    const { requirePageRole } = await import("./page-auth");
    assert.equal((await requirePageRole(["SUPER_ADMIN"])).id, "admin-1");
  });
});

describe("admin user list", () => {
  it("does not load users for someone who is not a super admin", async () => {
    sessionUser = staff;
    const { default: AdminUsersPage } = await import("@/app/(app)/admin/users/page");
    await assert.rejects(AdminUsersPage(), redirectsTo("/admin"));
    assert.equal(findMany.mock.callCount(), 0);
  });
});
