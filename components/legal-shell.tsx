import Link from "next/link";
import { ConfirmlyLogo } from "@/components/logo";
import { LandingFooter } from "@/components/landing-footer";

/** Shared chrome for the Privacy and Terms pages: brand header, readable
 *  prose column and the standard landing footer. */
export function LegalShell({
  title,
  updated,
  children,
}: {
  title: string;
  updated: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-[#fcfcfc] text-[#16232e]">
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between px-4 py-4 sm:px-6">
          <Link href="/" aria-label="Confirmly home">
            <ConfirmlyLogo tone="light" />
          </Link>
          <Link href="/" className="text-sm font-semibold text-gray-600 transition hover:text-[#17c19a]">
            ← Back to home
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl px-4 py-14 sm:px-6">
        <h1 className="text-3xl font-extrabold tracking-tight text-[#111827] sm:text-4xl">
          {title}
        </h1>
        <p className="mt-2 text-sm text-gray-500">Last updated: {updated}</p>
        <div className="legal-prose mt-10 space-y-8 text-[15px] leading-relaxed text-gray-700">
          {children}
        </div>
      </main>

      <LandingFooter />
    </div>
  );
}

/** A titled section with an anchor id, used by both legal pages. */
export function LegalSection({
  id,
  heading,
  children,
}: {
  id?: string;
  heading: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="text-xl font-bold text-[#111827]">{heading}</h2>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}
