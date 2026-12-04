import { prisma } from "./prisma";
import type { OpportunityType, Prisma, Role, Visibility } from "@prisma/client";

export async function createAuditLog(
  actorId: string,
  action: string,
  targetType?: string,
  targetId?: string
) {
  await prisma.auditLog.create({
    data: { actorId, action, targetType, targetId },
  });
}

export async function createNotification(
  userId: string,
  type: "CONNECTION_REQUEST" | "CONNECTION_ACCEPTED" | "OPPORTUNITY" | "PASSWORD_CHANGED" | "ACCOUNT_STATUS" | "SOCIAL" | "ANNOUNCEMENT",
  message: string,
  link?: string
) {
  await prisma.notification.create({
    data: { userId, type, message, link },
  });
}

// Which alumni profiles a viewer may see, as a filter for prisma.alumniProfile queries.
// Admins see every profile. Everyone else sees public and alumni-only profiles, the
// connections-only profiles of their contacts (see contactIds), and their own profile.
export function visibilityFilter(
  viewerRole: Role,
  viewerId: string,
  contacts: string[]
): Prisma.AlumniProfileWhereInput {
  if (viewerRole === "SUPER_ADMIN" || viewerRole === "SYSTEM_USER") return {};
  const open: Visibility[] = ["PUBLIC", "ALUMNI_ONLY"];
  return {
    OR: [
      { visibility: { in: open } },
      { visibility: "CONNECTIONS_ONLY", userId: { in: contacts } },
      { userId: viewerId },
    ],
  };
}

// The people whose connections-only profile the user may see: everyone they are connected with,
// and anyone waiting for them to answer a connection request, so they can see who is asking.
export async function contactIds(userId: string): Promise<string[]> {
  const connections = await prisma.connection.findMany({
    where: {
      OR: [
        { status: "ACCEPTED", OR: [{ requesterId: userId }, { recipientId: userId }] },
        { status: "PENDING", recipientId: userId },
      ],
    },
    select: { requesterId: true, recipientId: true },
  });
  return connections.map((c) => (c.requesterId === userId ? c.recipientId : c.requesterId));
}

export const DEPARTMENTS = [
  "General Science",
  "General Arts",
  "Business",
  "Visual Arts",
  "Home Economics",
  "General Agriculture",
] as const;

export function getInitials(name: string): string {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function formatRelativeDate(date: Date): string {
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  if (days < 30) return `${Math.floor(days / 7)} weeks ago`;
  return date.toLocaleDateString("en-GH", { month: "short", day: "numeric", year: "numeric" });
}

export const OPPORTUNITY_TYPE_LABELS: Record<OpportunityType, string> = {
  JOB: "Job",
  INTERNSHIP: "Internship",
  MENTORSHIP: "Mentorship",
  EVENT: "Event",
};

// "Closes 21 Dec" for a job, "On 21 Dec" for an event, and the past tense once the date has gone
export function formatDeadline(deadline: Date, type: OpportunityType, now: Date = new Date()): string {
  const day = deadline.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: deadline.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
  if (deadline.getTime() < now.getTime()) return type === "EVENT" ? `Held ${day}` : `Closed ${day}`;
  return type === "EVENT" ? `On ${day}` : `Closes ${day}`;
}
