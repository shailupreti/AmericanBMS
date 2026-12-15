"use strict";
/* Request handlers for the American BMS checkout service. They take a function that returns a Stripe
   client, so tests can pass a mock. Durable order state lives in Stripe: the Checkout Session and its
   PaymentIntent (metadata.fulfillment_status), so this service keeps no database. */
const crypto = require("crypto");
const { CATALOG, SHIPPING, INTEGRATION_SHAPE, tierFor } = require("./catalog");

const DEFAULT_ORIGINS = "https://americanbms.com,https://www.americanbms.com";
const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;
const SESSION_ID = /^cs_(test|live)_[A-Za-z0-9]{10,300}$/;
const PRICE_CACHE_MS = 5 * 60 * 1000;

function cors(req, res, env, methods) {
  const allowed = (env.ALLOWED_ORIGINS || DEFAULT_ORIGINS).split(",").map(s => s.trim()).filter(Boolean);
  const origin = (req.headers && req.headers.origin) || "";
  const ok = allowed.includes(origin);
  if (ok) res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", methods);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cache-Control", "no-store");
  return ok;
}

function parseBody(req) {
  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = null; } }
  return b && typeof b === "object" ? b : null;
}

/* ---------- prices from the Stripe catalog, by lookup key ---------- */
function makePriceResolver(getStripe) {
  const cache = new Map();
  return async function priceFor(lookupKey, expectedAmount) {
    const hit = cache.get(lookupKey);
    if (hit && Date.now() - hit.at < PRICE_CACHE_MS) return hit.id;
    const list = await getStripe().prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 });
    const price = list && list.data && list.data[0];
    if (!price || price.currency !== "usd" || price.unit_amount !== expectedAmount || price.type !== "one_time") {
      const e = new Error("Price " + lookupKey + " is missing or does not match the catalog");
      e.code = "price_mismatch";
      throw e;
    }
    cache.set(lookupKey, { id: price.id, at: Date.now() });
    return price.id;
  };
}

