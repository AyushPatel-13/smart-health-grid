import type { Metadata } from "next";
import { ForgotForm } from "@/components/public/account-forms";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { getI18n } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Reset password" };

export default async function ForgotPage() {
  const { t } = await getI18n();
  return (
    <div className="mx-auto max-w-md">
      <PageHeader title={t("site.account.forgotTitle")} subtitle={t("site.account.forgotBody")} />
      <Card>
        <CardBody className="sm:py-6">
          <ForgotForm />
        </CardBody>
      </Card>
    </div>
  );
}
