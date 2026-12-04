import { describe, it, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";
import React from "react";

// tsx compiles JSX to React.createElement, so the pages under test need React in scope
Object.assign(globalThis, { React });

type Viewer = { id: string; email: string; name: string; role: string; status: string };
let viewer: Viewer | null = null;
mock.module("next-auth", {
  namedExports: { getServerSession: async () => (viewer ? { user: viewer, expires: "" } : null) },
});

// Sample alumni, one per visibility setting
const profiles = [
  { id: "p-public", userId: "u-public", visibility: "PUBLIC" },
  { id: "p-alumni", userId: "u-alumni", visibility: "ALUMNI_ONLY" },
  { id: "p-connections", userId: "u-connections", visibility: "CONNECTIONS_ONLY" },
  { id: "p-private", userId: "u-private", visibility: "PRIVATE" },
].map((p) => ({
  ...p,
  graduationYear: 2014,
  department: "General Science",
  jobTitle: null,
  currentCompany: null,
  location: null,
  bio: null,
  industry: null,
  degree: null,
  linkedinUrl: null,
  isVerified: true,
  user: { id: p.userId, fullName: `Owner of ${p.id}`, profilePhoto: null },
}));

type Connection = { requesterId: string; recipientId: string; status: "PENDING" | "ACCEPTED" | "DECLINED" };
let connections: Connection[] = [];

// Just enough of Prisma's where syntax to evaluate the filters these pages build
type Where = Record<string, unknown>;
function matches(row: Record<string, unknown>, where: Where): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === "OR") return (cond as Where[]).some((w) => matches(row, w));
    if (key === "AND") return (cond as Where[]).every((w) => matches(row, w));
    if (cond && typeof cond === "object" && "in" in cond) return (cond as { in: unknown[] }).in.includes(row[key]);
    if (cond && typeof cond === "object") return Object.keys(cond).length === 0 || assert.fail(`unsupported filter on ${key}`);
    return row[key] === cond;
  });
}

const findFirst = mock.fn(async ({ where }: { where: Where }) => profiles.find((p) => matches(p, where)) ?? null);
const findMany = mock.fn(async ({ where }: { where: Where }) => profiles.filter((p) => matches(p, where)));
mock.module("@/lib/prisma", {
  namedExports: {
    prisma: {
      alumniProfile: { findFirst, findMany },
      connection: {
        findMany: async ({ where }: { where: Where }) => connections.filter((c) => matches(c, where)),
        findFirst: async () => null,
      },
    },
  },
});

const student: Viewer = { id: "u-student", email: "s@example.com", name: "Student", role: "STUDENT", status: "ACTIVE" };
const alumnus: Viewer = { ...student, id: "u-alumnus", role: "COLLEGE_MATE" };
const staff: Viewer = { ...student, id: "u-staff", role: "SYSTEM_USER" };

async function canOpen(profileOwnerId: string) {
  const { default: ProfilePage } = await import("./[id]/page");
  try {
    await ProfilePage({ params: Promise.resolve({ id: profileOwnerId }) });
    return true;
  } catch (err) {
    if ((err as { digest?: string }).digest?.includes("404")) return false;
    throw err;
  }
}

async function listed() {
  const { default: DirectoryPage } = await import("./page");
  findMany.mock.resetCalls();
  await DirectoryPage({ searchParams: Promise.resolve({}) });
  const { where } = findMany.mock.calls[0].arguments[0];
  return profiles.filter((p) => matches(p, where)).map((p) => p.visibility);
}

describe("alumni profile page", () => {
  beforeEach(() => {
    connections = [];
  });

  it("hides private and connections-only profiles from a student", async () => {
    viewer = student;
    assert.equal(await canOpen("u-public"), true);
    assert.equal(await canOpen("u-private"), false);
    assert.equal(await canOpen("u-connections"), false);
  });

  it("shows a connections-only profile to a connection and no one else", async () => {
    viewer = alumnus;
    assert.equal(await canOpen("u-connections"), false);
    connections = [{ requesterId: "u-alumnus", recipientId: "u-connections", status: "DECLINED" }];
    assert.equal(await canOpen("u-connections"), false);
    connections = [{ requesterId: "u-connections", recipientId: "u-alumnus", status: "ACCEPTED" }];
    assert.equal(await canOpen("u-connections"), true);
  });

  it("shows a connections-only profile to someone it asked to connect with", async () => {
    viewer = alumnus;
    connections = [{ requesterId: "u-connections", recipientId: "u-alumnus", status: "PENDING" }];
    assert.equal(await canOpen("u-connections"), true);
    viewer = { ...alumnus, id: "u-other" };
    connections = [{ requesterId: "u-other", recipientId: "u-connections", status: "PENDING" }];
    assert.equal(await canOpen("u-connections"), false);
  });

  it("shows owners their own private profile", async () => {
    viewer = { ...alumnus, id: "u-private" };
    assert.equal(await canOpen("u-private"), true);
  });

  it("shows admins every profile", async () => {
    viewer = staff;
    assert.equal(await canOpen("u-private"), true);
  });
});

describe("directory list", () => {
  beforeEach(() => {
    connections = [];
  });

  it("lists the same profiles the profile page would show", async () => {
    viewer = alumnus;
    connections = [{ requesterId: "u-alumnus", recipientId: "u-connections", status: "ACCEPTED" }];
    assert.deepEqual(await listed(), ["PUBLIC", "ALUMNI_ONLY", "CONNECTIONS_ONLY"]);
  });

  it("shows nothing without a session", async () => {
    viewer = null;
    await assert.rejects(listed());
    assert.equal(findMany.mock.callCount(), 0);
  });
});
