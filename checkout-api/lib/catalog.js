"use strict";
/* The server sets every price. Prices include US sales tax in every state (decision 14 Dec 2026, to revisit),
   so Stripe Tax stays off and nothing is added at checkout. Unit prices live in the Stripe catalog under these lookup keys
   (made by scripts/setup-catalog.js); the amounts here guard against a price being changed by mistake. */
const CATALOG = {
  "BMS16S200-RC1": {
    name: "American BMS 200A",
    maxOnline: 49,
    tiers: [
      { min: 1, max: 9, lookupKey: "abms_200a_unit_1_9", amount: 74900 },
      { min: 10, max: 49, lookupKey: "abms_200a_unit_10_49", amount: 67900 }
    ]
  }
};
const SHIPPING = {
  US: { amount: 2500, name: "Ground shipping", min: 2, max: 5 },
  CA: { amount: 4500, name: "Ground shipping, duties included", min: 4, max: 8 }
};
/* From Stripe's implementation planner (hosted Checkout, opened from the web). */
const INTEGRATION_SHAPE = { integration_identifier: "hosted_web_0001", origin_context: "web" };
function tierFor(sku, qty) {
  const p = CATALOG[sku];
  if (!p) return null;
  return p.tiers.find(t => qty >= t.min && qty <= t.max) || null;
}
module.exports = { CATALOG, SHIPPING, INTEGRATION_SHAPE, tierFor };
