import Link from "next/link";
import { AuthShell } from "../auth-shell";
import { LoginForm } from "./login-form";
import { GoogleButton } from "../google-button";
import { googleAuthConfigured } from "@/lib/auth";

export const metadata = { title: "Log in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;
  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to manage orders, products and conversations."
      footer={
        <p className="text-center text-sm text-ink-500">
          New to Confirmly?{" "}
          <Link
            href="/signup"
            className="font-semibold text-brand-700 hover:underline"
          >
            Create a business account
          </Link>
        </p>
      }
    >
      {error === "google" && (
        <p
          role="alert"
          className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-100"
        >
          Google sign-in failed. Try again or use your email and password.
        </p>
      )}
      <LoginForm next={next} />
      {googleAuthConfigured() && <GoogleButton next={next} />}
    </AuthShell>
  );
}
