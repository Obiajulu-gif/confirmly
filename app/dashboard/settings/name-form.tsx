"use client";

import { startTransition, useActionState } from "react";
import { Button, Input } from "@/components/ui";
import { saveNamesAction } from "./actions";

export function NameForm({
  storeName,
  businessName,
}: {
  storeName: string;
  /** Null when there is only one store, so one name covers both. */
  businessName: string | null;
}) {
  const [state, action, pending] = useActionState(saveNamesAction, { error: null, ok: false });
  return (
    <form
      onSubmit={(event) => {
        // Submit without React clearing the boxes, so nothing is retyped.
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        startTransition(() => action(form));
      }}
      className="space-y-4"
    >
      {businessName !== null ? (
        <Input id="business-name" name="businessName" label="Business name" defaultValue={businessName} maxLength={100} required />
      ) : null}
      <Input
        id="store-name"
        name="storeName"
        label={businessName !== null ? "Name of the store you have open" : "Business name"}
        defaultValue={storeName}
        maxLength={100}
        required
      />
      <p className="text-sm text-ink-500">
        Customers see this in chats and on receipts. Your store code and links stay the same.
      </p>
      {state.error ? (
        <p role="alert" className="text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      {state.ok ? (
        <p role="status" className="text-sm text-emerald-700">
          Name saved.
        </p>
      ) : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save name"}
      </Button>
    </form>
  );
}
