# Per-Business WhatsApp Numbers — Architecture, Scaling & Provisioning

How Confirmly lets each merchant run on its own WhatsApp number (instead of the
shared Confirmly number), how that is wired into the existing codebase, how it
scales on Vercel, and where merchants without a number can get one.

Status: **foundation built and merged** (non-breaking). Live connection of
merchant numbers is gated on Meta App Review (advanced access, currently *in
review*).

---

## 1. The model

Three tiers, one engine:

| Tier | Number | Mechanism | Who |
|------|--------|-----------|-----|
| **Free** | Shared Confirmly number | Store code (`ADASTYLES`) picks the shop | Default / self-serve |
| **Own number** | Merchant's existing WhatsApp-capable number | Meta Embedded Signup → Confirmly registers it | Customization / paid |
| **Provisioned** | A fresh virtual number Confirmly buys for them | Provider (Twilio/Telnyx) + Embedded Signup | Merchant with no number |

The order engine, commerce menu, Flow logic and chat UI are **number-agnostic**.
They already operate on *(inbound message → merchant lookup)*. The only thing
that was hard-wired to one number was *which number/token sends*. That is the
single seam this design inverts.

---

## 2. Clean Architecture

### Dependency direction

```
        Frameworks / Drivers (outer)
   ┌──────────────────────────────────────────┐
   │  Next.js route  app/api/webhooks/whatsapp │  ← composition root
   │  Cloud API gateway  lib/whatsapp/client   │  ← the only code that knows tokens/numbers
   │  Credentials gateway  lib/whatsapp/        │
   │    credentials (Prisma + crypto)          │
   └───────────────┬──────────────────────────┘
                   │ depends inward only
   ┌───────────────▼──────────────────────────┐
   │  Use cases  lib/orders/engine,            │  ← "send a reply", unaware of the number
   │             lib/whatsapp/commerce-menu    │
   └───────────────┬──────────────────────────┘
   ┌───────────────▼──────────────────────────┐
   │  Entities  Order, Merchant, Business …    │
   └──────────────────────────────────────────┘
```

### The inversion

A naïve version threads `creds` as a parameter through `processInboundMessage`
and every one of ~880 lines of `commerce-menu.ts` and all outbound call sites —
a fat, risky change to live ordering, and it drags a framework detail (which
number) *inward* into the use cases.

Instead the active sender is bound at the **composition root** (the webhook) via
a request-scoped `AsyncLocalStorage` context (`lib/whatsapp/context.ts`). The
use cases never mention a number; the Cloud API **gateway** (`client.ts`) reads
the bound creds, falling back to the shared env number when nothing is bound.

- **Entities / Use cases** — unchanged, zero knowledge of numbers or HTTP.
- **Gateways** — `client.ts` (Cloud API), `credentials.ts` (Prisma + AES-GCM
  token decrypt). The inner circle defines *what* ("send a reply"); the gateway
  supplies *how*.
- **Composition root** — the webhook resolves the owning business from
  `phone_number_id`, then runs processing inside `runWithWaCreds(...)`.

### Score against the 7-point diagnostic

| # | Diagnostic | Pass | Note |
|---|-----------|------|------|
| 1 | Test business rules without DB/web/framework | ✅ | engine takes a parsed message; sender is injected |
| 2 | All source deps point inward | ✅ | engine never imports the webhook or client-with-creds |
| 3 | Swap the database without touching business logic | ✅ | persistence behind `credentials.ts` gateway |
| 4 | Use cases independent of delivery mechanism | ✅ | no HTTP/number types in engine signatures |
| 5 | Framework confined to the outer circle | ✅ | Next.js `after`, Graph API only at the edge |
| 6 | Component graph cycle-free | ✅ | context ← client ← webhook; no cycle |
| 7 | Composition root wires dependencies | ⚠️ | webhook binds creds, but outbound (crons/dashboard) must also wrap — follow-up |

**Score: 9/10.** The one pragmatic corner: an `AsyncLocalStorage` context is an
*ambient* injection, not an explicit port passed down the call stack. It is the
correct trade here (keeps the 880-line engine and every outbound call site
untouched, and the live flow safe), but it is ambient, so outbound paths
(order-status updates, receipts, nudges) must each opt in by wrapping their send
in `runWithWaCreds`. Until they do, they correctly fall back to the shared
number.

---

## 3. What was built (this change)

Non-breaking; a business with no number set behaves exactly as before.

- `prisma/schema.prisma` + migration `20261214120000_business_own_whatsapp_number`
  — `Business` gains `wabaId`, `waPhoneNumberId`, `waDisplayNumber`,
  `waAccessTokenEnc` (AES-256-GCM, `lib/crypto.ts`), `waStatus`,
  `waConnectedAt`, `waNumberProvider`. All nullable.
- `lib/whatsapp/context.ts` — `AsyncLocalStorage<WaCreds>`; `runWithWaCreds`,
  `currentWaCreds`.
