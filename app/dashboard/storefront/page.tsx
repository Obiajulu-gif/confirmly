import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { prisma } from "@/lib/db";
import { getDashboardScope } from "@/lib/business/scope";
import { buildWaLink } from "@/lib/orders/onboarding";
import { OWN_NUMBER_SELECT, publicNumberFor } from "@/lib/whatsapp/credentials";
import { Card, EmptyState } from "@/components/ui";
import {
  StorefrontCard,
  type StorefrontLink,
} from "@/components/storefront-card";
import { StoreFlyerCard } from "@/components/store-flyer-card";

export const dynamic = "force-dynamic";
export const metadata = { title: "Share store" };

export default async function StorefrontPage() {
  const scope = await getDashboardScope();
  if (!scope) redirect("/onboarding");

  const business = await prisma.business.findUnique({
    where: { id: scope.session.businessId },
    select: OWN_NUMBER_SELECT,
  });
  const digits = await publicNumberFor(business);

  const branches = await prisma.merchant.findMany({
    where: { id: { in: scope.branchIds } },
    select: { id: true, name: true, storeCode: true },
    orderBy: { name: "asc" },
  });

  const links: StorefrontLink[] = [];
  if (digits) {
    for (const branch of branches) {
      const waLink = buildWaLink(branch.storeCode, digits);
      if (!waLink) continue;
      const qrDataUrl = await QRCode.toDataURL(waLink, {
        width: 400,
        margin: 1,
        errorCorrectionLevel: "H",
        color: { dark: "#071019", light: "#ffffff" },
      });
      links.push({
        branchId: branch.id,
        storeName: branch.name,
        storeCode: branch.storeCode,
        waLink,
        qrDataUrl,
      });
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink-900">
          Share your store
        </h1>
        <p className="mt-1 text-sm text-ink-500">
          Customers use this link or QR code to order on WhatsApp.
        </p>
      </div>

      {!digits ? (
        <Card>
          <EmptyState
            title="Your link isn't ready yet"
            hint="It appears here once WhatsApp is connected."
          />
        </Card>
      ) : links.length === 0 ? (
        <Card>
          <EmptyState
            title="No store yet"
            hint="Add a branch to get its link."
          />
        </Card>
      ) : (
        <div className="space-y-6">
          {links.map((link) => (
            <StorefrontCard key={link.branchId} link={link} />
          ))}
        </div>
      )}

      {branches.length ? (
        <section className="space-y-4" aria-labelledby="flyers-heading">
          <div>
            <h2 id="flyers-heading" className="text-lg font-bold tracking-tight text-ink-900">
              Flyers
            </h2>
            <p className="mt-1 text-sm text-ink-500">
              Send one to your customers.
            </p>
          </div>
          {branches.map((branch) => (
            <StoreFlyerCard
              key={branch.id}
              branchId={branch.id}
              storeName={branch.name}
              storeCode={branch.storeCode}
            />
          ))}
        </section>
      ) : null}
    </div>
  );
}
