import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { Card } from "@/components/ui";
import { getBusinessSession } from "@/lib/authz/business-access";
import { embeddedSignupConfigured } from "@/lib/whatsapp/embedded-signup";
import { ConnectWhatsAppNumber } from "./connect-whatsapp";

export const dynamic = "force-dynamic";
export const metadata = { title: "WhatsApp number" };

/**
 * Lets a Merchant connect the business's own WhatsApp number via Embedded
 * Signup. Until connected, the business keeps using the shared Confirmly
 * number + store code. Only the Merchant (owner) role sees the connect action.
 */
export default async function WhatsAppNumberPage() {
  const session = await getBusinessSession();
  if (!session) redirect("/login");

  const business = await prisma.business.findUnique({
    where: { id: session.businessId },
    select: {
      name: true,
      waStatus: true,
      waDisplayNumber: true,
      waConnectedAt: true,
    },
  });

  const connected = business?.waStatus === "connected";
  const configured = embeddedSignupConfigured();
  const canConnect = session.role === "MERCHANT";
  const appId = process.env.NEXT_PUBLIC_WHATSAPP_APP_ID ?? "";
  const configId = process.env.NEXT_PUBLIC_WHATSAPP_ES_CONFIG_ID ?? "";

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight text-ink-900">
        WhatsApp number
      </h1>

      <Card title="Your sending number">
        {connected ? (
          <div className="space-y-1 text-sm text-ink-700">
            <p className="font-medium text-ink-900">
              Connected: {business?.waDisplayNumber ?? "your own number"}
            </p>
            <p className="text-ink-500">
              Customers message this number directly — no store code needed.
            </p>
          </div>
        ) : (
          <div className="space-y-3 text-sm text-ink-700">
            <p>
              You are on the shared Confirmly number. Customers reach your shop
              by sending your store code. Connect your own WhatsApp number to
              give customers a dedicated line.
            </p>
            {!canConnect && (
              <p className="text-ink-500">
                Ask your business owner (Merchant role) to connect the number.
              </p>
            )}
            {canConnect && !configured && (
              <p className="text-ink-500">
                WhatsApp number connection is not available yet — it unlocks
                once our Meta app review is approved.
              </p>
            )}
            {canConnect && configured && (
              <ConnectWhatsAppNumber appId={appId} configId={configId} />
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
