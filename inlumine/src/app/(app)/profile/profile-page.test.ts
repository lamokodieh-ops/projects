import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import React from "react";

// tsx compiles JSX to React.createElement, so the page under test needs React in scope
Object.assign(globalThis, { React });

const signedIn = { id: "user-1", email: "kwabena@example.com", name: "Kwabena Owusu", role: "COLLEGE_MATE", status: "ACTIVE" };
mock.module("next-auth", { namedExports: { getServerSession: async () => ({ user: signedIn, expires: "" }) } });

// The full database row, including the fields the profile form must never see
const row: Record<string, unknown> = {
  id: "user-1",
  fullName: "Kwabena Owusu",
  email: "kwabena@example.com",
  passwordHash: "$2a$12$not-a-real-hash",
  role: "COLLEGE_MATE",
  status: "ACTIVE",
  phone: null,
  profilePhoto: null,
  createdAt: new Date(0),
  lastLoginAt: null,
  alumniProfile: {
    id: "profile-1",
    userId: "user-1",
    graduationYear: 2014,
    department: "General Science",
    degree: null,
    currentCompany: null,
    jobTitle: null,
    industry: null,
    location: null,
    bio: null,
    linkedinUrl: null,
    isVerified: true,
    visibility: "ALUMNI_ONLY",
  },
  studentProfile: null,
};

type Select = { [key: string]: boolean | { select: Select } };

// Answers like Prisma: a select returns only the chosen fields, an include returns the whole row
function pick(source: Record<string, unknown>, select: Select): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(select)
      .filter(([, chosen]) => chosen)
      .map(([key, chosen]) => {
        const value = source[key];
        if (typeof chosen === "object" && value) return [key, pick(value as Record<string, unknown>, chosen.select)];
        return [key, value];
      })
  );
}

mock.module("@/lib/prisma", {
  namedExports: {
    prisma: {
      user: { findUnique: async (args: { select?: Select }) => (args.select ? pick(row, args.select) : { ...row }) },
    },
  },
});

function findElement(node: React.ReactNode, type: unknown): React.ReactElement | null {
  if (!React.isValidElement(node)) return null;
  if (node.type === type) return node;
  for (const child of React.Children.toArray((node.props as { children?: React.ReactNode }).children)) {
    const found = findElement(child, type);
    if (found) return found;
  }
  return null;
}

describe("profile page", () => {
  it("gives the profile form only the fields it shows", async () => {
    const { default: ProfilePage } = await import("./page");
    const { ProfileForm } = await import("@/components/profile-form");
    const form = findElement(await ProfilePage(), ProfileForm);
    assert.ok(form, "the page renders the profile form");

    const { user } = form.props as { user: Record<string, unknown> };
    assert.equal("passwordHash" in user, false);
    assert.equal("status" in user, false);
    assert.equal(user.email, "kwabena@example.com");
    assert.equal((user.alumniProfile as Record<string, unknown>).visibility, "ALUMNI_ONLY");
  });
});