/* ---------- POST /api/checkout ---------- */
function makeCheckoutHandler(getStripe, env) {
  const priceFor = makePriceResolver(getStripe);
  return async function checkout(req, res) {
    const okOrigin = cors(req, res, env, "POST, OPTIONS");
    if (req.method === "OPTIONS") return res.status(204).end();
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
    if (!okOrigin) return res.status(403).json({ error: "Origin not allowed" });

    const body = parseBody(req);
    const items = body && Array.isArray(body.items) ? body.items : [];
    const country = body && typeof body.country === "string" ? body.country.toUpperCase() : "";
    if (!SHIPPING[country]) return res.status(400).json({ error: "Online checkout covers the US and Canada only" });
    if (!items.length || items.length > 5) return res.status(400).json({ error: "Your cart is empty" });
    /* One checkout click = one operation. The browser sends the same request_id if it retries that click,
       so a retried request gets the same Checkout Session back instead of a second one. */
    const requestId = body && REQUEST_ID.test(String(body.request_id || "")) ? String(body.request_id) : crypto.randomUUID();

    let lineItems;
    try {
      lineItems = [];
      for (const it of items) {
        const sku = it && it.sku, q = parseInt(it && it.qty, 10);
        const p = CATALOG[sku];
        if (!p || !Number.isInteger(q) || q < 1 || q > p.maxOnline) return res.status(400).json({ error: "Please check the quantity in your cart" });
        const tier = tierFor(sku, q);
        if (!tier) return res.status(400).json({ error: "Please ask for a quote for this quantity" });
        lineItems.push({ price: await priceFor(tier.lookupKey, tier.amount), quantity: q });
      }
    } catch (e) {
      console.error("checkout catalog", e.code || "", e.message);
      return res.status(e.code === "not_configured" ? 503 : 500).json({ error: "Checkout is not configured" });
    }

    /* Send the buyer back to the site they started from (an allowed origin: the live site, www, or a
       local preview while testing), so the order page there can confirm the payment. */
    const site = String(req.headers.origin || env.SITE_URL || "https://americanbms.com").replace(/\/$/, "");
    const s = SHIPPING[country];
    const automaticTax = String(env.STRIPE_AUTOMATIC_TAX).toLowerCase() === "true";
    const meta = { source: "americanbms.com", ship_country: country, request_id: requestId };
    const params = {
      mode: "payment",
      ...INTEGRATION_SHAPE,
      line_items: lineItems,
      success_url: site + "/order-success.html?session_id={CHECKOUT_SESSION_ID}",
      cancel_url: site + "/cart.html",
      adaptive_pricing: { enabled: true },
      billing_address_collection: "required",
      shipping_address_collection: { allowed_countries: [country] },
      shipping_options: [{
        shipping_rate_data: {
          type: "fixed_amount",
          display_name: s.name,
          fixed_amount: { amount: s.amount, currency: "usd" },
          tax_behavior: "inclusive",                                   // prices include US sales tax (decision 14 Dec 2026)
          delivery_estimate: { minimum: { unit: "business_day", value: s.min }, maximum: { unit: "business_day", value: s.max } }
        }
      }],
      phone_number_collection: { enabled: true },
      name_collection: { business: { enabled: true, optional: true } },
      tax_id_collection: { enabled: true },
      allow_promotion_codes: true,
      customer_creation: "always",
      invoice_creation: { enabled: true, invoice_data: { metadata: meta } },
      client_reference_id: requestId,
      metadata: meta,
      payment_intent_data: { metadata: meta }
    };
    if (automaticTax) params.automatic_tax = { enabled: true };

    try {
      const session = await getStripe().checkout.sessions.create(params, { idempotencyKey: "checkout-" + requestId });
      return res.status(200).json({ url: session.url, id: session.id });
    } catch (e) {
      if (e && e.type === "StripeIdempotencyError") return res.status(409).json({ error: "Your cart changed. Please try again" });
      console.error("checkout stripe", e && e.type, e && e.message);
      return res.status(502).json({ error: "Payment service error" });
    }
  };
}

/* ---------- GET /api/order-status?session_id=cs_... ----------
   The Checkout Session ID is the unguessable token Stripe returns to the buyer's browser.
   It shows only that one order, and only what the confirmation page needs. */
function makeStatusHandler(getStripe, env) {
  return async function orderStatus(req, res) {
    cors(req, res, env, "GET, OPTIONS");
    if (req.method === "OPTIONS") return res.status(204).end();
    if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
    const id = String((req.query && req.query.session_id) || "");
    if (!SESSION_ID.test(id)) return res.status(400).json({ error: "Unknown order" });
    try {
      const s = await getStripe().checkout.sessions.retrieve(id);
      return res.status(200).json({
        status: s.status,                 // open, complete or expired
        payment_status: s.payment_status, // paid, unpaid or no_payment_required
        amount_total: s.amount_total,
        currency: s.currency,
        reference: s.id.slice(-12).toUpperCase()
      });
    } catch (e) {
      if (e && e.statusCode === 404) return res.status(404).json({ error: "Unknown order" });
      console.error("status", e && e.type, e && e.message);
      return res.status(502).json({ error: "Payment service error" });
    }
  };
}

/* ---------- POST /api/webhook ----------
   Verifies the Stripe signature on the raw body, then reads the current Checkout Session from Stripe
   (never the event payload) and moves the order's fulfillment_status forward on its PaymentIntent. */
