import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, requirePermission } from "@/lib/api-auth";
import { errorResponse } from "@/lib/api-errors";
import { createNotification } from "@/lib/utils";
import { z } from "zod";

export async function GET() {
  const { error, user } = await requireAuth();
  if (error || !user) return error!;

  const connections = await prisma.connection.findMany({
    where: {
      OR: [{ requesterId: user.id }, { recipientId: user.id }],
    },
    include: {
      requester: { select: { id: true, fullName: true, profilePhoto: true } },
      recipient: { select: { id: true, fullName: true, profilePhoto: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json(connections);
}

const postSchema = z.object({ recipientId: z.string() });

export async function POST(req: Request) {
  const { error, user } = await requirePermission("connectWithAlumni");
  if (error || !user) return error!;

  try {
    const { recipientId } = postSchema.parse(await req.json());
    if (recipientId === user.id) {
      return NextResponse.json({ error: "Cannot connect with yourself." }, { status: 400 });
    }

    const recipient = await prisma.user.findFirst({
      where: { id: recipientId, role: "COLLEGE_MATE" },
      select: { id: true },
    });
    if (!recipient) {
      return NextResponse.json({ error: "Alumni not found." }, { status: 404 });
    }

    const existing = await prisma.connection.findFirst({
      where: {
        OR: [
          { requesterId: user.id, recipientId },
          { requesterId: recipientId, recipientId: user.id },
        ],
      },
    });
    if (existing) {
      return NextResponse.json({ error: "Connection already exists." }, { status: 409 });
    }

    const connection = await prisma.connection.create({
      data: { requesterId: user.id, recipientId, status: "PENDING" },
    });

    await createNotification(
      recipientId,
      "CONNECTION_REQUEST",
      `${user.name} sent you a connection request.`,
      "/connections"
    );

    return NextResponse.json(connection, { status: 201 });
  } catch (err) {
    return errorResponse(err, "Could not send the request.");
  }
}
