import { describe, it, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

type SessionUser = { id: string; email: string; name: string; role: string; status: string };
const alumnus: SessionUser = { id: "user-1", email: "a@example.com", name: "Abena", role: "COLLEGE_MATE", status: "ACTIVE" };
const admin: SessionUser = { ...alumnus, id: "admin-1", role: "SUPER_ADMIN" };
let sessionUser = alumnus;
mock.module("next-auth", { namedExports: { getServerSession: async () => ({ user: sessionUser, expires: "" }) } });

// Which profile rows the signed-in user has
let profiles: { alumniProfile: { id: string } | null; studentProfile: { id: string } | null } = {
  alumniProfile: { id: "profile-1" },
  studentProfile: null,
};
const userUpdate = mock.fn(async () => "user written");
const alumniUpdate = mock.fn(async () => "alumni profile written");
const transaction = mock.fn(async (writes: unknown[]) => Promise.all(writes));
mock.module("@/lib/prisma", {
  namedExports: {
    prisma: {
      user: { findUnique: async () => profiles, update: userUpdate },
      alumniProfile: { update: alumniUpdate },
      studentProfile: { update: mock.fn(async () => "student profile written") },
      $transaction: transaction,
    },
  },
});

async function save(body: unknown) {
  const { PATCH } = await import("./route");
  const res = await PATCH(
    new Request("http://localhost/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );
  return { status: res.status, body: await res.json() };
}

const alumniForm = {
  fullName: "Abena Serwaa",
  phone: "",
  graduationYear: 2012,
  department: "General Arts",
  currentCompany: "",
  jobTitle: "",
  location: "London",
  bio: "",
  linkedinUrl: "",
  visibility: "ALUMNI_ONLY",
};

describe("PATCH /api/profile", () => {
  beforeEach(() => {
    sessionUser = alumnus;
    profiles = { alumniProfile: { id: "profile-1" }, studentProfile: null };
    for (const fn of [userUpdate, alumniUpdate, transaction]) fn.mock.resetCalls();
  });

  it("rejects an unknown department before saving anything", async () => {
    const res = await save({ ...alumniForm, department: "Astrology" });
    assert.equal(res.status, 400);
    assert.equal(transaction.mock.callCount(), 0);
    assert.equal(userUpdate.mock.callCount(), 0);
  });

  it("saves the name and the alumni profile together", async () => {
    const res = await save(alumniForm);
    assert.equal(res.status, 200);
    assert.equal(transaction.mock.callCount(), 1);
    assert.deepEqual(await transaction.mock.calls[0].result, ["user written", "alumni profile written"]);
  });

  it("saves the name and phone of an admin, who has no profile to fill in", async () => {
    sessionUser = admin;
    profiles = { alumniProfile: null, studentProfile: null };
    const res = await save({ fullName: "Kofi Mensah", phone: "+233 24 000 0001" });
    assert.equal(res.status, 200);
    assert.deepEqual(await transaction.mock.calls[0].result, ["user written"]);
  });

  it("only accepts a web address for LinkedIn", async () => {
    const res = await save({ ...alumniForm, linkedinUrl: "javascript:alert(1)" });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /LinkedIn/);
    assert.equal(transaction.mock.callCount(), 0);
    assert.equal((await save({ ...alumniForm, linkedinUrl: "https://www.linkedin.com/in/abena" })).status, 200);
  });
});
