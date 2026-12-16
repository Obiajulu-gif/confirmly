"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

/**
 * Lets a merchant set their store coordinates. Pasting a "lat, lng" pair (or a
 * Google Maps right-click coordinate) into the latitude field splits it across
 * both boxes. These coordinates are the GIGL courier pickup origin.
 */
export function StoreLocationWidget({
  latitude,
  longitude,
  address,
}: {
  latitude: number | null;
  longitude: number | null;
  address: string | null;
}) {
  const router = useRouter();
  const [lat, setLat] = useState(latitude?.toString() ?? "");
  const [lng, setLng] = useState(longitude?.toString() ?? "");
  const [addr, setAddr] = useState(address ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  function onLatInput(value: string) {
    const m = value.match(/(-?\d{1,3}\.\d+)[,\s]+(-?\d{1,3}\.\d+)/);
    if (m) {
      setLat(m[1]!);
      setLng(m[2]!);
    } else {
      setLat(value);
    }
  }

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/store-location", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          latitude: Number(lat),
          longitude: Number(lng),
          address: addr,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.ok) {
        setMsg("Store location saved. Courier delivery can now be quoted.");
        router.refresh();
      } else {
        setMsg(`Failed: ${data.error ?? res.statusText}`);
      }
    } catch {
      setMsg("Failed: network error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-500">
        Your shop&apos;s exact spot. Used as the GIG Logistics courier pickup
        point and for distance-based delivery pricing. In Google Maps,
        right-click your shop and click the <code>lat, lng</code> at the top of
        the menu to copy it, then paste into Latitude.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          <span className="mb-1 block text-xs uppercase tracking-wide text-ink-500">
            Latitude
          </span>
          <input
            inputMode="decimal"
            value={lat}
            onChange={(e) => onLatInput(e.target.value)}
            placeholder="6.6018"
            className="w-full rounded-lg border border-ink-900/10 bg-surface px-3 py-2 text-sm"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-xs uppercase tracking-wide text-ink-500">
            Longitude
          </span>
          <input
            inputMode="decimal"
            value={lng}
            onChange={(e) => setLng(e.target.value)}
            placeholder="3.3515"
            className="w-full rounded-lg border border-ink-900/10 bg-surface px-3 py-2 text-sm"
          />
        </label>
      </div>
      <label className="block text-sm">
        <span className="mb-1 block text-xs uppercase tracking-wide text-ink-500">
          Street address (optional)
        </span>
        <input
          value={addr}
          onChange={(e) => setAddr(e.target.value)}
          placeholder="12 Allen Avenue, Ikeja, Lagos"
          className="w-full rounded-lg border border-ink-900/10 bg-surface px-3 py-2 text-sm"
        />
      </label>
      <Button disabled={busy} onClick={save}>
        {busy ? "Saving…" : "Save store location"}
      </Button>
      {msg ? (
        <p role="status" className="text-sm text-ink-500">
          {msg}
        </p>
      ) : null}
    </div>
  );
}
