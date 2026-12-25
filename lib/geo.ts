import "server-only";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/db";
import { isValidPoint, parseCoordinates, type GeoPoint } from "@/lib/orders/distance-delivery";

/** Typed addresses can be turned into map points only with a Google Maps key. */
export function addressLookupConfigured(): boolean {
  return Boolean(env().GOOGLE_MAPS_API_KEY);
}

export interface Place extends GeoPoint {
  label: string;
}

/** Matches this broad (a whole state or city) are useless for a delivery price. */
const TOO_BROAD = new Set([
  "country",
  "administrative_area_level_1",
  "administrative_area_level_2",
  "locality",
]);

/** What the Google Maps phone app shares. The full link is in its redirect. */
const SHORT_MAP_LINK = /^https:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\/[\w-]+(?:\?\S*)?$/;

async function openShortLink(link: string): Promise<Place | null> {
  try {
    // Read the redirect without following it, so only Google is ever contacted.
    const res = await fetch(link, {
      redirect: "manual",
      signal: AbortSignal.timeout(4_000),
      cache: "no-store",
    });
    const point = parseCoordinates(res.headers.get("location") ?? "");
    return point && { ...point, label: `${point.latitude}, ${point.longitude}` };
  } catch {
    logger.warn("map link unavailable");
    return null;
  }
}

interface GeocodeResponse {
  status?: string;
  results?: Array<{
    formatted_address?: string;
    types?: string[];
    geometry?: { location?: { lat?: number; lng?: number } };
  }>;
}

/**
 * Finds what someone typed: coordinates, a Google Maps link, or (with a key) a
 * Nigerian address. Null when it can't be found precisely enough.
 */
export async function findPlace(input: string): Promise<Place | null> {
  const text = input.trim().slice(0, 300);
  if (text.length < 5) return null;
  const point = parseCoordinates(text);
  if (point) return { ...point, label: `${point.latitude}, ${point.longitude}` };

  if (SHORT_MAP_LINK.test(text)) return openShortLink(text);
  if (/^https?:/i.test(text)) return null;

  const key = env().GOOGLE_MAPS_API_KEY;
  if (!key) return null;
  try {
    const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
    url.search = new URLSearchParams({ address: text, components: "country:NG", key }).toString();
    const res = await fetch(url, { signal: AbortSignal.timeout(4_000), cache: "no-store" });
    const body = (await res.json()) as GeocodeResponse;
    if (body.status !== "OK") {
      if (body.status !== "ZERO_RESULTS") {
        logger.warn("address lookup failed", { status: body.status ?? res.status });
      }
      return null;
    }
    const hit = body.results?.[0];
    if (!hit || hit.types?.some((type) => TOO_BROAD.has(type))) return null;
    const found = {
      latitude: hit.geometry?.location?.lat,
      longitude: hit.geometry?.location?.lng,
    };
    if (!isValidPoint(found)) return null;
    return { ...found, label: (hit.formatted_address ?? text).slice(0, 200) };
  } catch {
    // Never log the error itself: it can contain the URL, and so the key.
    logger.warn("address lookup unavailable");
    return null;
  }
}

/** Remembers where to deliver, exactly as if the customer had shared a pin. */
export async function saveCustomerPlace(
  merchantId: string,
  waId: string,
  place: Place
): Promise<void> {
  await prisma.customer.updateMany({
    where: { merchantId, waId },
    data: {
      lastLatitude: place.latitude,
      lastLongitude: place.longitude,
      lastLocationLabel: place.label,
      lastLocationAt: new Date(),
    },
  });
}
