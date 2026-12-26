import "server-only";
import { AsyncLocalStorage } from "async_hooks";

/**
 * Request-scoped WhatsApp sender credentials.
 *
 * This is the composition-root seam for multi-tenant WhatsApp. The inner order
 * engine and commerce menu never mention phone numbers or tokens: they just
 * "send". The outer boundary (the webhook, a cron job, a dashboard action)
 * resolves which business owns the conversation, then runs the work inside
 * `runWithWaCreds(...)`. The Cloud API client (lib/whatsapp/client.ts) reads
 * the active creds here; when none are bound it falls back to the shared
 * Confirmly number in env. So existing call sites keep working unchanged.
 *
 * Node runtime only (webhook + crons use runtime = "nodejs"). AsyncLocalStorage
 * is not available on the edge runtime.
 */
export interface WaCreds {
  /** Graph API resource id of the phone number messages are sent from. */
  phoneNumberId: string;
  /** Bearer token with access to that number. */
  accessToken: string;
  /** Owning business, for logging/metrics. Absent for the shared number. */
  businessId?: string;
  /** Human-readable display number (for wa.me links); not required to send. */
  displayNumber?: string;
}

const store = new AsyncLocalStorage<{ creds: WaCreds | null }>();

/**
 * Runs `fn` with `creds` bound as the active WhatsApp sender. Null binds the
 * shared Confirmly number on purpose, which is not the same as nothing bound.
 */
export function runWithWaCreds<T>(creds: WaCreds | null, fn: () => T): T {
  return store.run({ creds }, fn);
}

/** The creds bound by the nearest enclosing runWithWaCreds, or null. */
export function currentWaCreds(): WaCreds | null {
  return store.getStore()?.creds ?? null;
}

/** True once a sender was chosen, even when it is the shared number. */
export function senderIsBound(): boolean {
  return store.getStore() !== undefined;
}

/**
 * Which stores this chat may show: a business's own number shows only its
 * stores; the shared number shows every open store.
 */
export function storeScope(): { active: true; businessId?: string } {
  const businessId = currentWaCreds()?.businessId;
  return { active: true, ...(businessId ? { businessId } : {}) };
}
