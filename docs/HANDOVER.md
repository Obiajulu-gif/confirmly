# Confirmly handover

25 December 2026

The code is built and tested, but none of it is live. The remaining work is mostly on Meta, Vercel, Google and Kora.

- **Finished:** the Kora integration, simpler dashboard, shorter WhatsApp messages, and store and customer locations for delivery.
- **Where it is:** the branch `feat/kora-integration`, which includes the `main` changes up to 16 December. It has not been merged into `main`.
- **Accounts needed:** Meta Business, Vercel, Google Cloud, Kora, Resend, Namecheap and GitHub. Ask DevFoma for access.

Keys and passwords are not in this document, because the repository is public. Ask DevFoma for the env files directly.

## What to do, in order

### 1. Publish the new WhatsApp order form

The form customers see still says Monnify in three places. This step can be done now, on its own, without releasing the code. Meta does not allow a published form to be edited, so a new one replaces it.

1. Open WhatsApp Manager, choose the Confirmly account, then **Account tools → Flows**.
2. Create a flow named "Confirmly order 2", category **Other**.
3. Open its JSON editor and replace everything with the contents of `flows/order-flow.json`. Do not use the file with "template" in its name.
4. Copy the endpoint address, phone number and app from the current form. The address should be `https://www.confirmliy.com/api/whatsapp/flow`.
5. Run the health check, then publish and copy the new Flow ID.
6. In Vercel, note the current value of `WHATSAPP_ORDER_FLOW_ID`, replace it with the new ID for Production, and redeploy the current deployment.
7. Send the WhatsApp number a new message and open the new "Shop now" card. It should say "Pay securely".

Leave the old form published for now, because older cards in customers' chats still open it. To undo the change, put the old ID back and redeploy.

### 2. Get a Google Maps key

The key lets customers and stores type an address and see a delivery fee. Without it, they can still send a location from WhatsApp, and stores can use their current location or paste a Google Maps link.

1. In Google Cloud, turn on billing and the **Geocoding API**.
2. Create a key and restrict it to the Geocoding API. Set a daily limit.
3. Add it in Vercel as `GOOGLE_MAPS_API_KEY`.

### 3. Check the delivery company settings

Once the GIG Logistics login is in Vercel, the courier is on; there is no separate switch. The code uses their test server unless told otherwise. Check that `GIGL_BASE_URL` is the live address, `https://thirdpartynode.theagilitysystems.com`, and that `GIGL_EMAIL` and `GIGL_PASSWORD` are set.

### 4. Set up email with Resend

