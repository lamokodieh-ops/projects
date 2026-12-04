import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/api-auth";
import { errorResponse } from "@/lib/api-errors";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error, user } = await requirePermission("socialFeed");
  if (error || !user) return error!;

  const { id: postId } = await params;

  try {
    const post = await prisma.socialPost.findUnique({ where: { id: postId }, select: { id: true } });
    if (!post) {
      return NextResponse.json({ error: "Post not found." }, { status: 404 });
    }

    // Toggle without a read first. Deleting tells us whether there was a like, and the upsert
    // can't trip the unique index if a second click arrives before the first one finishes.
    const removed = await prisma.postLike.deleteMany({ where: { postId, userId: user.id } });
    const liked = removed.count === 0;
    if (liked) {
      await prisma.postLike.upsert({
        where: { postId_userId: { postId, userId: user.id } },
        create: { postId, userId: user.id },
        update: {},
      });
    }

    const count = await prisma.postLike.count({ where: { postId } });
    return NextResponse.json({ liked, count });
  } catch (err) {
    return errorResponse(err, "Could not update the like.");
  }
}
