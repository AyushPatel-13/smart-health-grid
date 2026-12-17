"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cn } from "@/components/ui/primitives";

/** A thin moving bar under the clicked link until the page arrives. */
function Pending() {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-x-2 -bottom-[3px] h-[3px] origin-left rounded-full bg-teal-500 transition-opacity",
        pending ? "animate-[shg-grow_1.2s_ease-out_infinite] opacity-100" : "opacity-0",
      )}
    />
  );
}

export function NavLink({ href, children }: { href: string; children: ReactNode }) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative border-b-[3px] px-3 py-2.5 text-[14px] font-medium whitespace-nowrap transition-colors",
        active ? "border-teal-600 text-ink" : "border-transparent text-ink-muted hover:border-line hover:text-ink",
      )}
    >
      {children}
      <Pending />
    </Link>
  );
}
