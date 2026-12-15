AMERICAN BMS CHECKOUT SERVICE (version 2, December 2026)
========================================================
Turns the americanbms.com cart into a Stripe Checkout page, confirms each payment with
Stripe, and tells the confirmation page what Stripe reports. The website stays on GitHub
Pages; only this folder runs on Vercel. Built to the plan from Stripe's implementation
planner (hosted Checkout, opened from the web).

Endpoints
  POST /api/checkout       cart in, Stripe Checkout URL out (server sets every price)
  GET  /api/order-status   ?session_id=cs_... the payment status Stripe reports
  POST /api/webhook        Stripe events; marks each paid order "to_ship"

Where orders show up
  Stripe Dashboard > Payments. Each paid order's payment carries metadata
  fulfillment_status = to_ship (awaiting_payment for bank debits still clearing,
  payment_failed if one fails). Search payments for fulfillment_status:to_ship.
  When boards ship, set fulfillment_status to shipped on that payment.
  Turn on email notifications for successful payments in Stripe settings if wanted.

Prices
  Prices live in the Stripe catalog under lookup keys abms_200a_unit_1_9 ($749) and
  abms_200a_unit_10_49 ($679), tax inclusive, as is the shipping charge. The test catalog already exists. For live payments run, once:
      STRIPE_SECRET_KEY=<live key> node scripts/setup-catalog.js
  lib/catalog.js holds the same amounts as a guard: checkout stops if Stripe's price differs.
  If prices change, change lib/catalog.js, the Stripe prices (new prices with the same
  lookup keys, transfer_lookup_key) and site/js/config.js together.

Environment variables in Vercel (Settings > Environment Variables)
  STRIPE_SECRET_KEY       secret key, test key first. Paste it yourself; never in email or chat.
  STRIPE_WEBHOOK_SECRET   signing secret of the webhook endpoint below
  SITE_URL                https://americanbms.com
  ALLOWED_ORIGINS         https://americanbms.com,https://www.americanbms.com
                          (add http://localhost:8642 while testing from the local preview)
  STRIPE_AUTOMATIC_TAX    false. Prices include US sales tax in every state and no tax is added
                          at checkout (decision 14 Dec 2026, to revisit in a few months). If Stripe
                          Tax is used later, add registrations first; with tax inclusive prices it
                          then works out the tax inside the price.

Webhook (Stripe Dashboard > Developers > Webhooks > Add endpoint)
  URL     https://<project>.vercel.app/api/webhook
  Events  checkout.session.completed, checkout.session.async_payment_succeeded,
          checkout.session.async_payment_failed

Website
  site/js/config.js  checkout.apiUrl = https://<project>.vercel.app/api/checkout
  The live site stays in quote mode while pricingApproved is false. The local preview
  uses the endpoint as soon as apiUrl is set, so test orders run from the preview.

Test card  4242 4242 4242 4242, any future date, any CVC, any ZIP.

Tests  npm install, then npm test (13 tests, Stripe mocked).
