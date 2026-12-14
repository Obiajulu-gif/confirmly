import type { Metadata } from "next";
import { LegalShell, LegalSection } from "@/components/legal-shell";

export const metadata: Metadata = {
  title: "Terms of Service",
  description:
    "The terms that govern use of Confirmly — WhatsApp-native ordering with Monnify-verified payments — by merchants and their customers.",
  alternates: { canonical: "/terms" },
};

const UPDATED = "14 December 2026";
const SUPPORT_EMAIL = "confirmlylimited@gmail.com";
const WHATSAPP = "+234 704 486 0938";

export default function TermsPage() {
  return (
    <LegalShell title="Terms of Service" updated={UPDATED}>
      <p>
        These Terms govern your use of the <strong>Confirmly</strong> platform operated by{" "}
        <strong>Confirmly Limited</strong> (&quot;Confirmly&quot;, &quot;we&quot;, &quot;us&quot;).
        By creating an account, connecting a business, or placing an order through Confirmly, you
        agree to these Terms. If you do not agree, do not use the service.
      </p>

      <LegalSection heading="What Confirmly is">
        <p>
          Confirmly is a software platform that lets businesses take orders on WhatsApp, verify
          payment through Monnify, and send digital receipts, with orders managed in a merchant
          dashboard. Confirmly provides the software; it does not sell the merchant&apos;s goods and
          is not a party to the sale between a merchant and its customer.
        </p>
      </LegalSection>

      <LegalSection heading="Accounts">
        <p>
          Merchants must provide accurate business and settlement details and keep them up to date.
          You are responsible for activity under your account and for keeping your login secure. You
          must have the right to sell the products you list and to use the WhatsApp number you
          connect.
        </p>
      </LegalSection>

      <LegalSection heading="Acceptable use and platform rules">
        <p>You agree not to use Confirmly to:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>Break any law, or sell prohibited or restricted goods.</li>
          <li>Send spam, or message people who have not opted in.</li>
          <li>Breach WhatsApp&apos;s and Meta&apos;s Business and Commerce policies.</li>
          <li>Infringe others&apos; rights, or attempt to disrupt or misuse the platform.</li>
        </ul>
        <p>
          WhatsApp messaging is subject to Meta&apos;s rules. Meta may limit or block a number that
          breaks those rules, and you remain responsible for complying with them.
        </p>
      </LegalSection>

      <LegalSection heading="Payments and settlement">
        <p>
          Customer payments are processed by Monnify. Verified funds are settled to the merchant&apos;s
          connected bank account under Monnify&apos;s terms. Package fees, where they apply, are
          charged as described at sign-up or as otherwise agreed. Taxes are the merchant&apos;s
          responsibility.
        </p>
      </LegalSection>

      <LegalSection heading="Orders, delivery and receipts">
        <p>
          Orders, prices, stock, delivery and fulfilment are set and carried out by the merchant.
          Confirmly provides the ordering, payment-verification and receipt tools, but the merchant is
          responsible for the goods, delivery and any dispute, refund or return. Where delivery is
          arranged through a partner, the partner&apos;s terms also apply.
        </p>
      </LegalSection>

      <LegalSection heading="Connecting your own WhatsApp number">
        <p>
          On eligible packages, a merchant may connect its own WhatsApp Business number. That WhatsApp
          account belongs to the merchant, which grants Confirmly access to send and receive messages
          on its behalf. The merchant is responsible for Meta&apos;s messaging charges on its own
          number and for following Meta&apos;s rules. Confirmly pays only for the shared Confirmly
          number.
        </p>
      </LegalSection>

      <LegalSection heading="Packages and changes">
        <p>
          Features and limits depend on the package. We may change features, packages or pricing; we
          will give reasonable notice of material changes. Pricing that involves charges payable to
          Meta is set by Meta and may change.
        </p>
      </LegalSection>

      <LegalSection heading="Intellectual property">
        <p>
          The Confirmly platform, brand and software are owned by Confirmly Limited. These Terms do
          not transfer any of our intellectual property to you. Merchants keep ownership of their own
          content, such as their catalogue, logo and business information.
        </p>
      </LegalSection>

      <LegalSection heading="Disclaimers and liability">
        <p>
          Confirmly is provided &quot;as is&quot; without warranties of any kind. To the fullest
          extent permitted by law, Confirmly is not liable for indirect or consequential losses, or
          for loss arising from a merchant&apos;s goods, a customer&apos;s order, or a third-party
          service such as Monnify, Meta or a delivery partner.
        </p>
      </LegalSection>

      <LegalSection heading="Termination">
        <p>
          You may stop using Confirmly at any time. We may suspend or end access that breaches these
          Terms or the law, or that risks the platform or other users. On termination, settlement of
          verified payments already made is completed under the applicable payment terms.
        </p>
      </LegalSection>

      <LegalSection heading="Governing law">
        <p>These Terms are governed by the laws of the Federal Republic of Nigeria.</p>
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
