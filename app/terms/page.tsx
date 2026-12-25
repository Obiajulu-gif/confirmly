import type { Metadata } from "next";
import Link from "next/link";
import { LegalEmail, LegalPage, LegalSection } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Terms of Service",
  description:
    "The terms for using Confirmly, for merchants who sell with it and customers who order through it.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" lastUpdated="25 December 2026">
      <LegalSection id="about" title="About these terms">
        <p>
          Confirmly is run by Confirmly Limited in Nigeria (&ldquo;Confirmly&rdquo;,
          &ldquo;we&rdquo;). It helps businesses (&ldquo;merchants&rdquo;) take
          orders on WhatsApp, confirm payments and send receipts.
        </p>
        <p>
          These terms apply to merchants, their staff, and customers who order
          through Confirmly. By creating an account or placing an order, you
          agree to them. If you do not agree, please do not use Confirmly.
        </p>
      </LegalSection>

      <LegalSection id="our-role" title="Our role in an order">
        <p>
          When a customer orders, the sale is between the customer and the
          merchant. Confirmly provides the software. We do not own, check, store
          or deliver the merchant&rsquo;s goods.
        </p>
        <p>
          The merchant is responsible for what it sells, its prices and
          descriptions, stock, delivery, refunds and any taxes it owes.
        </p>
      </LegalSection>

      <LegalSection id="merchant-accounts" title="Merchant accounts">
        <ul>
          <li>
            You must be at least 18 and allowed to act for the business you
            register.
          </li>
          <li>
            Give correct business and bank details, and keep them up to date. We
            may ask for documents to confirm them.
          </li>
          <li>
            Keep your password private. You are responsible for what you and the
            staff you invite do in your account.
          </li>
          <li>Tell us quickly if you think someone else has used your account.</li>
        </ul>
      </LegalSection>

      <LegalSection id="merchant-duties" title="What merchants agree to do">
        <ul>
          <li>Describe products, prices and delivery fees honestly.</li>
          <li>Fulfil paid orders, or refund the customer if you cannot.</li>
          <li>Answer customer problems within a reasonable time.</li>
          <li>
            Use customer details only for orders, support and other lawful
            purposes, and follow the Nigeria Data Protection Act 2023.
          </li>
          <li>
            Follow WhatsApp&rsquo;s business and commerce policies, and message
            only people who have agreed to hear from you.
          </li>
          <li>Upload only pictures, logos and text you have the right to use.</li>
        </ul>
      </LegalSection>

      <LegalSection id="payments" title="Payments and payouts">
        <p>
          Payments are processed by licensed payment providers. Their own terms also apply. An order is marked paid only after
          the provider confirms the payment to us. A screenshot or a message
          saying &ldquo;I have paid&rdquo; is not proof of payment.
        </p>
        <p>Depending on the setup, a merchant&rsquo;s money is either:</p>
        <ul>
          <li>sent by the payment provider to the merchant&rsquo;s bank account; or</li>
          <li>
            shown as a balance in Confirmly, which the merchant can ask to
            withdraw to its bank account.
          </li>
        </ul>
        <p>
          A Confirmly balance is a record of sales money owed to the merchant. It
          is not a bank account and earns no interest. Providers&rsquo; charges
          may be taken from the amount paid out. Payout times depend on banks
          and payment providers.
        </p>
        <p>
          We may delay a payout while we look into suspected fraud, a disputed
          payment or incorrect bank details, or when the law requires it. We will
          tell the merchant why unless the law stops us.
        </p>
      </LegalSection>

      <LegalSection id="refunds" title="Refunds and problems with an order">
        <p>
          Customers should contact the merchant first, or report the problem in
          the WhatsApp chat. The merchant decides and pays refunds under its own
          policy and the law.
        </p>
        <p>
          If you were charged twice, or paid but the order is not marked paid,
          email <LegalEmail subject="Payment problem" /> with the order reference
          and we will check it with the payment provider.
        </p>
        <p>
          Nothing in these terms removes rights customers have under Nigerian
          consumer protection law.
        </p>
      </LegalSection>

      <LegalSection id="chargebacks" title="Chargebacks">
        <p>
          A chargeback is when a customer disputes a payment through their bank
          or the payment provider, and the money is taken back.
        </p>
        <ul>
          <li>
            We will tell the merchant about a chargeback and ask for proof of the
            order and delivery. Send it by the deadline we give, because the
            payment provider sets short time limits.
          </li>
          <li>
            If the customer is refunded, the merchant must repay us that amount,
            plus any penalty the payment provider charges us because of something
            the merchant did or failed to do.
          </li>
          <li>
            The merchant must repay within 7 days of our written request. We may
            instead take the amount from money we owe the merchant, and we will
            show how we worked it out.
          </li>
          <li>
            If it is not repaid in time, we may pause the store until it is, and
            use lawful means to recover the debt.
          </li>
        </ul>
        <p>
          The merchant does not have to repay a loss caused by our mistake or the
          payment provider&rsquo;s. If you think an amount is wrong, email{" "}
          <LegalEmail subject="Chargeback" /> and we will review it. This section
          still applies to earlier orders after an account is closed.
        </p>
      </LegalSection>

      <LegalSection id="fees" title="Packages and fees">
        <p>
          Some features are free and others may need a paid package. We will show
          the price and what is included before you choose one. We will give at
          least 30 days&rsquo; notice before raising the price of a package you
          are paying for, and you can leave it before the new price starts.
        </p>
        <p>
          If you connect your own WhatsApp number, Meta may charge you for
          messages. Those charges are separate from Confirmly&rsquo;s fees.
        </p>
      </LegalSection>

      <LegalSection id="not-allowed" title="What is not allowed">
        <p>You must not use Confirmly to:</p>
        <ul>
          <li>sell anything illegal, stolen, fake or banned by WhatsApp;</li>
          <li>commit fraud, launder money or mislead people;</li>
          <li>send spam, threats or abuse;</li>
          <li>get into other people&rsquo;s accounts or data;</li>
          <li>copy, overload, attack or try to get around our systems.</li>
        </ul>
      </LegalSection>

      <LegalSection id="automation" title="Automated replies and pictures">
        <p>
          Confirmly uses software, including AI, to understand order messages and
          create product pictures. It can make mistakes. Customers should check
          the order summary before paying. Merchants should check generated
          pictures before using them.
        </p>
      </LegalSection>

      <LegalSection id="availability" title="Availability">
        <p>
          We work to keep Confirmly running, but cannot promise it will never
          stop or have errors. It depends on others, including WhatsApp, payment
          providers, banks and internet services. We may change or remove
          features.
        </p>
      </LegalSection>

      <LegalSection id="content" title="Ownership">
        <p>
          Confirmly&rsquo;s software, name and design belong to Confirmly Limited.
          Merchants keep ownership of their names, logos, pictures and product
          details, and allow us to use them to run and show their store.
        </p>
      </LegalSection>

      <LegalSection id="ending" title="Closing or suspending an account">
        <p>
          Merchants can stop using Confirmly at any time and ask us to close
          their account. We may suspend or close an account that breaks these
          terms, puts others at risk, or when the law or a provider requires it.
          Where we can, we will give notice and a chance to fix the problem.
        </p>
        <p>
          Closing an account does not cancel orders already paid for. We will pay
          out money properly owed to the merchant, after any refunds, disputes
          and legal checks.
        </p>
      </LegalSection>

      <LegalSection id="liability" title="Responsibility for losses">
        <p>
          As far as the law allows, Confirmly is not responsible for a
          merchant&rsquo;s goods or delivery, for failures by WhatsApp, banks or
          other companies we do not control, or for lost profit or other indirect
          losses.
        </p>
        <p>
          We do not limit our responsibility for fraud, or for anything the law
          does not allow us to limit.
        </p>
      </LegalSection>

      <LegalSection id="privacy" title="Privacy">
        <p>
          Our{" "}
          <Link href="/privacy" className="font-semibold underline">
            Privacy Policy
          </Link>{" "}
          explains what personal information we collect and how to have it
          deleted.
        </p>
      </LegalSection>

      <LegalSection id="law" title="Law and disputes">
        <p>
          Please contact us first so we can try to settle any problem. These
          terms follow the laws of the Federal Republic of Nigeria, and disputes
          we cannot settle go to the Nigerian courts.
        </p>
      </LegalSection>

      <LegalSection id="changes" title="Changes and contact">
        <p>
          We may update these terms. We will change the date at the top, and tell
          merchants about important changes before they start. For questions,
          email Confirmly Limited at <LegalEmail />.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
