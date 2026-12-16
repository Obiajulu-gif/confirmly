import "server-only";
import { env, requireEnv } from "@/lib/env";
import { logger } from "@/lib/logger";

/**
 * GIG Logistics (GIGL) third-party courier client.
 *
 * Auth is a JWT fetched from POST /login and cached server-side (never logged,
 * never sent to a browser). Subsequent calls pass it in the `access-token`
 * header. All credentials come from the env — GIGL_PASSWORD is a secret.
 *
 * Opt-in: with GIGL_EMAIL / GIGL_PASSWORD unset, giglConfigured() is false and
 * callers skip courier booking (falling back to merchant delivery zones).
 *
 * Endpoints (see https://gig-logistics.readme.io):
 *   POST /login                 — auth
 *   POST /price/v3              — quote
 *   POST /capture/preshipment  — book, returns Waybill
 *   GET  /track/mobileShipment — track by waybill
 *   GET  /localstations/get    — station directory
 */

export class GiglError extends Error {
  constructor(
    message: string,
    public readonly status: number | null,
    public readonly body: string | null = null
  ) {
    super(message);
    this.name = "GiglError";
  }
}

/** True when GIGL credentials are present, so courier features can show. */
export function giglConfigured(): boolean {
  const e = env();
  return Boolean(e.GIGL_EMAIL && e.GIGL_PASSWORD);
}

// --- auth --------------------------------------------------------------------

let cachedToken: { token: string; expiresAt: number } | null = null;

export function clearGiglTokenCache() {
  cachedToken = null;
}

/** Reads the JWT `exp` (seconds) if present, else null. */
function jwtExpiryMs(token: string): number | null {
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    ) as { exp?: number };
    return typeof json.exp === "number" ? json.exp * 1000 : null;
  } catch {
    return null;
  }
}

/**
 * Pulls the access token out of GIGL's login response. The documented shape is
 * `{ success, data: { data: { "access-token" } } }` but is inconsistent across
 * docs, so search both the nested and flat positions.
 */
function extractToken(json: unknown): string | null {
  const root = json as Record<string, unknown>;
  const outer = root?.data as Record<string, unknown> | undefined;
  const inner = outer?.data as Record<string, unknown> | undefined;
  const candidate =
    (inner?.["access-token"] as string | undefined) ??
    (outer?.["access-token"] as string | undefined) ??
    (root?.["access-token"] as string | undefined);
  return typeof candidate === "string" && candidate.length > 0
    ? candidate
    : null;
}

export async function getGiglToken(): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt) {
    return cachedToken.token;
  }
  const e = requireEnv("GIGL_EMAIL", "GIGL_PASSWORD");
  const res = await fetch(`${e.GIGL_BASE_URL}/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: e.GIGL_EMAIL, password: e.GIGL_PASSWORD }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    throw new GiglError(`login failed: HTTP ${res.status}`, res.status);
  }
  const json = await res.json().catch(() => null);
  const token = extractToken(json);
  if (!token) {
    throw new GiglError("login failed: no access-token in response", res.status);
  }
  // Refresh a minute before the JWT expires; default to 12h when unparseable.
  const expMs = jwtExpiryMs(token);
  cachedToken = {
    token,
    expiresAt: (expMs ?? Date.now() + 12 * 60 * 60 * 1000) - 60_000,
  };
  return token;
}

/**
 * Authenticated GIGL call. Returns the inner `data.data` payload (GIGL wraps
 * everything in `{ data: { data: <payload> } }`). Retries once after clearing
 * the token cache when the first attempt is a 401.
 */
export async function giglRequest<T>(
  path: string,
  init: { method?: string; body?: unknown; query?: Record<string, string> } = {}
): Promise<T> {
  const e = env();
  const url = new URL(`${e.GIGL_BASE_URL}${path}`);
  for (const [k, v] of Object.entries(init.query ?? {})) {
    url.searchParams.set(k, v);
  }

  const call = async (token: string) =>
    fetch(url, {
      method: init.method ?? "GET",
      headers: {
        "access-token": token,
        "Content-Type": "application/json",
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(25_000),
    });

  let res = await call(await getGiglToken());
  if (res.status === 401) {
    clearGiglTokenCache();
    res = await call(await getGiglToken());
  }

  const text = await res.text();
  if (!res.ok) {
    logger.warn("gigl request failed", { path, status: res.status });
    throw new GiglError(`HTTP ${res.status}`, res.status, text.slice(0, 300));
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new GiglError(`invalid JSON from GIGL`, res.status, text.slice(0, 300));
  }
  // Unwrap { data: { data: payload } }; fall back to { data } then the root.
  const root = json as Record<string, unknown>;
  const outer = root?.data as Record<string, unknown> | undefined;
  const inner = outer?.data;
  return (inner ?? outer ?? root) as T;
}

// --- domain types ------------------------------------------------------------

export interface LatLng {
  Latitude: number;
  Longitude: number;
}

export interface GiglShipmentItem {
  Quantity: number;
  /** 1 = regular, 0 = other (per GIGL enum). */
  ShipmentType: number;
  /** Weight in kg. GIGL rejects an item without it (HTTP 400). */
  Weight: number;
  /** This GIGL account bills by CBM, so items must be volumetric with dims. */
  IsVolumetric: boolean;
  /** Dimensions in cm, required when IsVolumetric is true. */
  Length: number;
  Width: number;
  Height: number;
  ItemName?: string;
  Description?: string;
  Value?: number;
}

export interface GiglPriceRequest {
  SenderLocation: LatLng;
  ReceiverLocation: LatLng;
  /** 0 or 1 per GIGL. */
  PickUpOptions: number;
  ShipmentItems: GiglShipmentItem[];
  SenderAddress?: string;
  ReceiverAddress?: string;
  VehicleType?: number;
}

export interface GiglPrice {
  GrandTotal: number;
  DeliveryPrice?: number;
  Vat?: number;
  Discount?: number;
  InsurancePrice?: number;
  SurchargeFee?: number;
}

export interface GiglStation {
  StationId: number;
  StationName: string;
  StationCode: string;
  StateName: string;
  StationPickupPrice?: number;
}

// --- operations --------------------------------------------------------------

export function getGiglPrice(body: GiglPriceRequest): Promise<GiglPrice> {
  return giglRequest<GiglPrice>("/price/v3", { method: "POST", body });
}

export interface GiglBookRequest {
  SenderDetails: Record<string, unknown>;
  ReceiverDetails: Record<string, unknown>;
  ShipmentDetails: Record<string, unknown>;
  ShipmentItems: GiglShipmentItem[];
}

export interface GiglBookResult {
  Waybill: string;
  [key: string]: unknown;
}

export function bookGiglShipment(
  body: GiglBookRequest
): Promise<GiglBookResult> {
  return giglRequest<GiglBookResult>("/capture/preshipment", {
    method: "POST",
    body,
  });
}

export interface GiglTracking {
  Waybill: string;
  MobileShipmentTrackings: Array<{
    DateTime: string;
    Status: string;
    ScanStatusReason?: string;
  }>;
}

export function trackGiglShipment(waybill: string): Promise<GiglTracking[]> {
  return giglRequest<GiglTracking[]>("/track/mobileShipment", {
    query: { Waybill: waybill },
  });
}

export function listGiglStations(): Promise<GiglStation[]> {
  return giglRequest<GiglStation[]>("/localstations/get");
}
