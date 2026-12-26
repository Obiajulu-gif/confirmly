"use client";

import { startTransition, useActionState } from "react";
import { StoreLocationField } from "@/components/store-location-field";
import { Button, Input } from "@/components/ui";
import { saveStoreLocationAction } from "./actions";

/** Where deliveries start: used for distance fees and for courier pickup. */
export function StoreLocationForm({
  latitude,
  longitude,
  address,
  phone,
}: {
  latitude: number | null;
  longitude: number | null;
  address: string | null;
  phone: string | null;
}) {
  const [state, action, pending] = useActionState(saveStoreLocationAction, {
    error: null,
    ok: false,
  });
  return (
    <form
      action={action}
      onSubmit={(event) => {
        // Submit without React clearing the boxes, so nothing is retyped.
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        startTransition(() => action(form));
      }}
      className="space-y-4"
    >
      <StoreLocationField latitude={latitude} longitude={longitude} label="Location on the map" />
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          id="store-address"
          name="address"
          label="Address"
          defaultValue={address ?? ""}
          placeholder="12 Allen Avenue, Ikeja"
          maxLength={200}
        />
        <Input
          id="store-phone"
          name="phone"
          type="tel"
          label="Phone for the rider"
          defaultValue={phone ?? ""}
          placeholder="+234 803 123 4567"
          maxLength={20}
        />
      </div>
      {state.error ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.ok ? (
        <p className="text-sm text-emerald-700" role="status">
          Store location saved. {state.note}
        </p>
      ) : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}
