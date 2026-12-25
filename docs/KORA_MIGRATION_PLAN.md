# Kora migration plan (Monnify → Kora)

> **Done on 26 December 2026.** Kora is the only provider and the Monnify code is
> gone. This plan is kept as a record; file names below may no longer exist.

> **Decision (12 Dec 2026): option A, split payments.** Kora settles each sale to
> the merchant's own bank account. See [KORA_SPLIT_ACCOUNTS_PLAN.md](KORA_SPLIT_ACCOUNTS_PLAN.md).
> Option B below (Confirmly wallet and payouts) is no longer the plan; it is only
> a fallback if Kora cannot enable splits. The customer pays Kora's collection fee.

Status: **planning** — no Kora account or keys yet. Source docs:
<https://developers.korapay.com/docs>. Hand-off notes: `05-api-keys-and-kora-handoff.pdf`.

## 1. The one big decision: how merchants get their money

Today every merchant gets a **Monnify subaccount created by API** during
onboarding, and each checkout carries `incomeSplitConfig` so Monnify settles
100% straight to the merchant's bank.

Kora has no documented equivalent for creating per-merchant split recipients
**by API**. Its split payments need (a) a support request to enable, and (b)
recipient bank accounts added **in the dashboard** (some need admin approval),
which produce `KPY-SPA-…` references used in `split_configuration`.

| Option | How it works | Pros | Cons |
|---|---|---|---|
| **A. Kora split payments** | Admin adds each merchant's bank as a split recipient in the Kora dashboard, store `KPY-SPA-…` on the payment profile, send `split_configuration` per charge | Closest to today's model; Kora settles directly to merchant; we never hold funds | Manual step per merchant breaks self-serve onboarding (unless Kora exposes a recipient API) |
| **B. Collect, then pay out** *(recommended for v1)* | All charges settle to the Confirmly Kora account. Verified payment → `PAYMENT_CREDIT` in `WalletLedgerEntry` (already happens via `creditPaymentToLedger`). Withdrawals become real Kora payouts (`/transactions/disburse`) | Fully automated onboarding; reuses the existing wallet/withdrawal models; fixes today's "withdrawals are manual" gap | Confirmly holds merchant funds in between → regulatory/KYC question for Kora; payout fees; payout IP whitelisting needed (Vercel has no static IP) |

Checked against developers.korapay.com **and** the full API reference
(docs.korapay.com, every endpoint in the collection).

**Answered by the API reference:**
- **No split-recipient API.** The full endpoint list has no split or sub-account endpoints. `split_account_reference` "must be a valid split account reference from your merchant dashboard". So option A means an admin adds every merchant by hand.
- **Amounts are naira (major units).** Bank-transfer example: `amount: 1500`, `fee: 22.5`. That's a 1.5% fee, which only makes sense in naira. We still convert from our kobo at the adapter boundary, and confirm with one sandbox charge.
- **One base URL** for test and live: `https://api.korapay.com/merchant/api/v1`. The key decides the mode.
- **`notification_url` and `narration` are optional** per the current Checkout Redirect guide (updated Oct 2026). The older API reference marks them required, so we always send both.
- **Split payments need Kora support to enable them.** Recipients are added in the dashboard (may need admin approval). The guide names the inline field `split_config` in its table and `split_configuration` in its example, so test which one works.
- **Dynamic one-time bank accounts exist, but Kora support must enable the API:** `POST /merchant/api/v1/charges/bank-transfer` (NGN only) returns a single-use Wema/Sterling/Providus account with `expiry_date_in_utc`. The reference must be at least 8 characters, and sandbox takes `auto_complete: true`.
- **Settlement goes to the Kora balance by default**, or to one verified NG bank account. Bank transfers settle instantly; cards settle next day. Instant settlement to an outside account may cost a payout fee.
- **`merchant_bears_cost` defaults to `true` on checkout but `false` on the bank-transfer API.** Always set it explicitly.
- **Balance withdrawals** have a minimum of NGN 100.

