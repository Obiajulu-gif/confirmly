import type { Metadata } from "next";
import { LegalShell, LegalSection } from "@/components/legal-shell";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How Confirmly Limited collects, uses, shares and protects the data of customers and merchants who use Confirmly for WhatsApp ordering and verified payments.",
  alternates: { canonical: "/privacy" },
};

const UPDATED = "14 December 2026";
const SUPPORT_EMAIL = "confirmlylimited@gmail.com";
const WHATSAPP = "+234 704 486 0938";

export default function PrivacyPage() {
  return (
    <LegalShell title="Privacy Policy" updated={UPDATED}>
      <p>
        This Privacy Policy explains how <strong>Confirmly Limited</strong> (&quot;Confirmly&quot;,
        &quot;we&quot;, &quot;us&quot;) collects, uses, shares and protects personal data when
        customers and merchants use the Confirmly platform — our website, WhatsApp ordering
        experience and merchant dashboard. By using Confirmly you agree to this policy.
      </p>

      <LegalSection heading="Who we are">
        <p>
          Confirmly is a software platform, based in Nigeria, that turns WhatsApp conversations into
          structured orders, verifies payment through Monnify, and issues digital receipts. Merchants
          connect their business so we can receive orders, reply to their customers and send receipts
          on their behalf.
        </p>
      </LegalSection>

      <LegalSection heading="Data we collect">
        <p>From customers who place orders:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>Name, WhatsApp phone number and (where provided) email address.</li>
          <li>Delivery address and, when shared, delivery location.</li>
          <li>Order details — products, quantities, amounts and order history.</li>
          <li>Messages you send in the WhatsApp chat used to place and manage an order.</li>
        </ul>
        <p>From merchants who use the dashboard:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>Business name, contact details and login email.</li>
          <li>Settlement bank account details, used to receive verified payments.</li>
          <li>Catalogue, pricing, delivery zones and staff you add.</li>
        </ul>
        <p>
          We collect technical data (device, browser and basic usage) needed to run and secure the
          service, and we use the Meta Pixel on our website to measure marketing.
        </p>
      </LegalSection>

      <LegalSection heading="How we use data">
        <ul className="list-disc space-y-1 pl-6">
          <li>Receive, understand and process orders placed over WhatsApp.</li>
          <li>Verify payments and issue receipts.</li>
          <li>Coordinate delivery and send order updates.</li>
          <li>Provide the merchant dashboard and customer support.</li>
          <li>Keep the platform secure and prevent fraud and abuse.</li>
        </ul>
        <p>
          We process each merchant&apos;s data, and their customers&apos; data, only to provide the
          Confirmly service to that merchant.
        </p>
      </LegalSection>

      <LegalSection heading="Payments">
        <p>
          Payments are processed by <strong>Monnify</strong> (Moniepoint). Card and bank details are
          entered with Monnify and handled under Monnify&apos;s terms and privacy policy. Confirmly
          does not store full card numbers. We receive confirmation of payment and the settlement
          details needed to credit the merchant.
        </p>
      </LegalSection>

      <LegalSection heading="WhatsApp and Meta">
        <p>
          Ordering happens on the WhatsApp Business Platform, provided by Meta. Messages you exchange
          with a Confirmly-connected number are delivered through Meta and are subject to Meta&apos;s
          and WhatsApp&apos;s terms and privacy policies. Where a merchant connects its own WhatsApp
          number, that account belongs to the merchant, which grants Confirmly access to send and
          receive messages on its behalf.
        </p>
      </LegalSection>

      <LegalSection heading="Order understanding">
        <p>
          To turn free-text messages into structured orders, message content may be processed by an
          AI model (NVIDIA NIM). It is used only to interpret the order and is not used to build
          advertising profiles.
        </p>
      </LegalSection>

      <LegalSection heading="Who we share data with">
        <p>We share data only with the providers needed to deliver the service:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>Meta / WhatsApp — to send and receive messages.</li>
          <li>Monnify — to process and verify payments.</li>
          <li>NVIDIA NIM — to interpret order messages.</li>
          <li>Hosting and infrastructure providers that run the platform.</li>
          <li>Delivery partners, where a delivery is arranged for an order.</li>
        </ul>
        <p>
          We do not sell personal data. We may disclose data where required by law or to protect our
          rights, users or the public.
        </p>
      </LegalSection>

      <LegalSection heading="Storage and security">
        <p>
          Data is stored in a secured PostgreSQL database. Traffic is encrypted in transit, access is
          restricted to authorised staff and systems, and sensitive values such as tokens are kept
          secret. No system is perfectly secure, but we take reasonable measures to protect your data.
        </p>
      </LegalSection>

      <LegalSection heading="Retention">
        <p>
          We keep order, payment and receipt records for as long as needed to provide the service, to
          support merchants and customers, and to meet legal, tax and accounting obligations. When no
          longer needed, data is deleted or anonymised.
        </p>
      </LegalSection>

      <LegalSection heading="Your rights">
        <p>
          You may request access to, correction of, or deletion of your personal data, and you may
          object to or restrict certain processing. Contact us using the details below and we will
          respond within a reasonable time.
        </p>
      </LegalSection>

      <LegalSection id="delete-your-data" heading="Delete your data">
        <p>
          You can ask us to delete the personal data we hold about you. To request deletion:
        </p>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            Email <a className="font-semibold text-[#17c19a]" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> with
            the subject &quot;Delete my data&quot;, or
          </li>
          <li>Message us on WhatsApp at {WHATSAPP} and ask us to delete your data.</li>
        </ul>
        <p>
          Tell us the phone number or account the data relates to so we can find it. We will verify
          the request, delete the personal data associated with your orders and account, and confirm
          once done, normally within 30 days. We may retain the minimum records required by law (for
          example, transaction records for tax), and payment records held by Monnify are governed by
          Monnify&apos;s own policy.
        </p>
      </LegalSection>

      <LegalSection heading="Children">
        <p>
          Confirmly is not directed at children under 18, and we do not knowingly collect their data.
        </p>
      </LegalSection>

      <LegalSection heading="Changes">
        <p>
          We may update this policy from time to time. The &quot;Last updated&quot; date above shows
          when it last changed. Material changes will be reflected on this page.
        </p>
      </LegalSection>

      <LegalSection heading="Contact us">
        <p>
          Confirmly Limited — email{" "}
          <a className="font-semibold text-[#17c19a]" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>{" "}
          or WhatsApp {WHATSAPP}.
        </p>
      </LegalSection>
    </LegalShell>
  );
}
