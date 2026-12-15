# Confirmly — Scalability & Capacity Assessment

_Last updated: 2026-12-15_

This document answers three questions:

1. Can a merchant without a WhatsApp number still use Confirmly? (free-number research)
2. Can the current Vercel setup carry the software?
3. How do we make it carry much more activity and request volume?

---

## 1. Merchants without a WhatsApp number

**Finding: there is no platform that gives a business a genuinely free, production WhatsApp number.** The research is unambiguous:

- The WhatsApp **Cloud API itself has no subscription fee**, but it **requires a phone number** that can receive an OTP and is not already registered on the consumer WhatsApp app.
- Meta's **free test number** is development-only — it can message at most **5 pre-approved recipients**. Useless for a live merchant.
- A **virtual number** (Twilio ≈ $1.15/month, or a BSP such as 360dialog) works on the API, but you still pay Meta per conversation, and consumer VoIP numbers (TextNow, Google Voice) are frequently refused.
- Since **1 Oct 2026**, each business number gets **1,000 free service (user-initiated) messages/month**; billed beyond that. This discounts messaging — it does not make the number free.
- A landline the business already owns works on the **WhatsApp Business app** (voice-call OTP) — but that is the app, **not** the Cloud API, so it can't drive Confirmly's automation.

### What this means for Confirmly — and why we're already right

We do **not** try to hand every merchant their own number. The architecture already solves this with two tiers, both live:

| Merchant has… | How they sell on Confirmly | Status |
|---|---|---|
| **No WhatsApp number** | They use the **shared Confirmly number**; customers reach their store via a **store code**. Inbound routing is in `app/api/webhooks/whatsapp/route.ts` (the `isSharedNumber` path). | **Built** |
| **Their own number** | **Embedded Signup** connects their own WhatsApp Business number (`lib/whatsapp/embedded-signup.ts`). They can bring a cheap virtual number or an existing business line. | **Built** |

**Recommendation:** keep the shared-number default as the zero-cost on-ramp. In onboarding, offer "bring your own number" as the upgrade for merchants who want their brand on the sender. Do **not** build a free-number give-away — it cannot be done for free and every provider bills per message regardless.

---

## 2. Can the current Vercel setup carry it?

**Current plan: Hobby.** This is the single most important constraint, for two reasons:

1. **Commercial use is not permitted on Hobby** under Vercel's terms. Confirmly is a commercial product. **This alone forces a move to Pro ($20/month/member).**
2. **Hard limits that a growing WhatsApp commerce app will hit:**

| Limit | Hobby | Pro | Where it bites |
|---|---|---|---|
| Function duration | 60 s cap | up to 300 s | AI product-image generation (`NVIDIA_IMAGE_TIMEOUT_MS` defaults to **120 s** — already over the Hobby cap, so image gen can be killed mid-request) |
| Cron jobs | 2 jobs, daily cadence only | 40 jobs, any cadence | We ship **3 crons** (`vercel.json`) — the third isn't guaranteed to run on Hobby |
| Concurrency / fluid compute scaling | limited | full | Bursts of inbound webhooks |
| Bandwidth | 100 GB/mo | 1 TB + metered | Receipts, product images, flyers |

**Verdict:** Hobby can run a demo and a handful of merchants. It **cannot** be the home of a commercial, multi-tenant product. **Upgrade to Pro before onboarding real volume.**

---

## 3. Making it carry much more activity

The codebase is already built for scale. The inbound path is textbook:

```
Meta → webhook (verify sig, idempotent WebhookEvent insert) → enqueue to QStash → 200 OK (fast)
                                                                      │
                                              QStash (retries + dead-letter) → worker claims row atomically → process
```

Idempotency, atomic claim (`RECEIVED → PROCESSING`), DB cold-start retry (`lib/db.ts`) — all present. The scaling work is **turning on what's already coded and lifting the ceilings**, not rewriting.

### Priority actions

| # | Action | Type | Why it matters |
|---|---|---|---|
| **1** | **Upgrade Vercel to Pro** | Billing | Unblocks commercial use + every limit above. Gate on this first. |
| **2** | **Enable the QStash durable queue in production** | Config | The code is live but dormant — `QSTASH_TOKEN` / `QSTASH_CURRENT_SIGNING_KEY` / `QSTASH_NEXT_SIGNING_KEY` are **not set in Vercel**, so inbound processing silently falls back to the inline `defer()` path. That path **loses in-flight work when a serverless container recycles** — exactly the failure Phase 2 was built to fix. Create a free Upstash QStash project, set the three env vars, redeploy. |
| **3** | **Pin `maxDuration` on heavy routes** | Code (done — `vercel.json`) | Worker + crons pinned to 60 s for headroom. `image/generate` is left on the plan default on purpose — its AI call needs ~120 s, which Hobby caps at 60 s anyway; **once on Pro, add `"app/api/products/[productId]/image/generate/route.ts": { "maxDuration": 180 }`** so image generation isn't truncated. |
| **4** | **Move the rate limiter to Upstash Redis** | Code (later) | `lib/rate-limit.ts` is in-memory — it resets per cold start and doesn't coordinate across instances, so the limit is effectively per-container. Fine at low volume; swap the store (call sites already only depend on `rateLimit()`) when abuse appears. |
| **5** | **Confirm DB connection pooling** | Verify | Production points at `db.prisma.io` (Prisma Postgres), which pools connections — this is what keeps serverless from exhausting Postgres connections. Keep using the pooled URL; never point serverless at a raw Postgres `:5432` without a pooler. |
| **6** | **Add WebhookEvent retention/cleanup** | Code (later) | The `WebhookEvent` table grows forever (one row per inbound message, for idempotency). Add a daily cron to delete rows older than ~30 days so the dedup index stays small. |

### What NOT to do yet (YAGNI)

- No Kubernetes, no microservice split, no custom message broker. QStash + Vercel functions scale horizontally on their own.
- No multi-region database. One pooled Postgres handles far more than current volume.
- No read replicas until the dashboard's read load is actually measured as the bottleneck.

**Bottom line:** the software is ready; the account is not. Upgrade to Pro, switch on QStash, and the current design carries orders of magnitude more traffic without a rewrite.
