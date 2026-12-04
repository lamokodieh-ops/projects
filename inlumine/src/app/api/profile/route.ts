import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/api-auth";
import { errorResponse } from "@/lib/api-errors";
import { DEPARTMENTS } from "@/lib/utils";

const schema = z.object({
  fullName: z.string().min(2).max(100),
  phone: z.string().max(40).optional().nullable(),
  graduationYear: z.number().int().optional(),
  enrollmentYear: z.number().int().optional(),
  // Admin accounts have no alumni or student profile, so they send no department
  department: z.string().optional(),
  currentCompany: z.string().max(200).optional().nullable(),
  jobTitle: z.string().max(200).optional().nullable(),
  location: z.string().max(200).optional().nullable(),
  bio: z.string().max(2000).optional().nullable(),
  linkedinUrl: z.string().max(300).optional().nullable(),
  visibility: z.enum(["PUBLIC", "ALUMNI_ONLY", "CONNECTIONS_ONLY", "PRIVATE"]).optional(),
});

// The LinkedIn link is shown on the public profile, so only http and https addresses are allowed
function isWebAddress(value: string) {
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

export async function PATCH(req: Request) {
  const { error, user } = await requireAuth();
  if (error || !user) return error!;

  try {
    const body = schema.parse(await req.json());

    const dbUser = await prisma.user.findUnique({
      where: { id: user.id },
      select: { alumniProfile: { select: { id: true } }, studentProfile: { select: { id: true } } },
    });

    // Check every field before writing anything, so a bad value can't leave half a save behind
    const hasProfile = Boolean(dbUser?.alumniProfile || dbUser?.studentProfile);
    if (hasProfile && !DEPARTMENTS.includes(body.department as (typeof DEPARTMENTS)[number])) {
      return NextResponse.json({ error: "Invalid department." }, { status: 400 });
    }
    if (body.linkedinUrl && !isWebAddress(body.linkedinUrl)) {
      return NextResponse.json({ error: "Enter a LinkedIn URL that starts with https://" }, { status: 400 });
    }

    const writes: Prisma.PrismaPromise<unknown>[] = [
      prisma.user.update({
        where: { id: user.id },
        data: {
          fullName: body.fullName,
          phone: body.phone || null,
        },
      }),
    ];

    if (dbUser?.alumniProfile) {
      writes.push(
        prisma.alumniProfile.update({
          where: { userId: user.id },
          data: {
            graduationYear: body.graduationYear,
            department: body.department,
            currentCompany: body.currentCompany || null,
            jobTitle: body.jobTitle || null,
            location: body.location || null,
            bio: body.bio || null,
            linkedinUrl: body.linkedinUrl || null,
            visibility: body.visibility,
          },
        })
      );
    }

    if (dbUser?.studentProfile) {
      writes.push(
        prisma.studentProfile.update({
          where: { userId: user.id },
          data: {
            department: body.department,
            enrollmentYear: body.enrollmentYear,
            bio: body.bio || null,
          },
        })
      );
    }

    await prisma.$transaction(writes);

    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err, "Could not save your profile.");
  }
}