Confirmly sends its emails through [Resend](https://resend.com). The live settings have not been checked, and no withdrawal email has been sent for real.

1. In Resend, check that `confirmliy.com` shows as **Verified**. Its email records are already in the domain's DNS.
2. In Vercel, check that `RESEND_API_KEY` is set for Production. If not, create a key in Resend with sending access only. Never put it in this repository.
3. Set `EMAIL_FROM` to `Confirmly <support@confirmliy.com>`.
4. Send a message to support@confirmliy.com from another account and check that it arrives. Resend only sends, so this inbox is separate. The domain's mail goes to Zoho, so the address must exist there.
5. After the release in step 5, sign up with a test account and check that the confirmation email arrives. Resend's **Emails** page shows what was sent and any errors.

| Email | Sent when | If email is not set up |
| --- | --- | --- |
| Confirm your email | Someone signs up, or asks for a new link. Works for 24 hours | The account still works, but no email is sent |
| Reset password | Someone uses "Forgot password". Works for 30 minutes | No email is sent, so they cannot reset it themselves |
| Staff invitation | A merchant invites a branch agent. Works for 7 days | The merchant copies the link from the page |
| Withdrawal successful | Kora confirms that a payout reached the bank. Sent once, to the person who asked for it | The payout still completes, with no email |

The withdrawal email only works for payouts sent through Kora, so stores will not get it while `PAYMENT_PROVIDER` is `MONNIFY`. Emails that fail are not sent again automatically. If `PAYMENT_FALLBACK_EMAIL_DOMAIN` is empty, Kora checkout uses the domain in `EMAIL_FROM` for customers who gave no email.

### 5. Review and release the code

> A deployment updates the database it is connected to. Check in Vercel that preview deployments do not use the live `DATABASE_URL`.

1. Review the branch `feat/kora-integration` against `main`.
2. Back up the live database. The release adds four database updates.
3. Keep `PAYMENT_PROVIDER` as `MONNIFY`, `KORA_IDENTITY_ENABLED` as `false` and `KORA_SPLIT_ENABLED` as `false`.
4. Merge into `main`, then place one small order to check the form, payment and receipt.

Setting `PAYMENT_PROVIDER` to `KORA` moves every store at once. Read "Waiting on Kora" below first.

## Decision needed: who pays the courier

When a customer picks GIG Logistics, they pay the courier fee with their order, and that fee goes to the store with the rest of the money. Confirmly then books the courier automatically on its own GIG Logistics account. If GIG charges that account, Confirmly pays for delivery and is not paid back.

Check first how the GIG account is billed. If Confirmly is charged, there are two ways to fix it:

- **Keep the courier fee back (recommended).** Confirmly holds the fee from the store's money and uses it to pay GIG.
- **Let stores pay GIG themselves.** Turn off automatic booking until each store has its own GIG account.

Settle this before offering the courier to more stores.

## Waiting on Kora

Kora approved the company's documents, and a live payment and a live payout both worked. Real stores should not move to Kora until these answers arrive:

- **Split payments:** Kora still has to turn this on, so sales can go straight to stores' banks.
- **Collecting and paying out:** Kora should confirm in writing that Confirmly may collect sales and send them to stores by payout until splits are on.
- **Daily limits:** on 14 December, before the documents were approved, the Kora dashboard limited all payouts together to ₦100,000 a day and one bank transfer at checkout to ₦200,000. Check whether these limits have been raised, and whether split payouts count towards them.
- **BVN and NIN checks:** request access on the Identity page of the Kora dashboard. Then run one real check before setting `KORA_IDENTITY_ENABLED` to `true`.

Before setting `PAYMENT_PROVIDER` to `KORA`, add the Kora keys, `FIXIE_URL` and `PAYMENT_FALLBACK_EMAIL_DOMAIN` in Vercel, and set the live webhook in Kora to `https://www.confirmliy.com/api/webhooks/kora`. Kora only accepts payouts from the approved server address, which is why `FIXIE_URL` is needed.

## How delivery locations work

- **Stores** add their location at sign-up, or later under **Products → Delivery**. Home reminds stores that have not added one. The courier also needs the store's phone number, which is on the same page.
- **Customers** can send a location in WhatsApp, either where they are or any place on the map. With the Google Maps key, they can also type an address, in the order form or the chat.
- **Fees** come from the store's distance prices, the courier's live price, or the store's own delivery areas. If the courier's price changes before a customer confirms a chat order, they see the new total first.

## What was tested

All 310 automated tests pass. Store sign-up and the Delivery page were also checked in a browser, at desktop and phone sizes.

These have not been tested with the real services:

- [ ] Typed addresses with a real Google Maps key
- [ ] A courier price and booking on the live GIG Logistics account
- [ ] A BVN or NIN check with Kora
- [ ] The new order form on Meta
- [ ] A withdrawal email sent through Resend
- [ ] The browser test suite in the project, which was updated but not run

## Settings (env)

These are the setting names only. `.env.example` explains each one.

| Group | Settings |
| --- | --- |
| Site and database | `APP_URL`, `GOOGLE_SITE_VERIFICATION`, `DATABASE_URL`, `AUTH_SECRET`, `ENCRYPTION_KEY`, `RECEIPT_TOKEN_SECRET`, `DEMO_MERCHANT_EMAIL`, `DEMO_MERCHANT_PASSWORD`, `DEMO_MODE`, `ADMIN_EMAILS`, `NUDGE_ENABLED`, `CRON_SECRET` |
| WhatsApp | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_GRAPH_VERSION`, `WHATSAPP_PUBLIC_NUMBER`, `WHATSAPP_FLOW_ENABLED`, `WHATSAPP_ORDER_FLOW_ID`, `WHATSAPP_FLOW_PRIVATE_KEY`, `WHATSAPP_FLOW_PRIVATE_KEY_PASSPHRASE` |
| Kora and payments | `PAYMENT_PROVIDER`, `KORA_BASE_URL`, `KORA_SECRET_KEY`, `KORA_PUBLIC_KEY`, `FIXIE_URL`, `KORA_ENCRYPTION_KEY`, `PAYMENT_FALLBACK_EMAIL_DOMAIN`, `KORA_SPLIT_ENABLED`, `KORA_AUTO_PAYOUT_ENABLED`, `KORA_IDENTITY_ENABLED` |
| Monnify | `MONNIFY_BASE_URL`, `MONNIFY_API_KEY`, `MONNIFY_SECRET_KEY`, `MONNIFY_CONTRACT_CODE`, `MONNIFY_SUBACCOUNT_ENABLED`, `MONNIFY_PLATFORM_FEE_PERCENT` |
| Delivery | `GOOGLE_MAPS_API_KEY`, `GIGL_BASE_URL`, `GIGL_EMAIL`, `GIGL_PASSWORD` |
| Email | `RESEND_API_KEY`, `EMAIL_FROM` |
| AI and pictures | `NVIDIA_API_KEY`, `NVIDIA_BASE_URL`, `NVIDIA_ORDER_MODEL`, `NVIDIA_IMAGE_API_KEY`, `NVIDIA_IMAGE_BASE_URL`, `NVIDIA_IMAGE_MODEL`, `NVIDIA_IMAGE_WIDTH`, `NVIDIA_IMAGE_HEIGHT`, `NVIDIA_IMAGE_STEPS`, `NVIDIA_IMAGE_CFG_SCALE`, `NVIDIA_IMAGE_TIMEOUT_MS`, `NVIDIA_IMAGE_GENERATION_ENABLED`, `ALLOW_UNAPPROVED_AI_PRODUCT_IMAGES`, `PRODUCT_IMAGE_MAX_BYTES` |
| Other | `SENTRY_DSN`, `INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY` |

## Where to find things

| What | Where in the project |
| --- | --- |
| All settings, with notes | `.env.example` |
| Order form and publishing steps | `flows/order-flow.json`, `docs/whatsapp-flow.md` |
| Kora plans | `docs/KORA_MIGRATION_PLAN.md`, `docs/KORA_SPLIT_ACCOUNTS_PLAN.md` |
| Address lookup | `lib/geo.ts` |
| Courier prices and booking | `lib/gigl/service.ts` |
| Payout limits that need an admin | `lib/payments/fees.ts` |
| Email sending and wording | `lib/email.ts` |
| Support email address | `lib/contact.ts` |
| Location tests | `tests/integration/locations.test.ts` |