**Still need to ask Kora** (email when the account is opened):
1. May we collect on behalf of merchants and pay them out (option B)? What KYC/licensing does that need? Neither the guides nor the reference cover it.
2. How long do hosted `checkout_url` links stay valid? Bank-transfer charges return an expiry date, but the hosted checkout doesn't document one.
3. Which IPs send webhooks? Payout IP whitelisting needs a static server IP. Is there an option for Vercel, or do we need a static-egress proxy?
4. Test key prefix: we'll see this once we have keys, so no need to ask.

**Kora support's answers (10 Dec 2026):**
- Split recipients stay dashboard-only, so option A means adding each merchant by hand.
- Payouts via API are available once account verification finishes, so option B can be built.
- The account is under review; API access and split payments are inactive until verification completes.
- IP whitelisting cannot be disabled. Kora advises a fixed-IP connection ("VPN") for payout requests and whitelisting that IP → plan a static-egress relay (small VPS or a static-IP proxy service) for payout calls.
- Fees and the remaining questions go to Kora's sales team. Still open: whether Kora allows collecting for merchants, fee schedule, payout speed, webhook IPs, checkout expiry.

**Already answered by the docs (under/overpayment):** the verify response has
`amount_expected`, `amount_paid` and `amount_accepted`. Credit
`amount_accepted`; the webhook `amount` is always our original amount. Dashboard
settings choose Return Excess / Return All / Accept All.

## 2. Kora ↔ Monnify mapping

| Concern | Monnify today | Kora |
|---|---|---|
| Auth | OAuth token (`lib/monnify/auth.ts`) | `Authorization: Bearer sk_…` — no token exchange, `auth.ts` mostly disappears |
| Create checkout | `createPayment` in `lib/monnify/client.ts` | `POST /merchant/api/v1/charges/initialize` → `data.checkout_url` |
| Verify | `verifyTransaction` | `GET /merchant/api/v1/charges/:reference` (`success` / `failed` / `processing`; `amount_paid`, `fee`) |
| Webhook signature | `monnify-signature`, HMAC-SHA512 of **raw body** | `x-korapay-signature`, HMAC-SHA256 hex of **`JSON.stringify(body.data)` only**, secret key |
| Webhook events | transaction completion | `charge.success`, `charge.failed`, `transfer.success/failed`, `refund.success/failed`; retried 72h |
| Under/overpay | `PARTIALLY_PAID`, `OVERPAID` | bank transfer `transaction_status`: `underpaid` / `overpaid` |
| Bank list | `lib/monnify/banks.ts` | `GET /merchant/api/v1/misc/banks?countryCode=NG` |
| Name enquiry | `lib/monnify/account-validation.ts` | `POST /merchant/api/v1/misc/banks/resolve` |
| Subaccounts | `lib/monnify/subaccounts.ts` | Option A: dashboard recipients · Option B: not needed |
| Settlement tracking | `lib/monnify/settlements.ts` | Option B: payout status (`transfer.*` webhooks + `GET /transactions/:reference`) |
| Payouts | none (manual) | `POST /merchant/api/v1/transactions/disburse` |
| Refunds | none | `POST /merchant/api/v1/refunds/initiate` (partial OK, min ₦100) |
| Encryption key | — | Only for direct card API / encrypted payouts — **not needed** if we use hosted checkout |

## 3. Code plan (phased)

### Phase 0 — provider abstraction (no Kora yet, no behaviour change)
- `lib/payments/provider.ts`: interface `PaymentProvider { createCheckout, verify, parseWebhook, verifySignature, listBanks, resolveAccount }` with normalised types (`VerifiedTransaction` in kobo, states mapped to our `PaymentState`).
- Wrap existing Monnify code as `lib/payments/providers/monnify.ts`.
- `lib/payments/service.ts` + `webhook.ts` call the provider chosen by `PAYMENT_PROVIDER` (default `MONNIFY`), never `@/lib/monnify/*` directly.
- Move onboarding bank list / name enquiry (`app/onboarding/actions.ts`, `lib/merchants/service.ts`, `app/dashboard/settlement/*`) behind the same interface.
- Existing tests must pass unchanged.

