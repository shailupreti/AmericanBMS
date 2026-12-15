"use strict";
/* POST /api/webhook: Stripe events for Checkout. Needs STRIPE_WEBHOOK_SECRET (the endpoint's signing secret).
   The body is read raw so the Stripe signature can be verified. */
const { makeWebhookHandler } = require("../lib/handlers");
const { getStripe } = require("../lib/stripe");
const handler = makeWebhookHandler(getStripe, process.env);
module.exports = handler;
module.exports.config = { api: { bodyParser: false } };
