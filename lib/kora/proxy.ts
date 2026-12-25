import "server-only";
import { fetch as undiciFetch, ProxyAgent } from "undici";
import { env } from "@/lib/env";

/**
 * Fixed outgoing IPs for Kora.
 *
 * Kora only accepts secret-key requests from whitelisted IPs, but Vercel's
 * outgoing IPs change. With `FIXIE_URL` set, Kora calls (and only those) go
 * through Fixie, whose two fixed IPs are the ones whitelisted with Kora.
 *
 * HTTPS is tunnelled (CONNECT), so Fixie never sees our key or the payload.
 * If Fixie is down the call fails: going direct would be refused by Kora.
 */

let cached: { url: string; agent: ProxyAgent } | null = null;

function proxyAgent(url: string): ProxyAgent {
  if (cached?.url !== url) cached = { url, agent: new ProxyAgent(url) };
  return cached.agent;
}

export interface KoraRequestInit {
  method: "GET" | "POST";
  headers: Record<string, string>;
  body?: string;
  signal: AbortSignal;
}

/** `fetch` for Kora: through Fixie when configured, direct otherwise. */
export async function koraFetch(
  url: string,
  init: KoraRequestInit
): Promise<{ ok: boolean; status: number; json(): Promise<unknown> }> {
  const proxyUrl = env().FIXIE_URL;
  if (!proxyUrl) return fetch(url, { ...init, cache: "no-store" });
  try {
    // undici's own fetch: Node's built-in one may be a different undici
    // version, and those cannot share an agent.
    return await undiciFetch(url, { ...init, dispatcher: proxyAgent(proxyUrl) });
  } catch (err) {
    // "fetch failed" hides the reason (bad login, quota used up, ...).
    const cause = err instanceof Error && err.cause instanceof Error ? err.cause : err;
    throw new Error(
      `via Fixie: ${cause instanceof Error ? cause.message : "request failed"}`,
      { cause: err }
    );
  }
}
