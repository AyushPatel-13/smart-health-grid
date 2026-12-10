"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cn } from "@/components/ui/primitives";

export function NavLink({ href, children }: { href: string; children: ReactNode }) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      prefetch={false}
      aria-current={active ? "page" : undefined}
      className={cn(
        "border-b-[3px] px-3 py-2.5 text-[14px] font-medium whitespace-nowrap",
        active ? "border-teal-600 text-ink" : "border-transparent text-ink-muted hover:border-line hover:text-ink",
      )}
    >
      {children}
    </Link>
  );
}
