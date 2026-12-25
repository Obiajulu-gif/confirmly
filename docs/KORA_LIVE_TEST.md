# Testing Kora with real money

## How the money moves

A ₦10,000 order. The customer pays ₦10,100 plus Kora's collection fee either way.

| | Splits on | Fallback (now) |
|---|---|---|
| Setting | `KORA_SPLIT_ENABLED=true` | `KORA_SPLIT_ENABLED=false` |
| Kora sends | ₦10,000 to the merchant's bank, ₦100 to us | All ₦10,100 to our Kora balance |
| Merchant's wallet | Nothing added | ₦10,000 added |
| Merchant is paid | By Kora, per sale | When they withdraw and an admin sends it |
| Payout fee | Kora's, still to confirm who it is taken from | ₦100 taken from the withdrawal |
| Refunds | On Kora's dashboard | On Admin → Payouts and refunds |

If splits are on but Kora answers "not enabled" (`AA020`), checkout uses the
fallback by itself. If splits are on and the merchant's account isn't Ready,
checkout is blocked.

## Before you start

`PAYMENT_PROVIDER` applies to every store. Test on this computer, not on the
live site, so no real merchant is moved to Kora.

The live test has its own database (`confirmly-live-test`), settings
(`.env.live-test.local`, never committed) and launcher (`kora-live-test`, port
3200). Never point live keys at the sandbox database: its pretend sales would
count as money Kora can pay out.

1. Paste the live Kora keys into `.env.live-test.local` and restart the app.
2. In Kora's **live** dashboard, under Settings → Security → IP Whitelisting,
   add `162.243.212.237`, our DigitalOcean proxy (see below).
3. Log in at `http://localhost:3200/login`. The email and password are in
   `.env.live-test.local`.
4. Add your own bank account under Settlement. The name must come back from the
   bank.
5. Admin → Payouts and refunds must say **Kora live: real money**.

Kora can't send webhooks to this computer. Use "I have paid, check status" on
the pay page and "Check with Kora" on the payouts page. To test webhooks too, set
`APP_URL` to a tunnel and put `<APP_URL>/api/webhooks/kora` in Kora's dashboard
for pay-ins **and** payouts. The API refuses a per-payout address.

## The proxy

Droplet `confirmly-kora-proxy` (New York, about $4 a month) gives Kora requests
one fixed address. It runs tinyproxy on port 3128, needs a login, and only
connects to `api.korapay.com:443`. Its login is in `FIXIE_URL`; the setting keeps
that name, but it works with any proxy. Kora traffic stays encrypted through it.
The proxy login itself is not encrypted on the way to the Droplet, so treat it as
a way to limit use, not as protection for the Kora keys.

- Log in: `ssh -i ~/.ssh/confirmly-kora root@162.243.212.237`
- Security updates install themselves. It restarts at 03:00 UTC when one needs it.
- The address changes if the Droplet is destroyed.
- If it is down, every Kora request fails, including checkout.

## The test

1. Pay the ₦2,000 order from its pay page. It should ask for ₦2,020 plus Kora's
   fee, then turn PAID.
2. The wallet should show ₦2,000.
3. Withdraw ₦2,000, then send it from Admin → Payouts and refunds. Your bank
   should get ₦1,900 and the page should say Paid.
4. Compare Kora's dashboard with the page: fees, balance and references.

A refund is a separate, optional test on another small order. Do it before real
customers use Kora. Kora may refuse a refund until the sale has settled.

## Limits

- Kora pays out ₦1,000 to ₦10,000,000 at a time, so the smallest withdrawal is
  ₦1,100. The smallest refund is ₦100.
- Kora can't pay out money from older Monnify sales. The admin page refuses it.
- Missed webhooks are caught by the daily check, or by "Check with Kora".
- Settlement stays "pending" on the payments page: Kora has not told us how it
  reports a split payout.
- Chargebacks are handled on Kora's dashboard.
