"use client";

import { useActionState } from "react";
import { Button, Input } from "@/components/ui";
import {
  checkTransferAction,
  refundAction,
  rejectWithdrawalAction,
  sendWithdrawalAction,
  type TransferState,
} from "./actions";

const EMPTY: TransferState = { error: null, ok: false };

function ErrorText({ children }: { children: string | null }) {
  return children ? (
    <p role="alert" className="text-sm text-red-700">
      {children}
    </p>
  ) : null;
}

export function WithdrawalForms({ id, payout }: { id: string; payout: string }) {
  const [sent, send, sending] = useActionState(sendWithdrawalAction, EMPTY);
  const [rejected, reject, rejecting] = useActionState(rejectWithdrawalAction, EMPTY);
  return (
    <div className="mt-4 grid gap-6 md:grid-cols-2">
      <form action={send} className="space-y-2">
        <input type="hidden" name="id" value={id} />
        <Input
          id={`password-${id}`}
          name="password"
          type="password"
          label="Your password"
          autoComplete="current-password"
          required
        />
        <ErrorText>{sent.error}</ErrorText>
        <Button type="submit" disabled={sending || rejecting}>
          {sending ? "Sending" : `Send ${payout}`}
        </Button>
      </form>
      <form action={reject} className="space-y-2">
        <input type="hidden" name="id" value={id} />
        <Input
          id={`reason-${id}`}
          name="reason"
          label="Reason for rejecting"
          maxLength={200}
          required
        />
        <ErrorText>{rejected.error}</ErrorText>
        <Button type="submit" variant="secondary" disabled={sending || rejecting}>
          {rejecting ? "Rejecting" : "Reject"}
        </Button>
      </form>
    </div>
  );
}

export function CheckButton({ id, kind }: { id: string; kind: "payout" | "refund" }) {
  const [state, check, checking] = useActionState(checkTransferAction, EMPTY);
  return (
    <form action={check} className="space-y-1">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="kind" value={kind} />
      <Button type="submit" variant="secondary" disabled={checking}>
        {checking ? "Checking" : "Check status"}
      </Button>
      <ErrorText>{state.error}</ErrorText>
    </form>
  );
}

export function RefundForm() {
  const [state, refund, refunding] = useActionState(refundAction, EMPTY);
  return (
    <form action={refund} className="grid gap-3 sm:grid-cols-2">
      <Input
        id="refund-order"
        name="orderReference"
        label="Order reference"
        placeholder="CFY-9KBDRZG9"
        autoComplete="off"
        required
      />
      <Input
        id="refund-amount"
        name="amountNaira"
        type="number"
        min="100"
        step="0.01"
        label="Amount to refund (₦)"
        required
      />
      <Input id="refund-reason" name="reason" label="Reason" maxLength={200} required />
      <Input
        id="refund-password"
        name="password"
        type="password"
        label="Your password"
        autoComplete="current-password"
        required
      />
      <div className="space-y-2 sm:col-span-2">
        <ErrorText>{state.error}</ErrorText>
        {state.ok ? (
          <p role="status" className="text-sm text-brand-800">
            Refund sent. Its status is in the list below.
          </p>
        ) : null}
        <Button type="submit" disabled={refunding}>
          {refunding ? "Refunding" : "Refund customer"}
        </Button>
      </div>
    </form>
  );
}
