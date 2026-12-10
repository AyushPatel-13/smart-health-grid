import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SignInForm } from "@/components/public/account-forms";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { getCurrentPatient } from "@/lib/booking/current";
import { safeNext } from "@/lib/booking/next";
import { getI18n } from "@/lib/i18n/server";
import { PatientLoginForm } from "../patient/patient-forms";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/signin">) {
  const next = safeNext((await searchParams).next);
  const { t } = await getI18n();
  if (await getCurrentPatient()) redirect(next);
  return (
    <div className="mx-auto max-w-md">
      <PageHeader title={t("site.account.signInTitle")} subtitle={t("site.account.signInBody")} />
      <Card>
        <CardBody className="sm:py-6">
          <SignInForm next={next} />
        </CardBody>
      </Card>
      <p className="mt-4 text-center text-[14px]">
        {t("site.account.noAccount")}{" "}
        <Link className="font-medium text-brand-700 underline" href={`/signup?next=${encodeURIComponent(next)}`}>{t("site.account.submit")}</Link>
      </p>
      <details className="mt-6 rounded-xl border border-line bg-white p-4 text-[14px]">
        <summary className="font-medium">{t("site.account.withCode")}</summary>
        <p className="mt-2 mb-3 text-[13px] text-ink-muted">{t("site.account.withCodeHint")}</p>
        <PatientLoginForm next={next} />
      </details>
      <p className="mt-4 text-center text-[13px] text-ink-muted">
        <Link href="/login" className="underline">{t("site.account.staff")}</Link>
      </p>
    </div>
  );
}