const STATES = { awaiting_payment: 1, payment_failed: 2, to_ship: 3, shipped: 4 };
function canMove(from, to) {
  if (!from) return true;
  if (from === to) return false;
  if (from === "to_ship" || from === "shipped") return false;          // confirmed orders never move back
  if (from === "payment_failed") return to === "to_ship";             // a confirmed payment after a failure wins
  return STATES[to] > STATES[from];
}
function stateFromSession(session) {
  if (session.payment_status === "paid" || session.payment_status === "no_payment_required") return "to_ship";
  if (session.status !== "complete") return null;                    // open or expired: no order
  const pi = session.payment_intent && typeof session.payment_intent === "object" ? session.payment_intent : null;
  if (pi && (pi.status === "requires_payment_method" || pi.status === "canceled")) return "payment_failed";
  return "awaiting_payment";                                          // delayed methods such as bank debits
}

async function readRaw(req) {
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody;
  const chunks = [];
  for await (const c of req) chunks.push(typeof c === "string" ? Buffer.from(c) : c);
  return Buffer.concat(chunks);
}

function makeWebhookHandler(getStripe, env) {
  return async function webhook(req, res) {
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
    if (!env.STRIPE_WEBHOOK_SECRET) return res.status(503).json({ error: "Webhook is not configured" });
    let event;
    try {
      const raw = await readRaw(req);
      event = getStripe().webhooks.constructEvent(raw, req.headers["stripe-signature"], env.STRIPE_WEBHOOK_SECRET);
    } catch (e) {
      /* Log why, never the secret or the payload, so a wrong secret and a body problem can be told apart. */
      const sig = req.headers && req.headers["stripe-signature"];
      console.warn("webhook signature check failed:", e && e.message, "| body bytes:", req.rawBody ? req.rawBody.length : "streamed", "| signature header:", sig ? "present" : "missing");
      return res.status(400).json({ error: "Invalid signature" });
    }
    const types = ["checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.async_payment_failed"];
    if (!types.includes(event.type)) return res.status(200).json({ received: true, ignored: event.type });
    try {
      const stripe = getStripe();
      const sessionId = event.data && event.data.object && event.data.object.id;
      const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ["payment_intent"] });
      if (!session.metadata || session.metadata.source !== "americanbms.com") return res.status(200).json({ received: true, ignored: "not ours" });
      const next = stateFromSession(session);
      const pi = session.payment_intent && typeof session.payment_intent === "object" ? session.payment_intent : null;
      if (!next || !pi) return res.status(200).json({ received: true, state: next || "none" });
      const current = pi.metadata && pi.metadata.fulfillment_status;
      if (!canMove(current, next)) return res.status(200).json({ received: true, state: current, unchanged: true });
      await stripe.paymentIntents.update(pi.id, {
        metadata: { fulfillment_status: next, checkout_session: session.id, ship_country: session.metadata.ship_country || "" }
      }, { idempotencyKey: "fulfil-" + pi.id + "-" + next });
      console.log("order", session.id.slice(-12), next, session.amount_total, session.currency);
      return res.status(200).json({ received: true, state: next });
    } catch (e) {
      console.error("webhook", e && e.type, e && e.message);
      return res.status(500).json({ error: "Retry later" });                // Stripe retries the event
    }
  };
}

/* Web style entry for the webhook. Vercel hands the function a standard Request, and request.arrayBuffer()
   gives the exact bytes Stripe signed, with no body parsing in between. It reuses the handler above. */
function makeWebhookFetch(getStripe, env) {
  const handler = makeWebhookHandler(getStripe, env);
  return async function fetchHandler(request) {
    const out = { code: 200, body: {} };
    const res = { status(c) { out.code = c; return res; }, json(b) { out.body = b; return res; }, setHeader() {}, end() { return res; } };
    const headers = {};
    request.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
    const rawBody = request.method === "POST" ? Buffer.from(await request.arrayBuffer()) : Buffer.alloc(0);
    await handler({ method: request.method, headers, rawBody }, res);
    return new Response(JSON.stringify(out.body), { status: out.code, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  };
}

module.exports = { makeCheckoutHandler, makeStatusHandler, makeWebhookHandler, makeWebhookFetch, canMove, stateFromSession };
