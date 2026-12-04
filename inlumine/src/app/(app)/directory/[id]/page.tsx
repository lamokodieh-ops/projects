import { notFound } from "next/navigation";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePageRole } from "@/lib/page-auth";
import { PERMISSIONS } from "@/lib/rbac";
import { contactIds, visibilityFilter } from "@/lib/utils";
import { PageTitle, SectionTitle } from "@/components/ui/card";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { ConnectButton } from "@/components/connect-button";

export default async function AlumniProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewer = await requirePageRole(PERMISSIONS.viewDirectory);
  const contacts = await contactIds(viewer.id);

  // A profile the viewer may not see is a 404, the same as one that does not exist
  const profile = await prisma.alumniProfile.findFirst({
    where: { userId: id, ...visibilityFilter(viewer.role as Role, viewer.id, contacts) },
    select: {
      graduationYear: true,
      department: true,
      degree: true,
      currentCompany: true,
      jobTitle: true,
      industry: true,
      location: true,
      bio: true,
      linkedinUrl: true,
      isVerified: true,
      user: { select: { fullName: true, profilePhoto: true } },
    },
  });

  if (!profile) notFound();

  const canConnect = viewer.role === "COLLEGE_MATE" && viewer.id !== id;
  let connectionStatus: string | null = null;
  if (canConnect) {
    const conn = await prisma.connection.findFirst({
      where: {
        OR: [
          { requesterId: viewer.id, recipientId: id },
          { requesterId: id, recipientId: viewer.id },
        ],
      },
      select: { status: true },
    });
    connectionStatus = conn?.status ?? null;
  }

  return (
    <div className="max-w-2xl">
      <div className="flex flex-wrap items-start gap-6 mb-12 pb-12 border-b border-navy/[0.08]">
        <Avatar name={profile.user.fullName} photo={profile.user.profilePhoto} size="lg" />
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-3 mb-2">
            <PageTitle className="mb-0">{profile.user.fullName}</PageTitle>
            {profile.isVerified && <Badge variant="verified">Verified</Badge>}
          </div>
          <p className="text-muted">
            Class of {profile.graduationYear} · {profile.department}
          </p>
          {profile.jobTitle && (
            <p className="text-[0.9375rem] text-muted mt-2">
              {profile.jobTitle}
              {profile.currentCompany ? ` · ${profile.currentCompany}` : ""}
            </p>
          )}
          {profile.location && <p className="text-xs text-muted/70 mt-2">{profile.location}</p>}
        </div>
        {canConnect && <ConnectButton recipientId={id} initialStatus={connectionStatus} />}
      </div>

      {profile.bio && (
        <section className="mb-10">
          <SectionTitle>About</SectionTitle>
          <p className="text-[0.9rem] text-navy/80 leading-relaxed">{profile.bio}</p>
        </section>
      )}

      {(profile.industry || profile.degree || profile.linkedinUrl) && (
        <section>
          <SectionTitle>Details</SectionTitle>
          <dl className="space-y-4 text-[0.9375rem]">
            {profile.industry && (
              <div>
                <dt className="text-[0.8125rem] font-medium text-muted mb-1">Industry</dt>
                <dd className="text-navy">{profile.industry}</dd>
              </div>
            )}
            {profile.degree && (
              <div>
                <dt className="text-[0.8125rem] font-medium text-muted mb-1">Degree</dt>
                <dd className="text-navy">{profile.degree}</dd>
              </div>
            )}
            {profile.linkedinUrl && (
              <div>
                <dt className="text-[0.8125rem] font-medium text-muted mb-1">LinkedIn</dt>
                <dd>
                  <a href={profile.linkedinUrl} className="text-navy border-b border-gold/60 hover:border-navy transition-colors" target="_blank" rel="noreferrer">
                    View profile
                  </a>
                </dd>
              </div>
            )}
          </dl>
        </section>
      )}
    </div>
  );
}
