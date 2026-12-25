import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { Card } from "@/components/ui";
import { getBusinessSession } from "@/lib/authz/business-access";
import { embeddedSignupConfigured } from "@/lib/whatsapp/embedded-signup";
import { CONNECT_OPEN_TO_ALL } from "@/lib/whatsapp/signup-events";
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
              by sending your store code.
            </p>
            {!canConnect && (
              <p className="text-ink-500">
                Ask your business owner (Merchant role) to connect the number.
              </p>
            )}
            {canConnect && !(configured && CONNECT_OPEN_TO_ALL) && (
              <p className="text-ink-500">
                Soon you can connect your own WhatsApp number here. Meta is
                still reviewing Confirmly, so keep using your store code for
                now.
              </p>
            )}
            {canConnect && configured && (
              // Folded, not removed: Meta's reviewers need the button to test it.
              <details open={CONNECT_OPEN_TO_ALL}>
                <summary className="mb-3 cursor-pointer text-ink-500">
                  {CONNECT_OPEN_TO_ALL
                    ? "Use your own WhatsApp number"
                    : "Meta reviewer or invited tester? Connect a number here"}
                </summary>
                <ConnectWhatsAppNumber appId={appId} configId={configId} />
              </details>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