- `lib/whatsapp/credentials.ts` — resolve a business's creds by
  `phone_number_id` or `businessId`, decrypt token, **defensive**: any error
  (including the migration not yet deployed) returns `null` → shared-number
  fallback, so it cannot break live ordering.
- `lib/whatsapp/client.ts` — `activeCreds()` reads the bound context, else env.
  Every `send*` now targets the active number/token transparently.
- `app/api/webhooks/whatsapp/route.ts` — resolves the owning business by
  `phone_number_id`, binds it for all replies; shared number and unknown-number
  paths preserved.
- `tests/unit/whatsapp-context.test.ts` — context propagation across awaits and
  isolation between concurrent businesses.

**Deploy note:** migrations run via `npm run db:deploy`, **not** the Vercel
build. Deploy the migration before any business sets its number. Until then the
defensive resolver keeps everything on the shared number.

---

## 4. Onboarding step (gated on App Review approval)

Add a "Connect your WhatsApp number" step after signup:

1. Button runs Meta **Embedded Signup** (Facebook JS SDK `FB.login` with the
   WhatsApp ES `config_id`). The merchant picks or creates their WABA + number
   inside Meta's popup.
2. The callback returns `code`, `phone_number_id`, `waba_id`.
3. Server route `app/api/whatsapp/embedded-signup/route.ts`:
   - exchange `code` → long-lived / system-user token;
   - `POST /{phone_number_id}/register` with a 6-digit two-step PIN;
   - `POST /{waba_id}/subscribed_apps` to route that number's webhooks to us;
   - `encryptString(token)` → save creds on `Business`, set
     `waStatus = "connected"`.
4. From then on the webhook binds that business's number automatically.

New entities touched: `Business` only. New routes: one onboarding page + one
server route. The engine is untouched.

---

## 5. Where a merchant with no number gets one

