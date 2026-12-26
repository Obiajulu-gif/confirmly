"use client";

import { startTransition, useActionState } from "react";
import { Button, Input } from "@/components/ui";
import { saveStoreNameAction, type StoreNameState } from "./actions";

export function StoreNameForm({ storeId, name }: { storeId: string; name: string }) {
  const [state, action, pending] = useActionState<StoreNameState, FormData>(saveStoreNameAction, {
    error: null,
    ok: false,
  });
  return (
    <form
      action={action}
      onSubmit={(event) => {
        // Submit without React clearing the box, so nothing is retyped.
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        startTransition(() => action(form));
      }}
      className="space-y-3"
    >
      <input type="hidden" name="storeId" value={storeId} />
      <Input
        id="store-name"
        name="name"
        label="Store name"
        defaultValue={name}
        required
        minLength={2}
        maxLength={100}
        autoComplete="organization"
      />
      <p className="text-xs text-ink-500">
        Your store code changes to match. Old codes, links and QR codes still work.
      </p>
      {state.error ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.ok ? (
        <p className="text-sm text-emerald-700" role="status">
          Saved. Your store code is {state.storeCode}.
        </p>
      ) : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save name"}
      </Button>
    </form>
  );
}
