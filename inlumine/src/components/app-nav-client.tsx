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
        {/* On phones the links get a row of their own under the logo, so most of them fit.
            Below lg they can still overflow, so the right edge fades to show there is more to scroll. */}
        <div className="flex flex-wrap md:flex-nowrap items-center justify-between gap-x-6 md:h-16">
          <Link href="/dashboard" className="flex items-center gap-3 text-navy shrink-0 h-16">
            <Logo size="sm" showLink={false} />
            <span className="font-display text-[1.1rem] tracking-tight hidden sm:inline">InLumine</span>
          </Link>

          <div className="order-last md:order-none w-full md:w-auto h-11 md:h-auto flex items-stretch self-stretch gap-6 overflow-x-auto scrollbar-none pr-8 lg:pr-0 [mask-image:linear-gradient(to_right,#000_calc(100%_-_2rem),transparent)] lg:[mask-image:none]">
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

          <div className="flex items-center gap-4 shrink-0 h-16">
            {/* The only way to the profile and password forms, so it stays on small screens too */}
            <Link
              href="/profile"
              aria-current={pathname.startsWith("/profile") ? "page" : undefined}
              className="text-[0.9375rem] text-muted hover:text-navy truncate max-w-[120px]"
            >
              <span className="md:hidden">Profile</span>
              <span className="hidden md:inline">{userName.split(" ")[0]}</span>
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
