"use server";

import { createHash, randomBytes } from "crypto";
import { hash } from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { clientIp, sharedRateLimit } from "@/lib/shared-rate-limit";
import { isEmailConfigured, passwordResetEmail, sendEmail } from "@/lib/email";

export interface ForgotState {
  message: string | null;
  error: string | null;
  done: boolean;
}

const RESET_TTL_MS = 30 * 60_000;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function requestResetAction(
  _prev: ForgotState,
  formData: FormData
): Promise<ForgotState> {
  const email = z
    .string()
    .email()
    .safeParse(formData.get("email"));
  if (!email.success) {
    return { message: null, error: "Enter a valid email address.", done: false };
  }
  const byIp = await sharedRateLimit(`reset-ip:${await clientIp()}`, {
    limit: 20,
    windowMs: 15 * 60_000,
  });
  const limited = byIp.ok
    ? await sharedRateLimit(`reset:${email.data.toLowerCase()}`, {
        limit: 3,
        windowMs: 15 * 60_000,
      })
    : byIp;
  if (!limited.ok) {
    return {
      message: null,
      error: `Too many requests. Try again in ${limited.retryAfterSeconds}s.`,
      done: false,
    };
  }

  const user = await prisma.user.findUnique({
    where: { email: email.data.toLowerCase() },
  });
  if (user) {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + RESET_TTL_MS);
    await prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: hashToken(token), expiresAt },
    });
    const link = `${env().APP_URL}/forgot-password?token=${token}`;
    if (isEmailConfigured()) {
      const mail = passwordResetEmail({ link, expiresAt });
      await sendEmail({ to: user.email, ...mail });
    } else {
      // No email provider configured — log the link for the operator to relay.
      logger.info("password reset link issued", { resetUrl: link });
    }
  }
  return {
    message:
      "If an account exists for that email, a reset link is on its way. Check your inbox (and spam).",
    error: null,
    done: false,
  };
}

const resetSchema = z
  .object({
    token: z.string().min(20),
    password: z.string().min(8).max(100),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: "Passwords do not match",
  });

export async function resetPasswordAction(
  _prev: ForgotState,
  formData: FormData
): Promise<ForgotState> {
  const parsed = resetSchema.safeParse({
    token: formData.get("token"),
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  });
  if (!parsed.success) {
    return {
      message: null,
      error: parsed.error.issues[0]?.message ?? "Check your input.",
      done: false,
    };
  }
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashToken(parsed.data.token) },
  });
  if (!record || record.usedAt || record.expiresAt < new Date()) {
    return {
      message: null,
      error: "This reset link is invalid or has expired. Request a new one.",
      done: false,
    };
  }
  const now = new Date();
  await prisma.$transaction([
    prisma.user.update({
      where: { id: record.userId },
      data: {
        passwordHash: await hash(parsed.data.password, 12),
        // Signs out every device, including anyone who got in before the reset.
        sessionsValidFrom: now,
      },
    }),
    // Opening the emailed link proves they own the address.
    prisma.user.updateMany({
      where: { id: record.userId, emailVerified: null },
      data: { emailVerified: now },
    }),
    // Older links for this account stop working too.
    prisma.passwordResetToken.updateMany({
      where: { userId: record.userId, usedAt: null },
      data: { usedAt: now },
    }),
  ]);
  return {
    message: "Password updated. You can now log in with your new password.",
    error: null,
    done: true,
  };
}
