"use strict";
/* POST /api/checkout: turns the americanbms.com cart into a Stripe Checkout Session.
   Environment: STRIPE_SECRET_KEY, SITE_URL, ALLOWED_ORIGINS, STRIPE_AUTOMATIC_TAX (see README.txt). */
const { makeCheckoutHandler } = require("../lib/handlers");
const { getStripe } = require("../lib/stripe");
module.exports = makeCheckoutHandler(getStripe, process.env);
