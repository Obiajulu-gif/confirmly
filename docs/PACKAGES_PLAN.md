# Packages and own-number plan

Status: **four packages agreed, Starter is free** (12 Dec 2026). Nothing built yet. Other prices, limits and the decisions below are open. GIGL delivery stays paused.

## The change

Today every merchant shares one Confirmly WhatsApp number, and customers pick a
store with a code (`START ADASTYLES`). In the new model a business picks a
package while signing up. Higher packages let it connect its own WhatsApp
number and put its own name on what customers see.

## Agreed packages

| | Starter | Growth | Business | Custom |
|---|---|---|---|---|
| For | Trying Confirmly | One busy shop | Several branches | Special needs |
| WhatsApp number | Shared, with store code | **Own number** | Own number, one per branch if wanted | As agreed |
| Orders, verified payments, receipts | Yes | Yes | Yes | Yes |
| Own logo and name on receipts, pay page and chat | Logo on receipts | Yes | Yes, "Powered by Confirmly" removable | Yes |
| Own welcome message and bot wording | No | Yes | Yes | Yes |
| Branches and staff | 1 branch, owner only | 1 branch, a few staff | Several of both | As agreed |
| GIG Logistics delivery | No | Yes | Yes | Yes |
| Reports | Basic | Basic | Full, all branches | Full |
| Price | **Free** | Monthly | Monthly, higher | Quoted |

Growth and Business prices and the exact limits are open. Anything existing merchants already use
(branches, staff, receipt branding) should stay theirs when packages launch.

## Suggested prices (not agreed yet, 13 Dec 2026)

| | Starter | Growth | Business | Custom |
|---|---|---|---|---|
| Monthly | Free | ₦15,000 | ₦40,000 | From ₦100,000 |
| Yearly (2 months free) | Free | ₦150,000 | ₦400,000 | Quoted |

Shops on paid packages pay Meta separately. The charge per paid order is below.

Prices checked the same day, as monthly cost:

- Bumpa: ₦5,000 and ₦10,000 (billed quarterly), about ₦25,000 (billed every
  six months) and ₦62,500 (billed yearly).
- Catlog: ₦2,750, ₦6,500, ₦12,500 and ₦25,000.
- WhatsApp platforms: Siteti from ₦46,400 (third-party article), Go4whatsup
  from ₦60,000.

Costs to cover, at about ₦1,396 to $1 and a guessed 10 replies per order:

- Each Starter shop with 30 orders a month adds about ₦2,800 in Meta charges
  once the shared number's free 1,000 replies are used.
- 50 such shops cost about ₦131,000 a month, or 9 Growth subscriptions.
- Suggested: limit Starter to 30 orders a month. Not agreed yet.

Not included: hosting, AI, payment fees on subscriptions, support time and tax.

## Alternative: same prices with chat limits (suggested, 13 Dec 2026)

The owner asked for prices that include Meta's chat cost, with caps. Meta gives
each number 1,000 free replies a month, so paid packages stop there.

| | Starter | Growth | Business |
|---|---|---|---|
| Monthly | Free | ₦15,000 | ₦40,000 |
| Replies included | 300 | 1,000 | 1,000 per number, up to 5 numbers |
| Orders, at a guessed 10 replies each | 30 | 100 | 100 per number |

- Warn at 80%. At 90% take no new automatic orders, keeping 10% to finish open
  ones. Stop at 100%.
- Extra replies are off by default. The shop adds a card with Meta and sets its
  own limit; 1,000 extra is about ₦10,300 at ₦1,530 to $1.
- Templates have no free allowance, so keep them off without a card and limit.
- Needs code: count delivered replies per number per month, enforce the limits.
- To confirm: a shop can connect without a card, and real replies per order.
- Confirmly cannot pay Meta for a shop's own number on the direct route. Selling
  extra replies ourselves would need a partner that bills us, such as Twilio.

## Alternative: Meta included in the subscription (suggested, 13 Dec 2026)

The owner asked whether paid packages can include Meta's charge. Yes, but only
through a partner with a Meta credit line, or by becoming a Solution Partner.

| One own number | Growth (1,000 replies) | Business (3,000 replies) |
|---|---|---|
| Through Twilio: price | ₦42,000 | ₦120,000 |
| Through Twilio: message cost | about ₦25,600 | about ₦76,700 |
| Own credit line, later: price | ₦15,000 | ₦60,000 |
| Own credit line: message cost | ₦0 | about ₦20,500 |

- Twilio adds $0.005 to each message, sent and received. Assumes 10 of each per
  order, ₦1,530 to $1, and no free 1,000 replies through Twilio (to confirm).
