"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge, Button } from "@/components/ui";
import { formatNaira } from "@/lib/money";

export interface ShipmentView {
  id: string;
  status: string;
  waybill: string | null;
  priceKobo: number | null;
  bookedAt: string | null;
  trackings: { statusCode: string; reason: string | null; occurredAt: string | null }[];
}

function tone(status: string) {
  if (status === "DELIVERED") return "success" as const;
  if (status === "CANCELLED" || status === "FAILED") return "danger" as const;
  return "info" as const;
}

export function GiglShipment({
  orderId,
  shipment,
  canBook,
  blockedReason,
}: {
  orderId: string;
  shipment: ShipmentView | null;
  canBook: boolean;
  blockedReason: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function post(path: string, label: string) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(path, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setMessage(`${label} failed: ${data.error ?? res.statusText}`);
      } else {
        startTransition(() => router.refresh());
      }
    } finally {
      setBusy(false);
    }
  }

  if (!shipment) {
    return (
      <div className="space-y-3">
        {canBook ? (
          <>
            <p className="text-sm text-ink-500">
              Book this delivery with GIG Logistics to get a waybill and live
              tracking.
            </p>
            <Button
              disabled={busy || pending}
              onClick={() => post(`/api/orders/${orderId}/shipment`, "Booking")}
            >
              {busy ? "Booking…" : "Book GIG Logistics delivery"}
            </Button>
          </>
        ) : (
          <p className="text-sm text-ink-500">
            {blockedReason ?? "Courier booking is unavailable for this order."}
          </p>
        )}
        {message ? (
          <p role="alert" className="text-sm text-red-700">
            {message}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Badge tone={tone(shipment.status)}>{shipment.status}</Badge>
        {shipment.priceKobo != null ? (
          <span className="text-sm tabular-nums text-ink-700">
            {formatNaira(shipment.priceKobo)}
          </span>
        ) : null}
      </div>

      {shipment.waybill ? (
        <div>
          <p className="text-xs uppercase tracking-wide text-ink-500">Waybill</p>
          <p className="font-mono text-sm font-semibold text-ink-900">
            {shipment.waybill}
          </p>
        </div>
      ) : null}

      {shipment.trackings.length > 0 ? (
        <ol className="space-y-2 border-t border-ink-900/10 pt-3">
          {shipment.trackings.map((t, i) => (
            <li key={i} className="text-sm">
              <span className="font-medium text-ink-900">{t.statusCode}</span>
              {t.reason ? (
                <span className="text-ink-500"> — {t.reason}</span>
              ) : null}
              {t.occurredAt ? (
                <span className="block text-xs text-ink-500">
                  {new Date(t.occurredAt).toLocaleString("en-NG", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-ink-500">No tracking scans yet.</p>
      )}

      <Button
        variant="secondary"
        disabled={busy || pending}
        onClick={() => post(`/api/shipments/${shipment.id}/track`, "Refresh")}
      >
        {busy ? "Refreshing…" : "Refresh tracking"}
      </Button>
      {message ? (
        <p role="alert" className="text-sm text-red-700">
          {message}
        </p>
      ) : null}
    </div>
  );
}
