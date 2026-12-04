// PRESEC's departments. This list lives apart from utils.ts, which imports the Prisma client,
// so client components can use it without shipping Prisma to the browser.
export const DEPARTMENTS = [
  "General Science",
  "General Arts",
  "Business",
  "Visual Arts",
  "Home Economics",
  "General Agriculture",
] as const;
