"use client";

import { useActionState } from "react";
import { Button, Input } from "@/components/ui";
import { requestWithdrawalAction, type WithdrawState } from "./actions";

const initial: WithdrawState = { error: null, ok: false };

export function WithdrawForm({
  availableNaira,
  feeNaira,
}: {
  availableNaira: string;
  /** Payout fee taken from the amount, when there is one. */
  feeNaira: string | null;
}) {
  const [state, action, pending] = useActionState(requestWithdrawalAction, initial);
  return (
    <form action={action} className="space-y-3">
      <Input
        name="amountNaira"
        type="number"
        step="0.01"
        min="1"
        label={`Amount (up to ${availableNaira})`}
        required
        placeholder="0.00"
      />
      {feeNaira ? (
        <p className="text-sm text-ink-500">
          A {feeNaira} transfer fee is taken from this amount.
        </p>
      ) : null}
      {state.error ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.ok ? (
        <p className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-900 ring-1 ring-brand-200">
          {state.sent
            ? "Your money is on its way to your bank."
            : "Request received. We'll check it and send the money to your bank."}
        </p>
      ) : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Sending…" : "Withdraw"}
      </Button>
    </form>
  );
}
