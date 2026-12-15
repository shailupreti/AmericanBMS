"use strict";
/* POST /api/webhook: Stripe events for Checkout. Needs STRIPE_WEBHOOK_SECRET (the endpoint's signing secret).
   Uses Vercel's web handler form (a fetch function), so the body arrives exactly as Stripe signed it. */
const { makeWebhookFetch } = require("../lib/handlers");
const { getStripe } = require("../lib/stripe");
module.exports = { fetch: makeWebhookFetch(getStripe, process.env) };
