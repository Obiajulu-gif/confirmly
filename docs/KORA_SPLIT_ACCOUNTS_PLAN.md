# Adding merchants to Kora split payments

Status: **built, waiting for Kora to enable splits** (25 Dec 2026). Until then the
fallback in [KORA_LIVE_TEST.md](KORA_LIVE_TEST.md) is used. The owner chose option A in
[KORA_MIGRATION_PLAN.md](KORA_MIGRATION_PLAN.md): Kora sends each sale straight
to the merchant's bank.

## The idea

Kora says a bulk upload or API for adding bank accounts exists, but we can only
request access once verified. Until then, a person adds each account in Kora's
dashboard, which gives a reference like `KPY-SPA-12345`. A page in Confirmly's
admin prepares each one, checks it and switches the merchant on. No AI and no
robot logging in to Kora: its terms restrict robots without written permission.

If we get that access, it replaces steps 2-3 below and the rest stays the same.

## How it works

| # | Who | What happens |
|---|---|---|
| 1 | Merchant | Enters bank details; the bank returns the account name; merchant confirms it (exists today) |
| 2 | Confirmly | Puts the merchant in "To add to Kora" and emails the admins |
| 3 | Admin | Opens the item, copies bank, number and name, adds the account in Kora |
| 4 | Admin | Pastes the `KPY-SPA-...` reference into Confirmly |
| 5 | Admin | Makes a small real payment and confirms in Kora that it reached the right account |
| 6 | Confirmly | Marks the merchant ready and tells them |

Merchant statuses: **Waiting for setup → Added, needs test → Ready**, plus
**Problem** with a reason the merchant can see.

Until Ready, the shop can set up products, but checkout is paused with a clear
message. It must never quietly send the money to Confirmly instead.

## The admin page ("Payout accounts")

- Waiting items first, oldest at the top, with how long each has waited
- Store, owner email, bank, confirmed account name, masked account number
- "Show and copy" reveals the full number; each reveal is recorded
- Warning when the account name looks unlike the business or owner name. It is
  a prompt to check, not a block: many small shops use a personal account
- Paste box for the reference, "Test passed" and "Report a problem"
- History: who did what and when

## Safety rules

1. Platform admins only, checked on the server for every action.
2. Re-enter the password to reveal a number or mark an account Ready.
3. Reference must match `KPY-SPA-` plus its code. The same reference may be used
   twice only for the same bank account within the same business (branches that
   share one account).
4. **Bank changes:** the old account keeps receiving money until the new one is
   Ready. Today `saveSettlementAccount` retires the old one at once, which would
   stop sales during the wait. Email the owner about every change, and contact
   them another way before approving it.
5. The full account number never goes in an email, a log or an AI request.
6. Each payment stores the reference it used, so a later change cannot rewrite
   history.

## Code changes

1. **Payment profile:** add `koraSplitAccountRef`, the review status, who
   approved it and when. Do not reuse `subAccountCode`: it is unique, so
   branches sharing an account would fail.
2. **Saving bank details** (`lib/merchants/service.ts`): with Kora, a confirmed
   name marks the account ready at once. It must go to Waiting instead.
3. **Checkout** (`lib/payments/service.ts`, `lib/kora/client.ts`): attach the
   merchant's reference at 100%; block checkout if it is not Ready.
4. **Do not pay twice.** `creditPaymentToLedger` adds every verified payment to
   the merchant's Confirmly balance, which they can withdraw. Split payments
   must be skipped, or a merchant could be paid by Kora and again by us.
5. **Settlement text:** payments and settlement pages say money lands in the
   "Confirmly wallet". Show the merchant's masked bank account.
6. **Withdrawals page:** hide it for split merchants with no older balance.
7. **Admin page, emails and audit entries** as above.
8. **Off switch:** `KORA_SPLIT_ENABLED`, off by default, until Kora enables it.

## Tests

- No reference, or not Ready: checkout blocked, Kora never called
- Ready: the order's own merchant reference is sent, never another shop's
- A split payment marks the order paid but adds nothing to the balance
- A bank change keeps the old account live until the new one is Ready
- Non-admins cannot view, reveal or approve
- Wrong or already used references are refused

