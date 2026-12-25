"use client";

import { useActionState, useState } from "react";
import { Check, Copy, TriangleAlert } from "lucide-react";
import { Badge, Button, Input } from "@/components/ui";
import { ADMIN_STATUS, type KoraSetupStatus } from "@/lib/merchants/kora-status";
import {
  markReadyAction,
  reportProblemAction,
  revealAccountAction,
  saveReferenceAction,
  type KoraActionState,
} from "./kora-actions";

const EMPTY: KoraActionState = { error: null, accountNumber: null };

export interface KoraSetupItemProps {
  profileId: string;
  store: string;
  email: string;
  bankName: string;
  accountName: string | null;
  accountNumberMasked: string;
  waiting: string;
  status: KoraSetupStatus;
  reference: string | null;
  problem: string | null;
  nameLooksDifferent: boolean;
}

function ErrorText({ children }: { children: string | null }) {
  return children ? (
    <p role="alert" className="text-sm text-red-700">
      {children}
    </p>
  ) : null;
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={`Copy ${label}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          /* clipboard blocked: the value is on screen to copy by hand */
        }
      }}
      className="rounded-md p-1 text-ink-500 hover:bg-ink-900/5 hover:text-brand-700"
    >
      {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
    </button>
  );
}

export function KoraSetupItem(props: KoraSetupItemProps) {
  const { profileId, status } = props;
  const [open, setOpen] = useState(false);
  const [revealed, reveal, revealing] = useActionState(revealAccountAction, EMPTY);
  const [saved, save, saving] = useActionState(saveReferenceAction, EMPTY);
  const [ready, markReady, marking] = useActionState(markReadyAction, EMPTY);
  const [reported, report, reporting] = useActionState(reportProblemAction, EMPTY);
  const badge = ADMIN_STATUS[status];
  const id = (name: string) => `${name}-${profileId}`;

  return (
    <li className="py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium text-ink-900">{props.store}</p>
          <p className="truncate text-xs text-ink-500">{props.email}</p>
          <p className="mt-1 text-sm text-ink-700">
            {props.bankName} · <span className="font-mono">{props.accountNumberMasked}</span> ·{" "}
            {props.accountName ?? "Name not confirmed by the bank"}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-ink-500">{props.waiting}</span>
          <Badge tone={badge.tone}>{badge.label}</Badge>
          <Button
            type="button"
            variant="secondary"
            aria-expanded={open}
            aria-controls={id("panel")}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? "Close" : "Set up"}
          </Button>
        </div>
      </div>

      {props.nameLooksDifferent ? (
        <p className="mt-2 flex items-start gap-2 text-sm text-amber-900">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden />
          The account name doesn&apos;t match the store or owner name. Check with the
          merchant before adding it.
        </p>
      ) : null}
      {props.problem ? (
        <p className="mt-2 text-sm text-red-700">Problem: {props.problem}</p>
      ) : null}

      {open ? (
        <div id={id("panel")} className="mt-4 grid gap-6 border-t border-ink-900/5 pt-4 md:grid-cols-2">
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-ink-900">1. Add it on the payment dashboard</h3>
            <dl className="space-y-1 text-sm text-ink-700">
              <div className="flex items-center gap-2">
                <dt className="text-ink-500">Bank</dt>
                <dd>{props.bankName}</dd>
                <CopyButton value={props.bankName} label="bank" />
              </div>
              {props.accountName ? (
                <div className="flex items-center gap-2">
                  <dt className="text-ink-500">Name</dt>
                  <dd>{props.accountName}</dd>
                  <CopyButton value={props.accountName} label="account name" />
                </div>
              ) : null}
              {revealed.accountNumber ? (
                <div className="flex items-center gap-2">
                  <dt className="text-ink-500">Number</dt>
                  <dd className="font-mono font-semibold text-ink-900">{revealed.accountNumber}</dd>
                  <CopyButton value={revealed.accountNumber} label="account number" />
                </div>
              ) : null}
            </dl>
            {revealed.accountNumber ? null : (
              <form action={reveal} className="space-y-2">
                <input type="hidden" name="profileId" value={profileId} />
                <Input
                  id={id("reveal-password")}
                  name="password"
                  type="password"
                  label="Your password"
                  autoComplete="current-password"
                  required
                />
                <ErrorText>{revealed.error}</ErrorText>
                <Button type="submit" variant="secondary" disabled={revealing}>
                  {revealing ? "Checking" : "Show account number"}
                </Button>
              </form>
            )}
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-ink-900">2. Paste its reference</h3>
            <form action={save} className="space-y-2">
              <input type="hidden" name="profileId" value={profileId} />
              <Input
                id={id("reference")}
                name="reference"
                label="Reference"
                placeholder="KPY-SPA-12345"
                defaultValue={props.reference ?? ""}
                autoComplete="off"
                required
              />
              <ErrorText>{saved.error}</ErrorText>
              <Button type="submit" variant="secondary" disabled={saving}>
                {saving ? "Saving" : "Save reference"}
              </Button>
            </form>
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-ink-900">3. Confirm the test payment</h3>
            {status === "ADDED" && props.reference ? (
              <form action={markReady} className="space-y-2">
                <input type="hidden" name="profileId" value={profileId} />
                <input type="hidden" name="expectedRef" value={props.reference} />
                <p className="text-sm text-ink-500">
                  Only confirm once a small payment has reached this bank account.
                  The merchant&apos;s previous account then stops being used.
                </p>
                <Input
                  id={id("ready-password")}
                  name="password"
                  type="password"
                  label="Your password"
                  autoComplete="current-password"
                  required
                />
                <ErrorText>{ready.error}</ErrorText>
                <Button type="submit" disabled={marking}>
                  {marking ? "Saving" : "Test payment received"}
                </Button>
              </form>
            ) : (
              <p className="text-sm text-ink-500">Save the reference first.</p>
            )}
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-ink-900">Something wrong?</h3>
            <form action={report} className="space-y-2">
              <input type="hidden" name="profileId" value={profileId} />
              <Input
                id={id("reason")}
                name="reason"
                label="What should the merchant fix?"
                placeholder="The account name doesn't match your business"
                maxLength={200}
                required
              />
              <ErrorText>{reported.error}</ErrorText>
              <Button type="submit" variant="secondary" disabled={reporting}>
                {reporting ? "Saving" : "Report a problem"}
              </Button>
            </form>
          </section>
        </div>
      ) : null}
    </li>
  );
}
