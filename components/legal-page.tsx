import type { ReactNode } from "react";
import { LandingNav } from "@/components/landing-nav";
import { LandingFooter } from "@/components/landing-footer";
import { SUPPORT_EMAIL } from "@/lib/contact";

// A monitored inbox, not the WhatsApp number: the ordering bot answers that.
export const LEGAL_CONTACT_EMAIL = SUPPORT_EMAIL;

/** Shared shell for the Privacy Policy and Terms of Service. */
export function LegalPage({
  title,
  lastUpdated,
  children,
}: {
  title: string;
  lastUpdated: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-[#fcfcfc] text-[#111827]">
      <LandingNav />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-20 pt-28 sm:px-6">
        <h1 className="text-3xl font-extrabold sm:text-4xl">{title}</h1>
        <p className="mt-3 text-sm text-gray-500">Last updated: {lastUpdated}</p>
        <div className="mt-10 space-y-10 leading-relaxed text-gray-700">{children}</div>
      </main>
      <LandingFooter />
    </div>
  );
}

export function LegalSection({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="text-xl font-bold text-[#111827]">{title}</h2>
      <div className="mt-3 space-y-3 [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-2">
        {children}
      </div>
    </section>
  );
}

export function LegalEmail({ subject }: { subject?: string }) {
  return (
    <a
      href={`mailto:${LEGAL_CONTACT_EMAIL}${subject ? `?subject=${encodeURIComponent(subject)}` : ""}`}
      className="break-words font-semibold underline"
    >
      {LEGAL_CONTACT_EMAIL}
    </a>
  );
}
