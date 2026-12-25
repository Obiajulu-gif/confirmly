import type { Metadata } from "next";
import { LegalEmail, LegalPage, LegalSection } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "What personal information Confirmly collects, why, who it is shared with, and how to ask for a copy or deletion.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" lastUpdated="25 December 2026">
      <LegalSection id="who-we-are" title="Who we are">
        <p>
          Confirmly is run by Confirmly Limited in Nigeria. We help
          businesses (&ldquo;merchants&rdquo;) take orders on WhatsApp,
          confirm payments and send receipts.
        </p>
        <p>
          This policy covers merchants and their staff, customers who order
          from a merchant through Confirmly, and visitors to our website.
          Merchants also use their customers&rsquo; order details to run
          their own business, and are responsible for how they do so.
        </p>
      </LegalSection>

      <LegalSection id="what-we-collect" title="What we collect">
        <p>
          <strong>If you order from a merchant:</strong>
        </p>
        <ul>
          <li>your WhatsApp number and WhatsApp profile name;</li>
          <li>
            the messages you exchange with the store through Confirmly;
          </li>
          <li>your orders, delivery address and order notes;</li>
          <li>your location, only if you choose to share a pin;</li>
          <li>your email address, if you give it;</li>
          <li>
            payment details such as the amount, reference, method and status.
            We do not store card numbers or PINs;
          </li>
          <li>reviews you leave and problems you report.</li>
        </ul>
        <p>
          <strong>If you are a merchant or staff member:</strong>
        </p>
        <ul>
          <li>
            your name, email address and password (stored only in scrambled,
            hashed form);
          </li>
          <li>
            your business name, address, phone number, logo, products and
            delivery settings;
          </li>
          <li>the bank account details used to pay you;</li>
          <li>
            if we ask you to confirm who you are: your name, date of birth and
            BVN or NIN. We use the number for the check and keep only its last
            four digits and the result;
          </li>
          <li>a record of important actions taken in your account;</li>
          <li>
            if you connect your own WhatsApp Business number, the account
            and number identifiers, and the access you grant us so that we
            can send and receive messages for you.
          </li>
        </ul>
        <p>
          <strong>If you visit our website:</strong> a sign-in cookie if you
          have an account, and information collected by the Meta Pixel (see{" "}
          <a href="#cookies" className="font-semibold underline">
            Cookies and the Meta Pixel
          </a>
          ).
        </p>
      </LegalSection>

      <LegalSection id="how-we-use-it" title="How we use it">
        <ul>
          <li>to take, price, deliver and keep track of orders;</li>
          <li>to check payments, issue receipts and pay merchants;</li>
          <li>to send order updates and answer support requests;</li>
          <li>to keep accounts secure and prevent fraud;</li>
          <li>to fix problems, improve Confirmly and measure our adverts;</li>
          <li>to meet our legal, tax and accounting duties.</li>
        </ul>
        <p>
          We do this because it is needed to provide the service you asked
          for, because the law requires it, because we have a fair business
          reason such as preventing fraud, or because you agreed.
        </p>
        <p>We do not sell your personal information.</p>
      </LegalSection>

      <LegalSection id="whatsapp" title="WhatsApp and Meta information">
        <p>
          We receive WhatsApp messages and account information through
          Meta&rsquo;s WhatsApp Business Platform. We use it only to run the
          ordering and support service for the merchant you are dealing with.
          Merchants can see only their own stores&rsquo; customers and
          conversations.
        </p>
        <p>
          Meta also handles this information under its own terms and privacy
          policy.
        </p>
      </LegalSection>

      <LegalSection id="sharing" title="Who we share it with">
        <ul>
          <li>
            <strong>The merchant you order from</strong>, so they can fulfil
            your order.
          </li>
          <li>
            <strong>Meta</strong>, to deliver WhatsApp messages and measure
            our website and adverts.
          </li>
          <li>
            <strong>Licensed payment providers</strong>, to collect and confirm
            payments, pay merchants, and check a merchant&rsquo;s BVN or NIN.
          </li>
          <li>
            <strong>NVIDIA</strong>, whose AI service helps us understand
            the order in a typed message and create product pictures. We
            send the message text, not your phone number, unless you typed
            it in the message.
          </li>
          <li>
            <strong>Hosting, storage and email companies</strong>, including
            Vercel and Resend, who run parts of our service.
          </li>
          <li>
            <strong>Google</strong>, whose map service finds an address you
            type so we can work out the delivery fee.
          </li>
          <li>
            <strong>Delivery companies</strong>, if your order is sent
            through one.
          </li>
          <li>
            <strong>Authorities</strong>, when the law requires it.
          </li>
        </ul>
        <p>
          Some of these companies process information outside Nigeria. When
          that happens, we rely on the safeguards allowed by Nigerian data
          protection law.
        </p>
      </LegalSection>

      <LegalSection id="cookies" title="Cookies and the Meta Pixel">
        <p>
          We use cookies to keep merchants signed in and remember the branch
          they are viewing. Our website also uses the Meta Pixel, which tells
          Meta which pages were visited so we can measure our adverts. You
          can block cookies in your browser and manage advert settings in
          your Facebook or Instagram account.
        </p>
      </LegalSection>

      <LegalSection id="how-long" title="How long we keep it">
        <p>
          We keep information while your account is active or while it is
          needed for orders, refunds and disputes. We keep payment and order
          records for longer where tax, accounting or other laws require it.
        </p>
      </LegalSection>

      <LegalSection id="security" title="How we protect it">
        <p>
          Our website uses encrypted connections, passwords are hashed, and
          staff can see only the stores they have been given access to. No
          system is perfectly secure, but we will tell you and the regulator
          about a serious breach where the law requires it.
        </p>
      </LegalSection>

      <LegalSection id="your-rights" title="Your rights">
        <p>
          Under the Nigeria Data Protection Act 2023, you can ask us for a
          copy of your information, to correct or delete it, to stop or
          limit some uses of it, or to move it elsewhere. You can withdraw
          consent at any time. You can also complain to the Nigeria Data
          Protection Commission.
        </p>
      </LegalSection>

      <LegalSection id="delete-your-data" title="How to delete your data">
        <ul>
          <li>
            Email{" "}
            <LegalEmail subject="Delete my data" />{" "}
            with the subject &ldquo;Delete my data&rdquo;.
          </li>
          <li>
            Include the WhatsApp number you ordered with. Merchants should
            write from their account email address.
          </li>
          <li>
            We will check the request is really from you, then delete your
            information within 30 days.
          </li>
        </ul>
        <p>
          If the law requires us to keep some records, such as payment
          records, we will tell you what we are keeping and why.
        </p>
      </LegalSection>

      <LegalSection id="children" title="Children">
        <p>
          Confirmly is not meant for anyone under 18. If you think a child
          has given us information, please contact us and we will delete it.
        </p>
      </LegalSection>

      <LegalSection id="changes" title="Changes and contact">
        <p>
          If we change this policy we will update this page and the date at
          the top. For any privacy question, email Confirmly Limited at{" "}
          <LegalEmail />.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