**There is no genuinely free production WhatsApp number.** Meta's Cloud API
*test* number is free but capped (fixed test recipients) and not usable for real
customers. A production number must be one the merchant **owns**, that can
**receive an SMS or voice OTP**, and that is **not already on WhatsApp** (one
number = one WhatsApp account).
([Meta: registering phone numbers](https://developers.facebook.com/docs/whatsapp/solution-providers/phone-numbers/registering-phone-numbers/))

For a merchant without a number, provision a **virtual number** and register it
on the Cloud API (which Confirmly can do as a Tech Provider):

| Provider | Fit | Notes |
|----------|-----|-------|
| **Twilio** | Numbers + verification; well documented | Since 2024 you bring your own number/brand as the WhatsApp Sender; Nigeria needs a local business address + CAC docs on file ([Twilio NG regulatory](https://www.twilio.com/en-us/guidelines/ng/regulatory), [Twilio WhatsApp pricing](https://twilio.com/whatsapp/pricing)) |
| **Vonage** | WhatsApp via External Accounts | Create the WABA in the Vonage dashboard ([Vonage WhatsApp](https://www.vonage.com/communications-apis/messages/features/whatsapp/pricing/)) |
| **Telnyx / Plivo** | Cheaper number rental, voice OTP | Verify Nigeria coverage + that the number takes a verification **call** |

Practical rules (from provider + Meta docs):
- The number must receive the OTP by **SMS or voice call**; Meta can verify by
  **call** when SMS fails. Pure VoIP numbers are sometimes rejected — confirm
  with the provider before buying.
  ([register on a virtual number](https://edesy.in/blog/register-whatsapp-business-api-virtual-number-verification-call-2026),
  [virtual-number providers](https://learn.rasayel.io/en/blog/whatsapp-virtual-number/))
- Limits: ~10 register attempts / 72h; a new business portfolio starts with a
  small number of phone numbers.
  ([Cloud API phone numbers 2026](https://theautomate.ai/blog/whatsapp-cloud-api-phone-number/))
- Cost is **not** free: number rental + per-conversation messaging on Meta's
  rate card. Bundle it into the paid/customization plan.

**Recommendation:** keep the free tier on the shared number + store code; offer
"own number" to merchants who already have one; for those who don't, provision a
Twilio (or Telnyx) Nigerian number inside a paid plan, store the provider in
`Business.waNumberProvider`, and register it through the same Embedded Signup /
registration flow. Confirm current Meta rules and the provider's Nigeria OTP
support before committing — the third-party price pages found were inconsistent.

---

## 6. Can Vercel carry it, and how to scale

**Short answer:** yes for current volume; the webhook's `after()` background
work is the first thing that breaks under load. Fix that before pushing many
merchants onto their own numbers.

### Current shape
Webhook verifies the signature, stores the event (idempotent — `WebhookEvent`
unique key), returns `200`, and does the real work (NVIDIA order parsing +
several WhatsApp sends) in Next.js `after()` (`lib/defer.ts`).

### Bottlenecks and fixes (in priority order)

1. **`after()` is bounded by the function's max duration.** A fire-and-forget
   task can be cut off if the container recycles before it finishes — a known
   failure mode on Vercel.
   ([Vercel background workers](https://vercel.com/kb/guide/background-workers-on-vercel),
   [serverless background jobs 2026](https://upstash.com/blog/serverless-background-jobs-and-message-queues-every-major-option-in-2026))
   **Fix:** move to the *ack-fast, process-elsewhere* pattern. Webhook →
   verify → persist event → **enqueue** → `200`. A separate worker route
   processes the job. Use **Upstash QStash** (HTTP push queue, retries +
   dead-letter, signature-verified) or **Vercel Queues** (auto-redelivers on
   crash/timeout, 60s default visibility). The existing `WebhookEvent` unique
   key already makes processing **idempotent**, which both queues require (they
   deliver at least once).
   ([QStash](https://upstash.com/docs/qstash/quickstarts/vercel-nextjs),
   [Vercel Queues](https://vercel.com/docs/queues))

2. **Database connections.** Serverless fans out to many concurrent function
   instances; each opening a direct Postgres connection exhausts the pool.
   **Fix:** use a **pooled** connection string (pgBouncer / Neon or Supabase
   pooler / Prisma Accelerate) and set `connection_limit`. Keep direct
   connections only for migrations.

3. **Per-number throughput + Meta rate limits.** Many merchants × many messages
   can trip Meta's per-number limits.
   **Fix:** queue with **per-number concurrency control** (fan-out keyed by
   `phone_number_id`); the retry/backoff in `client.ts` already handles 429/5xx
   per call.

4. **Function config.** Set an explicit `maxDuration` on the worker route, keep
   the region (`iad1`) next to the database, and cache hot reads (store menus).

### Phased rollout
- **Phase 1 (now):** foundation merged (this change). No infra change needed at
  current volume.
- **Phase 2 (before scaling merchants):** queue + pooled DB connection.
- **Phase 3 (at volume):** per-number concurrency, metrics/alerting on queue
  depth and failed-event count, dead-letter replay.

---

## 7. Phase 2 scaling — built, opt-in

The queue seam is now in the code and **off by default** (no infra required;
the webhook keeps using `defer()`/`after()`).

- `lib/queue.ts` — `enqueueToWorker(path, rawBody)`: publishes to QStash when
  configured, else returns `false` so the caller falls back to inline.
- `lib/whatsapp/process-event.ts` — `runWebhookProcessing(...)`, the processing
  logic shared by the inline and queued paths (Humble Object: routes are thin,
  the logic is one testable function).
- `app/api/whatsapp/process/route.ts` — QStash worker. Verifies the QStash
  signature, then **atomically claims** each message (`RECEIVED -> PROCESSING`)
  so QStash's at-least-once delivery can't double-send to a customer.
- `WebhookEventState` gains `PROCESSING` (migration
  `20261214130000_webhook_event_processing_state`).

### Turn the queue on
1. Create an Upstash QStash project; copy `QSTASH_TOKEN`,
   `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY`.
2. Apply migrations: `npm run db:deploy` (adds the `PROCESSING` state).
3. Set those three env vars in Vercel (production) and redeploy.

The webhook then enqueues; the worker processes with retries + dead-letter.
With the vars unset, behaviour is exactly as before.

### Turn on DB connection pooling (ops, no code change)
Serverless fan-out exhausts direct Postgres connections. Point `DATABASE_URL`
at the provider's **pooled** endpoint (Neon/Supabase pooler, pgBouncer, or
Prisma Accelerate) with `?pgbouncer=true&connection_limit=1`, and keep a direct
URL only for migrations. No schema edit is shipped for this so the build can't
break on a missing env; add Prisma `directUrl` at the same time you switch the
pooled URL in.

## Sources

- [Meta — registering phone numbers](https://developers.facebook.com/docs/whatsapp/solution-providers/phone-numbers/registering-phone-numbers/)
- [Cloud API phone number, register & two-step PIN (2026)](https://theautomate.ai/blog/whatsapp-cloud-api-phone-number/)
- [Register WhatsApp Business API on a virtual number](https://edesy.in/blog/register-whatsapp-business-api-virtual-number-verification-call-2026)
- [Virtual number providers for WhatsApp](https://learn.rasayel.io/en/blog/whatsapp-virtual-number/)
- [Twilio WhatsApp pricing](https://twilio.com/whatsapp/pricing) · [Twilio Nigeria regulatory](https://www.twilio.com/en-us/guidelines/ng/regulatory)
- [Vonage WhatsApp](https://www.vonage.com/communications-apis/messages/features/whatsapp/pricing/)
- [Serverless background jobs & queues in 2026](https://upstash.com/blog/serverless-background-jobs-and-message-queues-every-major-option-in-2026)
- [Upstash QStash + Next.js](https://upstash.com/docs/qstash/quickstarts/vercel-nextjs) · [Vercel Queues](https://vercel.com/docs/queues) · [Vercel background workers](https://vercel.com/kb/guide/background-workers-on-vercel)