- 360dialog adds nothing per message but costs from $300 a month with 5 numbers.
- Confirmly owes the bill even if a shop does not pay, so shops prepay and limits
  are enforced. Promotions are never included.
- Suggested: start direct with Meta at ₦15,000, capped at the free 1,000 replies;
  offer the Twilio price only to shops that want one bill; seek a credit line later.

## Charge per paid order (suggested rates, 13 Dec 2026)

The owner decided Confirmly will charge on transactions, Starter included, and
that the customer pays it. The rates are not agreed yet.

| | Starter | Growth | Business |
|---|---|---|---|
| Charge | 2% | 1% | 0.5% |
| Least per order | ₦100 | None | None |
| Most per order | ₦2,000 | ₦1,000 | ₦500 |
| On a ₦10,000 order | ₦200 | ₦100 | ₦50 |

- Charge on products only, not on delivery. Add it to the order as "Service fee".
  The shop receives its full product and delivery amount.
- Show the fee in the WhatsApp order summary, before the customer confirms, and
  again on the payment page and receipt.
- Starter with 30 orders of ₦10,000: ₦6,000 earned, about ₦3,100 spent on
  messages (guessed 10 replies per order), about ₦2,900 left.
- Kora's own collection fee is separate and the customer already pays it, so the
  customer sees two fees.
- Collecting it: work out the charge in kobo, then send Kora a flat split with
  the shop's amount. Kora's docs say the rest goes to our default settlement
  account.
- Kora also charges a payout fee on each split. If we pay it, it could use up the
  smaller service fees, so settle the rates after Kora gives the amount.
- Splits need Kora's KYC approval first. Today the shop gets 100%.
- `creditPaymentToLedger` credits every verified payment, so the service fee must
  be left out or the shop would be credited with it.
- Before launch: explain the fee at signup and in the terms, record it on each
  order and payment, and decide whether a refund returns it.

## What Meta requires (from Meta's docs)

- Confirmly must become a **Tech Provider**: Business Verification, App Review
  (with videos) and Access Verification. Merchants then connect a number inside
  our onboarding through Embedded Signup.
- Onboarding limit: 10 new WhatsApp accounts per 7 days by default, 200 after
  all three checks.
- The merchant owns the number and account, and **must add its own payment
  method with Meta**. Only Solution Partners can put merchants on their own
  credit line.
- A merchant can keep using the WhatsApp Business app on the same number. On
  that number broadcast lists, disappearing messages, view-once and live
  location in 1:1 chats are switched off. Group chats stay but don't sync.
- Since 1 Oct 2026 Meta charges for ordinary replies after **1,000 free per
  phone number per month**. Without a payment method, replies past 1,000 are
  **not delivered**. The shared number has one allowance for all its merchants.

- Meta's Nigeria rates from 1 Oct 2026: replies and utility $0.0067 each,
  marketing $0.0516 each.

Not confirmed: any Nigeria restriction on keeping the Business app.

## Direct with Meta, or through Twilio?

Chosen: **direct with Meta**. Confirmly already talks to Meta's Cloud API.
Twilio does not remove the approval steps: its guide asks for the same Business
Verification, App Review and Access Verification, then adds a Twilio link.

| | Direct with Meta | Through Twilio |
|---|---|---|
| Meta approvals | Needed | Needed, plus linking Twilio (1-2 working days) |
| Who pays for messages | Each merchant pays Meta with its own payment method | Meta bills Twilio, Twilio bills **Confirmly**; we recover it from merchants |
| Extra fee | None | $0.005 per message, sent or received, on top of Meta's fee |
| Shop already uses the number in the WhatsApp Business app | Can keep it (Nigeria to be confirmed) | Must delete that WhatsApp account first |
| Work in our code | Make today's client multi-number | Rewrite sending, receiving, menus and order form for Twilio's API, with one Twilio subaccount per shop |

Twilio's real advantage is that merchants need no payment method with Meta. Keep
it as the fallback if many merchants cannot add one.

**Keeping the Business app in Nigeria is unconfirmed.** Meta's page lists no
countries. Older third-party lists exclude Nigeria; a newer one says it has been
supported since April 2026. Test with one real +234 Business app number before
promising it.

## How a merchant connects a number (direct)

1. Merchant clicks "Connect WhatsApp" and signs in with Facebook (Embedded
   Signup **v4**; v2 and v3 ended on 15 Oct 2026).
2. They choose or create a business portfolio and WhatsApp account, and confirm
   the number with a code.
3. Our server swaps the returned code for that merchant's token and stores it
   encrypted.
4. We subscribe to that account's webhooks and register the number. Numbers
   still used in the Business app are not registered again; instead we must
   sync contacts and chats within 24 hours.
