"use strict";
/* Creates the American BMS 200A product and its two unit prices in a Stripe account, once.
   Safe to run again: it skips prices whose lookup key already exists.
   Usage: STRIPE_SECRET_KEY=sk_test_... node scripts/setup-catalog.js   (then again with the live key at launch) */
const Stripe = require("stripe");
const { CATALOG } = require("../lib/catalog");
(async () => {
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  const sku = "BMS16S200-RC1", item = CATALOG[sku];
  const found = await stripe.products.search({ query: "metadata['sku']:'" + sku + "'" });
  const product = found.data[0] || await stripe.products.create({
    name: item.name, tax_code: "txcd_99999999", shippable: true,
    description: "48 V class BMS for LFP, BMLMP and sodium ion packs, 200 A. Model " + sku + ".",
    images: ["https://americanbms.com/assets/img/board-hero-1000.png"], url: "https://americanbms.com/bms-200a.html",
    metadata: { sku }
  });
  for (const t of item.tiers) {
    const have = await stripe.prices.list({ lookup_keys: [t.lookupKey], limit: 1 });
    if (have.data[0] && have.data[0].tax_behavior === "inclusive") { console.log("exists", t.lookupKey, have.data[0].id); continue; }
    const p = await stripe.prices.create({ product: product.id, currency: "usd", unit_amount: t.amount, tax_behavior: "inclusive",
      lookup_key: t.lookupKey, transfer_lookup_key: true, nickname: item.name + " " + t.min + " to " + t.max + " units", metadata: { sku } });
    console.log("created", t.lookupKey, p.id);
  }
})().catch(e => { console.error(e.message); process.exit(1); });
