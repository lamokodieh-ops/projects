import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ProfileForm } from "@/components/profile-form";
import { PageTitle } from "@/components/ui/card";

export default async function ProfilePage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) return null;

  // ProfileForm is a client component, so everything passed to it is sent to the browser.
  // Select only what the form shows, never the password hash.
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      role: true,
      alumniProfile: {
        select: {
          graduationYear: true,
          department: true,
          currentCompany: true,
          jobTitle: true,
          location: true,
          bio: true,
          linkedinUrl: true,
          visibility: true,
        },
      },
      studentProfile: { select: { department: true, enrollmentYear: true, bio: true } },
    },
  });

  if (!user) return null;

  return (
    <div className="max-w-md">
      <PageTitle>Profile</PageTitle>
      <ProfileForm user={user} />
    </div>
  );
}
