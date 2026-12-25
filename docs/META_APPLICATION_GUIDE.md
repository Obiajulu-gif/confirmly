# Applying to Meta as a Tech Provider

Goal: permission for Confirmly to connect merchants' own WhatsApp numbers.
Going direct with Meta, not through Twilio. Nothing has been submitted yet.

## Who can do it

It does not have to be the person who created the Meta app. Two kinds of access
matter, and one person can hold both:

| Access | Needed for |
|---|---|
| **Admin of the business portfolio** that owns the app | Business Verification, Access Verification |
| **Administrator of the Meta app** | App settings, connecting the app to the portfolio, adding people, App Review |

If the creator is the only admin, they add the other person once. If the app is
connected to a portfolio, do this in Meta Business settings; if not, in the App
Dashboard under **Roles**. Never share a Facebook password. Keep at least two
trusted admins so Confirmly cannot be locked out.

## Step 1. Check access (5 minutes)

- [ ] Open [developers.facebook.com/apps](https://developers.facebook.com/apps)
      and find the app Confirmly uses today
- [ ] Check which business portfolio it is connected to. It should be Confirmly
      Limited's, not a personal or developer's one
- [ ] Check that you are an admin of both the app and that portfolio
- [ ] Turn on two-factor authentication

## Step 2. Business Verification (start first, can be slow)

In the App Dashboard: **Use cases > Customize > Tech Provider onboarding >
Start verification**.

Have ready: exact registered name, address, phone, email, website
(`https://www.confirmliy.com`) and registration documents such as the CAC
certificate. The name and address should match the documents exactly.

## Step 3. App settings

Under **Settings > Basic**:

- [ ] Display name with no "WhatsApp", "Facebook" or similar
- [ ] Icon, 1024 x 1024, no Meta logos
- [ ] Contact email that someone checks
- [ ] Category
- [ ] Privacy Policy URL: `https://www.confirmliy.com/privacy` (after publishing)
- [ ] User Data Deletion URL:
      `https://www.confirmliy.com/privacy#delete-your-data` (after publishing)
- [ ] Terms of Service URL: `https://www.confirmliy.com/terms` (after
      publishing). Meta requires one for Live mode
- [ ] App purpose: **Clients**

Do not change the live app's webhook, token, secret or mode while doing this.
Today's ordering depends on them.

## Step 4. Two screen recordings

One per permission. English, 1080p or better, no sound needed. Use test
customers, not real ones, and keep tokens off the screen.

1. **Sending a message** (`whatsapp_business_messaging`): Confirmly sends a
   message, then show it arriving in WhatsApp.
2. **Creating a template** (`whatsapp_business_management`): Confirmly has no
   template screen, so record WhatsApp Manager being used. Meta allows this.

Each permission also needs one successful API call in the 30 days before
submitting. It can take up to 2 days to show.

## Step 5. App Review

Request **advanced access** for only those two permissions. Draft answers:

**whatsapp_business_messaging**

> Confirmly helps small businesses in Nigeria take orders on WhatsApp. After a
> business connects its number, Confirmly receives its customers' messages and
> replies with the product menu, order summary, payment link, receipt and
> delivery updates. The business manages these orders in its Confirmly
> dashboard. Without this permission, we could not send or receive messages for
> the businesses we onboard.

**whatsapp_business_management**

> Businesses connect their own WhatsApp Business account to Confirmly during
> onboarding. We use this permission to read the connected account and phone
> number, subscribe to its webhooks, and manage the message templates used for
> order updates. We only access accounts that a business has chosen to connect.
> Without it, businesses could not use their own number with Confirmly.

The data handling questions must be answered by someone who can speak for
Confirmly Limited. Companies that handle data for us are listed on the privacy
page. Reviewers also need a way in: give them a test merchant account, never a
personal login.

Meta quotes about 24 hours on one page and within a week on another.

## Step 6. Access Verification

After Business Verification, an admin of the portfolio describes how Confirmly
uses other businesses' data. Decision in about 5 days.

> Confirmly is a software platform. Businesses connect their WhatsApp Business
> account so we can receive orders, reply to customers and send receipts for
> them. We use each business's data only to provide this service to it.

## After approval

Building number connection starts; see [PACKAGES_PLAN.md](PACKAGES_PLAN.md).

Sources: Meta's [Tech Provider steps](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/get-started-for-tech-providers),
[WhatsApp App Review](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/app-review),
[submission guide](https://developers.facebook.com/documentation/resp-plat-initiatives/individual-processes/app-review/submission-guide),
[app roles](https://developers.facebook.com/documentation/development/build-and-test/app-roles),
[Business Verification](https://developers.facebook.com/documentation/development/release/business-verification),
[Access Verification](https://developers.facebook.com/documentation/development/release/access-verification),
[basic settings](https://developers.facebook.com/documentation/development/create-an-app/app-dashboard/basic-settings).
