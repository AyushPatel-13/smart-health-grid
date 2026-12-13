import type { Metadata } from "next";
import Link from "next/link";
import { SignUpForm } from "@/components/public/account-forms";
import { Card, CardBody, Notice, PageHeader } from "@/components/ui/primitives";
import { safeNext } from "@/lib/booking/next";
import { PLACES } from "@/lib/booking/places";
import { isDemoMode } from "@/lib/env";
import { localName } from "@/lib/i18n";
import { getI18n } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Sign up" };

// No "already signed in" redirect here: it would replace the one-time screen
// showing the new Patient ID and PIN.
export default async function SignUpPage({ searchParams }: PageProps<"/signup">) {
  const next = safeNext((await searchParams).next);
  const { t, locale } = await getI18n();
  return (
    <div className="mx-auto max-w-md">
      <PageHeader title={t("site.account.signUpTitle")} subtitle={t("site.account.signUpBody")} />
      {isDemoMode() && <Notice tone="warning" className="mb-4">{t("site.demoStorage")}</Notice>}
      <Card>
        <CardBody className="sm:py-6">
          <SignUpForm
            next={next}
            localities={PLACES.map((p) => ({ value: p.value, name: localName(p, locale), group: p.district }))}
          />
        </CardBody>
      </Card>
      <p className="mt-4 text-center text-[14px]">
        {t("site.account.haveAccount")}{" "}
        <Link className="font-medium text-brand-700 underline" href={`/signin?next=${encodeURIComponent(next)}`}>{t("site.nav.signIn")}</Link>
      </p>
    </div>
  );
}