## Order of work

| Step | Work | Needs |
|---|---|---|
| 0 | Send Kora the questions; get verified and split payments enabled | Owner |
| 1 | Finish and commit the current Kora work | Kora session |
| 2 | Profile fields, review status, admin page | 1 |
| 3 | Split on checkout, balance and wording fixes | 1, and Kora's answers on 100% and field name |
| 4 | Trial with one or two friendly merchants, small real payments | 0, 2, 3 |
| 5 | Open to everyone | 4 |

Steps 2 and 3 share files with the unfinished Kora work, so they should not
start before it is committed.

## Decisions

- Who adds accounts, and a backup person?
- Promised waiting time. Suggested: within one working day.
- Who pays for the small test payment? Suggested: Confirmly, about ₦100-₦200,
  subject to Kora's minimum.

## Found in Kora test mode (12 Dec 2026)

- The field is `split_configuration` (`split_config` is refused as unknown):
  `{"split_type":"percentage","split_accounts":[{"value":"100","split_account_reference":"KPY-SPA-..."}]}`
- Splits are off for our account: code `AA020`, "Split payment not enabled for
  this merchant". So 100% to one recipient is still unproven.
- `POST /charges/bank-transfer` already works in test mode (fee 50 + 3.75 VAT on
  5,500), but it refuses `split_configuration`. A one-time account number in the
  WhatsApp popup cannot be split per merchant unless Kora adds support.

## Waiting on Kora

Kora Support's reply, received 12 Dec 2026:

| Question | Their answer |
|---|---|
| KYC | Still under review. Feedback promised within 24-48 hours; no missing document mentioned |
| Enable splits | Only on a live account, so not before KYC is approved |
| 100% to one recipient, customer pays the fee | Yes. Not yet tested |
| Bulk upload or API for bank accounts | Exists. Request access once verified |
| Learning that a merchant was paid, or that it failed | "A webhook notification will be sent". No event name given |
| Splits on the bank transfer API | Can be requested once verified. Not a confirmed yes |

Once KYC is approved, send one request for: split payments, the bank account API
or bulk upload, and splits on `/charges/bank-transfer`.

Still unanswered:

- Which webhook event and fields report a merchant's payout, paid and failed?
- How much is the payout fee, and is it taken from the merchant or from us?
- Do split payouts count towards the daily payout limit, and what are the limits
  after KYC?
- What is the fee for each payment method?
- How long does approval of a new recipient bank account take?

## Base Tier limits (from the dashboard, 14 Dec 2026)

| | Per transaction | Per day |
|---|---|---|
| All payins | N/A | ₦500,000 |
| Pay with Bank Transfer (Checkout) | ₦200,000 | N/A |
| All payouts | N/A | ₦100,000 |

These are for Confirmly's whole account, so all shops share them. If split payouts
count as payouts, shops together could receive only ₦100,000 a day. Bank transfer
on checkout is the only payin method listed. Orders above ₦200,000 cannot be paid.

## Found in Kora's public docs (14 Dec 2026)

- **Percentage splits can send at most 70% to recipients.** Our 100% example
  above conflicts with this, although Support said 100% is possible. Use a fixed
  (flat) split: it only has to be less than the transaction amount.
- The remainder goes to our default settlement account. Set that to the Kora
  balance so the service fee stays there.
- A failed split lands in our Kora wallet, and we send it by hand.
- Each split payout costs Kora's standard payout fee. The amount is not published.
- Settlement: bank transfer and Pay with Bank are instant; cards are T+1.
- Refunds and chargebacks come out of **our** Kora balance, even when the merchant
  has already been paid. The terms need a way to recover this from the merchant.
- Limits: bank transfer 100 to 10,000,000; card 100 to 1,000,000 (NGN).

Sources: [split FAQ](https://developers.korapay.com/docs/split-payment-faqs),
[Split Payments](https://support.korapay.com/hc/en-us/articles/37894049330450-Split-Payments),
[Refunds](https://support.korapay.com/hc/en-us/articles/33568265121554),
[Chargeback](https://support.korapay.com/hc/en-us/articles/33567729977746-Chargeback).
