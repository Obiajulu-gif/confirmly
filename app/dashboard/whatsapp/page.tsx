import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { Card } from "@/components/ui";
import { getBusinessSession } from "@/lib/authz/business-access";
import { appUrl } from "@/lib/env";
import { resolveWaCredsByPhoneNumberId } from "@/lib/whatsapp/credentials";
import { embeddedSignupConfigured } from "@/lib/whatsapp/embedded-signup";
import { getNumberProfile } from "@/lib/whatsapp/number-profile";
import { ConnectWhatsAppNumber } from "./connect-whatsapp";
import { NumberProfileForm } from "./profile-form";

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
      waPhoneNumberId: true,
      waWelcomeMessage: true,
      branches: {
        where: { active: true },
        orderBy: { createdAt: "asc" },
        take: 1,
        select: { name: true, storeCode: true, address: true, description: true },
      },
    },
  });

  const connected = business?.waStatus === "connected";
  const configured = embeddedSignupConfigured();
  const canConnect = session.role === "MERCHANT";
  const appId = process.env.NEXT_PUBLIC_WHATSAPP_APP_ID ?? "";
  const configId = process.env.NEXT_PUBLIC_WHATSAPP_ES_CONFIG_ID ?? "";

  const store = business?.branches[0];
  const [creds, orderForm] =
    connected && canConnect
      ? await Promise.all([
          resolveWaCredsByPhoneNumberId(business?.waPhoneNumberId),
          prisma.whatsAppNumberFlow.findUnique({
            where: { phoneNumberId: business?.waPhoneNumberId ?? "" },
          }),
        ])
      : [null, null];
  const profile = creds ? await getNumberProfile(creds).catch(() => null) : null;

  // Meta skips its business form only when name, email, website and country are
  // all given. Few merchants have a website, so their Confirmly page is used.
  const setup = {
    business: {
      name: business?.name,
      email: session.email,
      website: `${appUrl().replace(/\/$/, "")}/start${store ? `?store=${store.storeCode}` : ""}`,
      address: { country: "NG", ...(store?.address ? { streetAddress1: store.address } : {}) },
      timezone: "UTC+01:00",
    },
    phone: {
      displayName: business?.name,
      category: "RETAIL",
      description: store?.description || `Order from ${business?.name} on WhatsApp.`,
    },
  };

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
              Customers message this number directly. Your store page, links and QR codes use it.
            </p>
            {orderForm?.error && !orderForm.published ? (
              <p className="pt-2 text-amber-800">
                The order form isn&apos;t on this number yet, so customers get a simple list instead.
                We try again every hour. Meta said: {orderForm.error}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="text-sm text-ink-700">
            {!canConnect ? (
              <p>Ask your business owner (Merchant role) to connect the number.</p>
            ) : configured ? (
              <div className="space-y-4">
                <ConnectWhatsAppNumber appId={appId} configId={configId} setup={setup} />
                <ul className="list-disc space-y-1 pl-5 text-ink-500">
                  <li>If Meta asks for a website, keep the one we filled in. It is your Confirmly store page.</li>
                  <li>
                    You can start without a card. Meta gives each number 1,000 free replies a
                    month and stops sending after that until you add a card in WhatsApp Manager.
                  </li>
                </ul>
              </div>
            ) : (
              <p>Connecting your own number is not available right now.</p>
            )}
          </div>
        )}
      </Card>

      {creds ? (
        <Card title="How your number looks">
          {profile ? (
            <NumberProfileForm
              {...profile}
              welcome={business?.waWelcomeMessage ?? ""}
              welcomePlaceholder={`Welcome to ${business?.name}! Tap Shop now to order and pay in this chat.`}
            />
          ) : (
            // Never show empty boxes here: saving them would wipe the real text.
            <p className="text-sm text-ink-700">WhatsApp didn&apos;t answer. Reload this page to try again.</p>
          )}
        </Card>
      ) : null}
    </div>
  );
}
