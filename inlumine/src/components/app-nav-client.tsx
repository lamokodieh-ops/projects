"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { Logo } from "./ui/logo";
import { cn } from "@/lib/cn";

type NavLink = { href: string; label: string };

export function AppNavClient({ links, userName }: { links: NavLink[]; userName: string }) {
  const pathname = usePathname();

  return (
    <nav className="sticky top-0 z-50 bg-parchment/90 backdrop-blur-sm border-b border-navy/[0.08]">
      <div className="max-w-5xl mx-auto px-6">
        <div className="flex items-center justify-between h-16 gap-6">
          <Link href="/dashboard" className="flex items-center gap-3 text-navy shrink-0">
            <Logo size="sm" showLink={false} />
            <span className="font-display text-[1.1rem] tracking-tight hidden sm:inline">InLumine</span>
          </Link>

          <div className="flex items-stretch self-stretch gap-6 overflow-x-auto scrollbar-none">
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                aria-current={pathname.startsWith(link.href) ? "page" : undefined}
                className={cn(
                  "flex items-center text-[0.9375rem] whitespace-nowrap transition-colors border-b-2 pt-0.5",
                  pathname.startsWith(link.href)
                    ? "text-navy font-medium border-gold"
                    : "text-muted border-transparent hover:text-navy"
                )}
              >
                {link.label}
              </Link>
            ))}
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <Link
              href="/profile"
              className="text-[0.9375rem] text-muted hover:text-navy hidden md:inline truncate max-w-[120px]"
            >
              {userName.split(" ")[0]}
            </Link>
            <button
              type="button"
              onClick={() => signOut({ callbackUrl: "/" })}
              className="text-[0.9375rem] text-muted hover:text-navy transition-colors"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    </nav>
  );
}
