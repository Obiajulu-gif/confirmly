"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { Landmark, ShieldCheck, TriangleAlert } from "lucide-react";
import { StoreLocationField } from "@/components/store-location-field";
import { Button, Input } from "@/components/ui";
import {
  confirmAccountAction,
  createBusinessAction,
  validateAccountAction,
  verifyIdentityAction,
  type WizardState,
} from "./actions";

const EMPTY: WizardState = { error: null, resolvedAccountName: null, notice: null };

/** Submits without React clearing the fields, so nothing is retyped after an error. */
function keepFields(submit: (form: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(() => submit(form));
  };
}

export function BusinessForm({ email }: { email: string }) {
  const [state, formAction, pending] = useActionState(createBusinessAction, EMPTY);
  return (
    <form action={formAction} onSubmit={keepFields(formAction)} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input id="name" name="name" label="Business name" required placeholder="Ada Styles" />
        <Input id="category" name="category" label="Category" placeholder="Fashion" />
      </div>
      <Input
        id="description"
        name="description"
        label="Short description"
        placeholder="What do you sell?"
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          id="supportEmail"
          name="supportEmail"
          type="email"
          label="Support email"
          defaultValue={email}
          placeholder="hello@yourbusiness.com"
        />
        <Input
          id="phoneNumber"
          name="phoneNumber"
          label="Business phone"
          placeholder="+234 803 123 4567"
        />
      </div>
      <Input id="address" name="address" label="Address" placeholder="12 Allen Avenue" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input id="stateRegion" name="stateRegion" label="State" placeholder="Lagos" />
        <Input id="country" name="country" label="Country" defaultValue="Nigeria" />
      </div>
      <StoreLocationField label="Store location, for deliveries (optional)" />
      <p className="text-xs text-ink-500">
        Prices are in naira. Your store code comes from the business name.
      </p>
      {state.error ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Registering business" : "Register business"}
      </Button>
    </form>
  );
}

export function IdentityForm({ firstName, lastName }: { firstName: string; lastName: string }) {
  const [state, formAction, pending] = useActionState(verifyIdentityAction, EMPTY);
  return (
    <form action={formAction} onSubmit={keepFields(formAction)} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Input id="firstName" name="firstName" label="First name" defaultValue={firstName} autoComplete="given-name" required />
        <Input id="lastName" name="lastName" label="Last name" defaultValue={lastName} autoComplete="family-name" required />
      </div>
      <Input id="dateOfBirth" name="dateOfBirth" type="date" label="Date of birth" autoComplete="bday" required />
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm" htmlFor="idType">
          <span className="mb-1.5 block font-medium text-ink-700">Check with</span>
          <select
            id="idType"
            name="idType"
            defaultValue="BVN"
            className="w-full rounded-lg border border-ink-900/10 bg-surface-raised px-3 py-2 text-ink-900 focus:border-brand-500"
          >
            <option value="BVN">BVN</option>
            <option value="NIN">NIN</option>
          </select>
        </label>
        <Input
          id="idNumber"
          name="idNumber"
          label="Number"
          inputMode="numeric"
          maxLength={11}
          placeholder="11 digits"
          autoComplete="off"
          required
        />
      </div>
      <label className="flex items-start gap-2 text-sm text-ink-700">
        <input type="checkbox" name="consent" required className="mt-0.5 h-4 w-4 accent-brand-600" />
        <span>
          I agree that Confirmly may check these details with its licensed payment
          provider.
        </span>
      </label>
      {state.error ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Checking…" : "Continue"}
      </Button>
    </form>
  );
}

export function SettlementForm({
  banks,
}: {
  banks: Array<{ name: string; code: string }>;
}) {
  const [validateState, validateFormAction, validating] = useActionState(
    validateAccountAction,
    EMPTY
  );
  const [confirmState, confirmFormAction, confirming] = useActionState(
    confirmAccountAction,
    EMPTY
  );
  const [bank, setBank] = useState("");
  const [accountNumber, setAccountNumber] = useState("");

  const resolved = validateState.resolvedAccountName;
  const notice = validateState.notice;
  const state = confirmState.error ? confirmState : validateState;

  return (
    <div className="space-y-4">
      <form action={validateFormAction} className="space-y-4" noValidate>
        <label className="block text-sm" htmlFor="bank">
          <span className="mb-1.5 block font-medium text-ink-700">Bank</span>
          <select
            id="bank"
            name="bank"
            required
            value={bank}
            onChange={(e) => setBank(e.target.value)}
            className="w-full rounded-lg border border-ink-900/10 bg-surface-raised px-3 py-2 text-ink-900 focus:border-brand-500"
          >
            <option value="">Choose your bank</option>
            {banks.map((b) => (
              <option key={b.code} value={`${b.code}|${b.name}`}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <Input
          id="accountNumber"
          name="accountNumber"
          label="Account number"
          required
          inputMode="numeric"
          maxLength={12}
          value={accountNumber}
          onChange={(e) => setAccountNumber(e.target.value)}
          placeholder="10 digits"
        />
        {!resolved && !notice ? (
          <Button type="submit" disabled={validating} className="w-full">
            {validating
              ? "Checking with your bank…"
              : "Check account"}
          </Button>
        ) : null}
      </form>

      {(resolved || notice) && (
        <form action={confirmFormAction} className="space-y-4">
          <input type="hidden" name="bank" value={bank} />
          <input type="hidden" name="accountNumber" value={accountNumber} />
          {resolved ? (
            <>
              <input type="hidden" name="resolvedAccountName" value={resolved} />
              <div className="flex items-start gap-3 rounded-xl bg-brand-50 p-4 ring-1 ring-brand-200">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" aria-hidden />
                <div className="text-sm">
                  <p className="font-semibold text-brand-800">
                    Is this your account?
                  </p>
                  <p className="mt-0.5 text-lg font-bold text-ink-900">{resolved}</p>
                </div>
              </div>
            </>
          ) : (
            <div className="flex items-start gap-3 rounded-xl bg-amber-50 p-4 ring-1 ring-amber-200">
              <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden />
              <div className="text-sm text-amber-900">
                <p className="font-semibold">We couldn&apos;t check this account</p>
                <p className="mt-1">{notice}</p>
              </div>
            </div>
          )}
          {state.error ? (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {state.error}
            </p>
          ) : null}
          <Button type="submit" disabled={confirming} className="w-full">
            {confirming
              ? "Saving…"
              : resolved
                ? "Yes, use this account"
                : "Save account"}
          </Button>
        </form>
      )}

      <p className="flex items-center gap-2 text-xs text-ink-500">
        <Landmark className="h-3.5 w-3.5" aria-hidden />
        Customers never see your account number.
      </p>
    </div>
  );
}