### Phase 1 — Kora pay-in
- `lib/kora/client.ts` (bearer fetch, error class, health check), `lib/kora/signature.ts`, `lib/kora/banks.ts`.
- `lib/payments/providers/kora.ts` implementing the interface.
- `app/api/webhooks/kora/route.ts`: verify signature over `data`, register `WebhookEvent` (idempotent on reference + event), return 200 fast, then **re-verify via `GET /charges/:reference`** before marking `PAID` (same rule as today).
- Prisma: add `KORA` to `PaymentProvider` and `WebhookProvider` enums; Payment gets `provider` set from the active provider. Generic names for Monnify-specific columns can wait.
- Env (`lib/env.ts`, `.env.example`, `lib/logger.ts` redaction): `PAYMENT_PROVIDER`, `KORA_SECRET_KEY`, `KORA_PUBLIC_KEY`, `KORA_BASE_URL` (default `https://api.korapay.com`), `KORA_ENCRYPTION_KEY` (optional). Add `kora` to `IntegrationName` for the admin integrations page and `/api/health`.
- Reconcile cron (`app/api/payments/reconcile`) works through the provider.

### Phase 2 — merchant settlement (depends on Kora's answer)
- **Option B:** `lib/kora/payouts.ts`; withdrawals go `REQUESTED → PROCESSING` on disburse, `COMPLETED`/`FAILED` (+ `WITHDRAWAL_REVERSAL` ledger entry) from `transfer.*` webhooks; verify before retry on 5xx/timeout. Replace the "settled manually" note on `/dashboard/withdrawals`.
  - **The merchant pays the payout fee (decided).** The withdraw form shows the fee and the amount received. The ledger debits the full request; we disburse the request minus the fee.
  - **Available vs pending balance:** bank-transfer payments can be withdrawn immediately, card payments from the next day (when Kora settles them). Otherwise an early withdrawal is paid from Confirmly's own funds.
  - Minimum withdrawal NGN 100. Ask Kora for the payout fee schedule and typical payout speed.
- **Option A:** store `koraSplitAccountRef` on `MerchantPaymentProfile`; admin screen to paste it; profiles without one stay `ACTIVATION_REQUIRED` (same fallback rules as today's `MONNIFY_SUBACCOUNT_ENABLED`).

### Phase 3 — refunds (new capability)
- `refunds/initiate` from the order page; `REFUND_DEBIT` ledger entry; `refund.*` webhooks.

### Phase 4 — copy & cutover
- Replace "Monnify" in UI copy (landing, onboarding, pay page, receipts, WhatsApp flow JSON, phone demo) with provider-neutral or Kora wording.
- Run both providers side by side in sandbox; switch `PAYMENT_PROVIDER=KORA` in Vercel; keep Monnify code for in-flight payments until all `PENDING` Monnify payments are closed, then remove.

## 4. Tests
- Port `tests/unit/signatures.test.ts` (Kora `data`-only HMAC, including key-order/serialisation edge cases).
- Port `tests/integration/webhooks.test.ts` and `payment-lifecycle.test.ts` to run against both providers.
- `split-routing.test.ts` / `split-config.test.ts`: Monnify-only, or rewritten for the chosen option.
- Sandbox: test card Visa `4084 1278 8317 2787` (09/30, CVV 123); payout bank `033` / `0000000000` succeeds, `035` / `0000000000` fails.

## 5. Account setup checklist (before coding Phase 1)
1. Sign up at merchant.korapay.com, get **test** secret + public keys (Settings → API Configuration).
2. Set the test webhook URL to a preview deployment `…/api/webhooks/kora`.
3. Put keys in Vercel env (Preview only) — never in chat or Drive.
4. Send Kora the questions in §1.
