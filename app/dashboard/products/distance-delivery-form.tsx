"use client";

import { useActionState } from "react";
import { Button, Input } from "@/components/ui";
import { saveDistanceDeliveryAction, type DistanceDeliveryState } from "./actions";

const initial: DistanceDeliveryState = { error: null, ok: false };

/**
 * Distance pricing settings: base fee, per-km rate and an
 * optional maximum distance. Customers who share a WhatsApp location pin are
 * then quoted base + rate × km automatically.
 */
export function DistanceDeliveryForm({
  current,
}: {
  current: {
    hasLocation: boolean;
    baseFeeNaira: number | null;
    perKmNaira: number | null;
    maxKm: number | null;
    enabled: boolean;
  };
}) {
  const [state, action, pending] = useActionState(saveDistanceDeliveryAction, initial);
  if (!current.hasLocation) {
    return <p className="text-sm text-ink-500">Save your store location first.</p>;
  }

  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Input
          name="baseFeeNaira"
          type="number"
          min={0}
          step="1"
          label="Base fee (NGN)"
          required
          defaultValue={current.baseFeeNaira ?? ""}
          placeholder="1000"
        />
        <Input
          name="perKmNaira"
          type="number"
          min={0}
          step="1"
          label="Per km (NGN)"
          required
          defaultValue={current.perKmNaira ?? ""}
          placeholder="150"
        />
        <Input
          name="maxKm"
          type="number"
          min={0.5}
          step="0.5"
          label="Max distance (km, optional)"
          defaultValue={current.maxKm ?? ""}
          placeholder="25"
        />
      </div>
      <p className="text-xs text-ink-500">
        The fee is the base fee plus the per km fee for each km. We measure in a straight
        line, so roads can be a little longer.
      </p>

      {state.error ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.ok ? (
        <p className="text-sm text-emerald-700" role="status">
          Delivery settings saved.
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : current.enabled ? "Save changes" : "Turn on distance pricing"}
        </Button>
        {current.enabled ? (
          <Button
            type="submit"
            name="intent"
            value="disable"
            variant="secondary"
            formNoValidate
            disabled={pending}
          >
            Turn off
          </Button>
        ) : null}
      </div>
    </form>
  );
}
