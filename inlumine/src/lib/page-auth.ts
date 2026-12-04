import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import type { Role } from "@prisma/client";
import { authOptions } from "./auth";

// Pages check the role on the server as well as in the middleware. The middleware reads the role
// from the session cookie, which can be older than the role in the database.
export async function requirePageRole(roles: readonly Role[], fallback = "/dashboard") {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login");
  if (!roles.includes(session.user.role as Role)) redirect(fallback);
  return session.user;
}
