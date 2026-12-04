import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/api-auth";
import { errorResponse } from "@/lib/api-errors";
import { createAuditLog } from "@/lib/utils";

const schema = z.object({ action: z.enum(["approve", "close"]) });

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error, user } = await requirePermission("manageOpportunities");
  if (error || !user) return error!;

  const { id } = await params;

  try {
    const { action } = schema.parse(await req.json());
    const status = action === "approve" ? "APPROVED" : "CLOSED";

    const existing = await prisma.opportunity.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      return NextResponse.json({ error: "Opportunity not found." }, { status: 404 });
    }

    const updated = await prisma.opportunity.update({
      where: { id },
      data: { status },
    });
    await createAuditLog(user.id, `${action === "approve" ? "APPROVE" : "CLOSE"}_OPPORTUNITY`, "Opportunity", id);

    return NextResponse.json(updated);
  } catch (err) {
    return errorResponse(err, "Could not update the opportunity.");
  }
}
