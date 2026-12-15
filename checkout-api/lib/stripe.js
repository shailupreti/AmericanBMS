"use strict";
/* One Stripe client per warm function instance. The secret key comes only from server configuration. */
let client = null;
function getStripe() {
  if (client) return client;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) { const e = new Error("STRIPE_SECRET_KEY is not set"); e.code = "not_configured"; throw e; }
  const Stripe = require("stripe");
  client = new Stripe(key, { maxNetworkRetries: 2, appInfo: { name: "americanbms-checkout", version: "2.0.0" } });
  return client;
}
module.exports = { getStripe };