5. Merchant adds a payment method with Meta. We show this as a to-do until done.

Meta also offers a ready-made sign-up page (Hosted Embedded Signup) that is just
a link. It suits a first pilot, for numbers not used in the Business app.

## Meta application checklist

Step-by-step version: [META_APPLICATION_GUIDE.md](META_APPLICATION_GUIDE.md).

- [ ] Meta business portfolio for Confirmly Limited, two-factor on
- [ ] Business Verification (name, address, phone, email, website, documents)
- [ ] Meta app with icon, category and contact email; no "WhatsApp" or "WA" in
      the name or icon. Twilio's guide says to use a new app; check whether the
      existing one is acceptable when going direct
- [ ] Privacy policy page: drafted at `/privacy`, not published yet
- [ ] Terms of service page: drafted at `/terms`, not published yet
- [ ] Video 1: Confirmly sends a message and it arrives in WhatsApp
- [ ] Video 2: creating a message template
- [ ] App Review for `whatsapp_business_messaging` and
      `whatsapp_business_management`, with the data handling questions
- [ ] Access Verification (about 5 working days after approval)

Twilio estimates 3-4 weeks for approval plus linking. Business Verification
alone can take several weeks in some regions.

## What has to change in Confirmly

1. **Plan on the Business.** Plan, status and renewal date, plus one
   `lib/plans` module that answers "can this business use X?". Checked on the
   server, never only hidden in the screen.
2. **A WhatsApp connection record** per business or branch: phone number id,
   account id, display number, encrypted token, status.
3. **Incoming messages.** The webhook currently ignores every number except
   ours. It must look up the connection by `phone_number_id`. On an own number
   the customer goes straight to that shop, with no store code or shop list.
4. **Customer sessions.** `WaSession` allows one row per customer phone. It must
   become one per customer and per number, or a chat with shop A would leak into
   shop B. Flow sessions need the number too.
5. **Outgoing messages.** Sending reads one token and number from the
   environment. It must use the merchant's connection.
6. **Order form (WhatsApp Flow).** The published Flow lives in our WhatsApp
   account, so each merchant account is expected to need its own copy and key.
   Own numbers can start on the existing list menus.
7. **Merchant replies from the app.** When the owner answers in the Business
   app, the bot should go quiet, using the existing human-takeover state.
8. **Branding.** Confirmly's name is fixed in the welcome text, Flow footer,
   pay page and receipts.
9. **Billing.** Kora documents no recurring charge that we could find. Start
   with a monthly Kora payment link, reminders and a grace period.
10. **Lapse rule.** When a plan lapses, do not cut off open orders. Proposed:
    7 days' grace, then the own-number bot pauses and the store returns to
    Starter on the shared number. Nothing is deleted.

## Order of work

| Step | Work | Depends on |
|---|---|---|
| 0 | Publish the privacy policy and terms; apply as a Meta Tech Provider; add a payment method to the shared number | Faith / Confirmly Limited |
| 1 | Finish and commit the Kora work | Kora session |
| 2 | Plans, limits and the package step in onboarding | Agreed packages |
| 3 | Branding (name, logo, welcome text) | 2 |
| 4 | Number routing, tested with our own second number | 1, 2 |
| 5 | Self-serve "Connect your number", with a few pilot shops | 0, 4 |
| 6 | Package billing | 1, 2 |
| 7 | GIG Logistics as a package feature | 2 |

## Decisions for the owner

Agreed:

- The four packages and their split.
- Starter is free.
- Confirmly charges on transactions, Starter included. The customer pays.
- Go direct with Meta, so merchants pay Meta for their own messages.

Still open:

1. What do Growth and Business cost per month? Suggested: ₦15,000 and ₦40,000.
2. What is the charge per paid order? Suggested: 2%, 1% and 0.5%.
3. Do own-number shops still appear in the public store list? Suggested: yes,
   with a switch to hide.
4. Exact limits. Suggested for Starter, Growth and Business: 1, 1 and 5
   branches; 0, 3 and 15 extra staff.

Sources: Meta's [pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing),
[Embedded Signup](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/overview),
[Business app users](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users)
and [Tech Provider](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/get-started-for-tech-providers) pages.
Also Twilio's [integration guide](https://www.twilio.com/docs/whatsapp/isv/tech-provider-program/integration-guide),
[FAQ](https://www.twilio.com/docs/whatsapp/tech-provider-program/faq) and
[pricing](https://www.twilio.com/en-us/whatsapp/pricing), and Meta's
[Postman collection](https://www.postman.com/meta/whatsapp-business-platform/collection/wlk6lh4/whatsapp-cloud-api).
