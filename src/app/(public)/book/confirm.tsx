"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { bookSlotAction } from "@/app/actions/booking";
import { primaryCta, secondaryCta } from "@/components/public/ui";
import { Notice } from "@/components/ui/primitives";
import { useI18n } from "@/lib/i18n/client";

export function ConfirmBooking({ slotId, backHref, replaceId, forId }: { slotId: string; backHref: string; replaceId?: string; forId?: string }) {
  const { t, tx } = useI18n();
  const router = useRouter();
  const [key] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const book = () =>
    start(async () => {
      setError(null);
      try {
        const r = await bookSlotAction({ slotId, key, replaceId, forId });
        if (r.ok && r.data) router.push(`/patient/slip/${r.data.appointmentId}?new=1`);
        else if (!r.ok) setError(r.error);
      } catch {
        setError("UNKNOWN");
      }
    });
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-semibold">{t("site.book.confirmTitle")}</h2>
      {error && <Notice tone="critical">{tx(error.includes(".") ? error : `errors.${error}`)}</Notice>}
      <div className="flex flex-wrap gap-3">
        <button type="button" className={primaryCta} disabled={pending} onClick={book}>
          {pending ? t("common.submitting") : t(replaceId ? "site.book.confirmChange" : "site.book.confirm")}
        </button>
        <Link href={backHref} className={secondaryCta}>
          {t("site.book.change")}
        </Link>
      </div>
    </div>
  );
}
