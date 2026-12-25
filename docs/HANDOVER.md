# Confirmly handover

25 December 2026

The code is built and tested, but none of it is live. The remaining work is mostly on Meta, Vercel, Google and Kora.

- **Finished:** the Kora integration, simpler dashboard, shorter WhatsApp messages, and store and customer locations for delivery.
- **Where it is:** the branch `feat/kora-integration`, which includes the `main` changes up to 16 December. It has not been merged into `main`.
- **Accounts needed:** Meta Business, Vercel, Google Cloud, Kora and GitHub. Ask DevFoma for access.

This repository is public, so two topics are only in the [full handover](https://claude.ai/artifact/D2EgJLucb41wXPgUMYF2w5): the open decision about courier fees, and what we are waiting for from Kora. **Read both before releasing.** Ask DevFoma to share it with you.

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

### 4. Review and release the code

> A deployment updates the database it is connected to. Check in Vercel that preview deployments do not use the live `DATABASE_URL`.

1. Review the branch `feat/kora-integration` against `main`.
2. Back up the live database. The release adds four database updates.
3. Keep `PAYMENT_PROVIDER` as `MONNIFY`, `KORA_IDENTITY_ENABLED` as `false` and `KORA_SPLIT_ENABLED` as `false`.
4. Merge into `main`, then place one small order to check the form, payment and receipt.

Setting `PAYMENT_PROVIDER` to `KORA` moves every store at once. Do not change it before reading the Kora section of the full handover.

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
- [ ] The browser test suite in the project, which was updated but not run

## Where to find things

| What | Where in the project |
| --- | --- |
| All settings, with notes | `.env.example` |
| Order form and publishing steps | `flows/order-flow.json`, `docs/whatsapp-flow.md` |
| Kora plans | `docs/KORA_MIGRATION_PLAN.md`, `docs/KORA_SPLIT_ACCOUNTS_PLAN.md` |
| Address lookup | `lib/geo.ts` |
| Courier prices and booking | `lib/gigl/service.ts` |
| Payout limits that need an admin | `lib/payments/fees.ts` |
| Location tests | `tests/integration/locations.test.ts` |
