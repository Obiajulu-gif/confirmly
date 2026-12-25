"use client";

import { useState } from "react";
import { LocateFixed } from "lucide-react";
import { Button, Input } from "@/components/ui";

/** Store location box with a "use my current location" button. Submits `location`. */
export function StoreLocationField({
  latitude = null,
  longitude = null,
  label = "Store location",
}: {
  latitude?: number | null;
  longitude?: number | null;
  label?: string;
}) {
  const [location, setLocation] = useState(
    latitude != null && longitude != null
      ? `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`
      : ""
  );
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function locate() {
    if (!("geolocation" in navigator)) {
      setError("This browser can't share its location. Paste a Google Maps link instead.");
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocation(`${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`);
        setLocating(false);
      },
      () => {
        setError("Couldn't get your location. Allow location access, or paste a Google Maps link.");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15_000 }
    );
  }

  return (
    <div>
      <Input
        id="store-location"
        name="location"
        label={label}
        placeholder="6.5244, 3.3792 or a Google Maps link"
        value={location}
        onChange={(e) => setLocation(e.target.value)}
      />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button type="button" variant="secondary" onClick={locate} disabled={locating}>
          <LocateFixed className="h-4 w-4" aria-hidden />
          {locating ? "Finding you…" : "Use my current location"}
        </Button>
        {/^-?\d/.test(location) ? (
          <a
            href={`https://www.google.com/maps?q=${encodeURIComponent(location)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-medium text-brand-700 hover:underline"
          >
            Check on map
          </a>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="mt-1.5 text-sm text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
