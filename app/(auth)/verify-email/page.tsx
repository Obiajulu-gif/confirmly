import Link from "next/link";
import { AuthShell } from "../auth-shell";
import { getSession, verifyEmailToken } from "@/lib/auth";
import { ResendVerification } from "./resend";

export const metadata = { title: "Verify email" };
export const dynamic = "force-dynamic";

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  const session = await getSession();

  // With a token: consume it and show the result.
  if (token) {
    const ok = await verifyEmailToken(token);
    return (
      <AuthShell
        title={ok ? "Email confirmed" : "Link invalid or expired"}
        subtitle={
          ok
            ? "Your email address is verified. You're all set."
            : "This verification link is invalid or has expired."
        }
      >
        <div className="mt-6 space-y-3">
          <Link
            href={session ? "/dashboard" : "/login"}
            className="block w-full rounded-lg bg-brand-600 px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-brand-700"
          >
            {session ? "Go to dashboard" : "Log in"}
          </Link>
          {!ok && <ResendVerification signedIn={Boolean(session)} />}
        </div>
      </AuthShell>
    );
  }

  // No token: prompt to check inbox, offer resend.
  return (
    <AuthShell
      title="Confirm your email"
      subtitle="We sent a confirmation link to your email. Click it to verify your account."
    >
      <div className="mt-6 space-y-3">
        <ResendVerification signedIn={Boolean(session)} />
        <Link
          href={session ? "/dashboard" : "/login"}
          className="block text-center text-sm font-semibold text-brand-700 hover:underline"
        >
          {session ? "Back to dashboard" : "Back to log in"}
        </Link>
      </div>
    </AuthShell>
  );
}
