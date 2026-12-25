"use client";

import { useActionState } from "react";
import { resendVerificationAction, type ResendState } from "./actions";

const initial: ResendState = { message: null, error: null };

/** Resend-verification button. Only useful when signed in. */
export function ResendVerification({ signedIn }: { signedIn: boolean }) {
  const [state, action, pending] = useActionState(
    resendVerificationAction,
    initial
  );

  if (!signedIn) {
    return (
      <p className="text-center text-sm text-ink-500">
        Sign in to resend the verification email.
      </p>
    );
  }

  return (
    <form action={action} className="space-y-2">
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-lg border border-ink-200 bg-white px-4 py-2.5 text-sm font-semibold text-ink-800 hover:bg-ink-50 disabled:opacity-60"
      >
        {pending ? "Sending…" : "Resend verification email"}
      </button>
      {state.message && (
        <p className="text-center text-sm text-emerald-700">{state.message}</p>
      )}
      {state.error && (
        <p className="text-center text-sm text-red-600">{state.error}</p>
      )}
    </form>
  );
}
