"use client";

import { primaryCta } from "./ui";

export function PrintButton({ label }: { label: string }) {
  return (
    <button type="button" className={primaryCta} onClick={() => window.print()}>
      {label}
    </button>
  );
}
