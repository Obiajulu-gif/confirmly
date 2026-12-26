"use client";

import { useState } from "react";
import { LocateFixed } from "lucide-react";
import { Button, Input } from "@/components/ui";
import { shareLocationAction } from "./actions";

export function ShareLocation({ token, addressLookup }: { token: string; addressLookup: boolean }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  async function save(location: string) {
    setState("busy");
    setError(null);
    const result = await shareLocationAction(token, location).catch(() => ({
      error: "No connection. Try again.",
    }));
    setError(result.error);
    setState(result.error ? "idle" : "done");
  }

  function locate() {
    if (!("geolocation" in navigator)) {
      setError("This browser can't share its location. Paste a Google Maps link below.");
      return;
    }
    setState("busy");
    setError(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => void save(`${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}`),
      () => {
        setState("idle");
        setError("Couldn't get your location. Allow location access and try again, or paste a Google Maps link below.");
      },
      { enableHighAccuracy: true, timeout: 15_000 }
    );
  }

  if (state === "done") {
    return (
      <div role="status" className="rounded-lg bg-emerald-50 p-4 text-emerald-900">
        <p className="font-semibold">Location saved</p>
        <p className="mt-1 text-sm">
          Go back to WhatsApp, choose &quot;My exact location&quot; and tap Continue.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Button type="button" onClick={locate} disabled={state === "busy"} className="w-full py-3 text-base">
        <LocateFixed className="h-5 w-5" aria-hidden />
        {state === "busy" ? "Saving…" : "Use my current location"}
      </Button>
      {error ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}
      <form
        className="space-y-3 border-t border-ink-900/10 pt-6"
        onSubmit={(event) => {
          event.preventDefault();
          void save(String(new FormData(event.currentTarget).get("place") ?? ""));
        }}
      >
        <Input
          id="place"
          name="place"
          label={addressLookup ? "Somewhere else? Type the address or paste a Google Maps link" : "Somewhere else? Paste a Google Maps link"}
          maxLength={300}
          required
        />
        <Button type="submit" variant="secondary" disabled={state === "busy"}>
          Use this place
        </Button>
      </form>
    </div>
  );
}
