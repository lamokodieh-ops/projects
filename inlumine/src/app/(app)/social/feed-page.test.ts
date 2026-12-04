import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import React from "react";

// tsx compiles JSX to React.createElement, so the page under test needs React in scope
Object.assign(globalThis, { React });

const viewer = { id: "user-1", email: "a@example.com", name: "Abena", role: "COLLEGE_MATE", status: "ACTIVE" };
mock.module("next-auth", { namedExports: { getServerSession: async () => ({ user: viewer, expires: "" }) } });

// Two posts with likes from several people. Only the first is liked by the viewer.
const likes: Record<string, string[]> = { "post-1": ["user-1", "user-2", "user-3"], "post-2": ["user-2", "user-3"] };
type LikesArg = { where?: { userId?: string } };
const findMany = mock.fn(async (args: { include: { likes: LikesArg } }) =>
  Object.entries(likes).map(([id, users]) => {
    const wanted = args.include.likes.where?.userId;
    return {
      id,
      content: "Hello",
      createdAt: new Date(0),
      author: { id: "user-9", fullName: "Kojo Asante", profilePhoto: null },
      comments: [],
      likes: users.filter((u) => !wanted || u === wanted).map((userId) => ({ id: `${id}-${userId}`, userId })),
      _count: { likes: users.length, comments: 0 },
    };
  })
);
mock.module("@/lib/prisma", { namedExports: { prisma: { socialPost: { findMany } } } });

function findAll(node: React.ReactNode, type: unknown, found: React.ReactElement[] = []) {
  if (!React.isValidElement(node)) return found;
  if (node.type === type) found.push(node);
  for (const child of React.Children.toArray((node.props as { children?: React.ReactNode }).children)) {
    findAll(child, type, found);
  }
  return found;
}

describe("feed page", () => {
  it("marks the posts the viewer liked, loading only the viewer's own likes", async () => {
    const { default: SocialPage } = await import("./page");
    const { LikeButton } = await import("@/components/like-button");
    const buttons = findAll(await SocialPage(), LikeButton).map((b) => b.props as { postId: string; initialLiked: boolean; count: number });
    assert.deepEqual(buttons, [
      { postId: "post-1", initialLiked: true, count: 3 },
      { postId: "post-2", initialLiked: false, count: 2 },
    ]);
    assert.equal(findMany.mock.calls[0].arguments[0].include.likes.where?.userId, "user-1");
  });
});
