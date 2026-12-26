import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { ConfirmlyLogo } from "@/components/logo";
import { addressLookupConfigured } from "@/lib/geo";
import { isFlowSessionUsable } from "@/lib/whatsapp/flow-session";
import { readLocationToken } from "@/lib/whatsapp/locate-link";
import { ShareLocation } from "./share-location";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Share your location",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * Opened from the WhatsApp order form, which has no location control of its
 * own. Saves the phone's location for this order, then the customer goes back.
 */
export default async function LocatePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const sessionId = readLocationToken(token);
  const session = sessionId
    ? await prisma.whatsAppFlowSession.findUnique({ where: { id: sessionId } })
    : null;
  const store =
    session?.merchantId && isFlowSessionUsable(session)
      ? await prisma.merchant.findUnique({
          where: { id: session.merchantId },
          select: { name: true },
        })
      : null;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col px-4 py-8">
      <div className="mb-8 flex justify-center">
        <ConfirmlyLogo />
      </div>
      {store ? (
        <>
          <h1 className="text-xl font-bold text-ink-900">Where should we deliver?</h1>
          <p className="mb-6 mt-1 text-sm text-ink-500">
            Your location is used to work out the delivery fee for your {store.name} order.
          </p>
          <ShareLocation token={token} addressLookup={addressLookupConfigured()} />
        </>
      ) : (
        <>
          <h1 className="text-xl font-bold text-ink-900">This link has expired</h1>
          <p className="mt-1 text-sm text-ink-500">
            Go back to WhatsApp and open the order form again to get a new link.
          </p>
        </>
      )}
    </main>
  );
}
