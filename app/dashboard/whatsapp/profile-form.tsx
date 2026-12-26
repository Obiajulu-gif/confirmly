"use client";

import { useState } from "react";
import { Button, Input } from "@/components/ui";

/** Photo, about, description and greeting for the merchant's own number. */
export function NumberProfileForm({
  photoUrl,
  about,
  description,
  welcome,
  welcomePlaceholder,
}: {
  photoUrl: string | null;
  about: string;
  description: string;
  welcome: string;
  welcomePlaceholder: string;
}) {
  const [preview, setPreview] = useState(photoUrl);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(form: HTMLFormElement) {
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch("/api/whatsapp/profile", { method: "POST", body: new FormData(form) });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setResult(
        res.ok
          ? { ok: true, text: "Saved. WhatsApp can take a few minutes to show a new photo." }
          : { ok: false, text: data.error ?? "Could not save. Use a photo smaller than 4 MB." }
      );
    } catch {
      setResult({ ok: false, text: "No connection. Try again." });
    } finally {
      setBusy(false);
    }
  }

  const area =
    "w-full rounded-lg border border-ink-900/10 bg-surface-raised px-3 py-2.5 text-ink-900 placeholder:text-ink-500/60 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25";

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save(event.currentTarget);
      }}
    >
      <div className="flex items-center gap-4">
        <div className="h-20 w-20 shrink-0 overflow-hidden rounded-full border border-ink-900/10 bg-ink-900/5">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="Profile photo" className="h-full w-full object-cover" />
          ) : null}
        </div>
        <label className="block min-w-0 text-sm" htmlFor="wa-photo">
          <span className="mb-1.5 block font-medium text-ink-700">Profile photo</span>
          <input
            id="wa-photo"
            name="photo"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="block w-full text-sm text-ink-500"
            onChange={(event) => {
              const file = event.target.files?.[0];
              setPreview(file ? URL.createObjectURL(file) : photoUrl);
            }}
          />
          <span className="mt-1 block text-ink-500">A square picture works best.</span>
        </label>
      </div>
      <Input
        id="wa-about"
        name="about"
        label="About"
        defaultValue={about}
        maxLength={139}
        placeholder="Quality fabrics, delivered across Lagos"
      />
      <label className="block text-sm" htmlFor="wa-description">
        <span className="mb-1.5 block font-medium text-ink-700">Business description</span>
        <textarea id="wa-description" name="description" rows={3} maxLength={512} defaultValue={description} className={area} />
      </label>
      <label className="block text-sm" htmlFor="wa-welcome">
        <span className="mb-1.5 block font-medium text-ink-700">Welcome message</span>
        <textarea
          id="wa-welcome"
          name="welcome"
          rows={3}
          maxLength={600}
          defaultValue={welcome}
          placeholder={welcomePlaceholder}
          className={area}
        />
        <span className="mt-1 block text-ink-500">
          Customers see this when they start a chat. Leave it empty to use ours.
        </span>
      </label>
      {result ? (
        <p role={result.ok ? "status" : "alert"} className={`text-sm ${result.ok ? "text-emerald-700" : "text-red-700"}`}>
          {result.text}
        </p>
      ) : null}
      <Button type="submit" disabled={busy}>
        {busy ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}
