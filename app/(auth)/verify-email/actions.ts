"use server";

import { getSession, issueEmailVerification } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";

export interface ResendState {
  message: string | null;
  error: string | null;
}

/** Re-sends the verification email to the signed-in user. */
export async function resendVerificationAction(): Promise<ResendState> {
  const session = await getSession();
  if (!session) return { message: null, error: "Please sign in first." };

  const limited = rateLimit(`verify-resend:${session.userId}`, {
    limit: 3,
    windowMs: 15 * 60_000,
  });
  if (!limited.ok) {
    return {
      message: null,
      error: `Too many requests. Try again in ${limited.retryAfterSeconds}s.`,
    };
  }

  try {
    const user = await prisma.user.findUnique({ where: { id: session.userId } });
    if (!user) return { message: null, error: "Account not found." };
    if (user.emailVerified) {
      return { message: "Your email is already verified.", error: null };
    }
    await issueEmailVerification({
      id: user.id,
      email: user.email,
      name: user.name,
    });
    return {
      message: "Verification email sent. Check your inbox (and spam).",
      error: null,
    };
  } catch {
    return {
      message: null,
      error: "Could not send right now. Please try again later.",
    };
  }
}
