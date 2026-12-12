# Adding merchants to Kora split payments

Status: **plan only, nothing built** (12 Dec 2026). The owner chose option A in
[KORA_MIGRATION_PLAN.md](KORA_MIGRATION_PLAN.md): Kora sends each sale straight
to the merchant's bank.

## The idea

Kora has no API for adding a merchant's bank account. A person adds it in Kora's
dashboard, which gives a reference like `KPY-SPA-12345`. A page in Confirmly's
admin prepares each one, checks it and switches the merchant on. No AI and no
robot logging in to Kora: its terms restrict robots without written permission.

If Kora offers an API or bulk upload, it replaces steps 2-3 below and the rest
stays the same.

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

- Can one recipient receive 100%, and who pays the fee?
- Can the bank transfer API be split per merchant?
- Do splits work in test mode?
- How do we learn that a merchant's share has settled, or failed?
- Who funds a refund or chargeback after the merchant has been paid?
