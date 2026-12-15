"use strict";
/* Tests for the checkout service with Stripe mocked (node --test). */
const test = require("node:test");
const assert = require("node:assert");
const Stripe = require("stripe");
const { makeCheckoutHandler, makeStatusHandler, makeWebhookHandler, makeWebhookFetch, canMove } = require("../lib/handlers");

const realStripe = new Stripe("sk_test_dummy");
const WHSEC = "whsec_test_secret";
const ENV = { SITE_URL: "https://americanbms.com", ALLOWED_ORIGINS: "https://americanbms.com,http://localhost:8642", STRIPE_WEBHOOK_SECRET: WHSEC };

function mockStripe(opts = {}) {
  const prices = { abms_200a_unit_1_9: { id: "price_a", unit_amount: 74900 }, abms_200a_unit_10_49: { id: "price_b", unit_amount: 67900 }, ...(opts.prices || {}) };
  const sessionsByKey = new Map(), sessions = new Map(), pis = new Map(), calls = { create: [], update: [], list: 0 };
  return {
    calls, sessions, pis,
    prices: { list: async ({ lookup_keys }) => { calls.list++; const p = prices[lookup_keys[0]]; return { data: p ? [{ ...p, currency: "usd", type: "one_time" }] : [] }; } },
    checkout: { sessions: {
      create: async (params, o) => {
        calls.create.push({ params, o });
        const prev = sessionsByKey.get(o.idempotencyKey);
        if (prev) {
          if (JSON.stringify(prev.params) !== JSON.stringify(params)) { const e = new Error("Keys for idempotent requests can only be used with the same parameters"); e.type = "StripeIdempotencyError"; throw e; }
          return prev.session;
        }
        const session = { id: "cs_test_" + "a".repeat(20) + sessionsByKey.size, url: "https://checkout.stripe.com/c/pay/x" + sessionsByKey.size };
        sessionsByKey.set(o.idempotencyKey, { params, session });
        return session;
      },
      retrieve: async (id) => { const s = sessions.get(id); if (!s) { const e = new Error("No such session"); e.statusCode = 404; throw e; } return JSON.parse(JSON.stringify(s)); }
    } },
    paymentIntents: { update: async (id, p, o) => { calls.update.push({ id, p, o }); const pi = pis.get(id); pi.metadata = { ...pi.metadata, ...p.metadata }; return pi; } },
    webhooks: realStripe.webhooks
  };
}
function res() {
  const r = { code: 0, body: null, headers: {} };
  r.status = c => { r.code = c; return r; };
  r.json = b => { r.body = b; return r; };
  r.end = () => r;
  r.setHeader = (k, v) => { r.headers[k] = v; };
  return r;
}
const cart = (extra = {}) => ({ method: "POST", headers: { origin: "https://americanbms.com" }, body: { items: [{ sku: "BMS16S200-RC1", qty: 3 }], country: "US", request_id: "req-12345678", ...extra } });

test("creates a hosted Checkout Session with catalog prices and the planner's integration shape", async () => {
  const s = mockStripe(), r = res();
  await makeCheckoutHandler(() => s, ENV)(cart(), r);
  assert.equal(r.code, 200);
  assert.match(r.body.url, /^https:\/\/checkout\.stripe\.com/);
  const { params, o } = s.calls.create[0];
  assert.deepEqual(params.line_items, [{ price: "price_a", quantity: 3 }]);
  assert.equal(params.integration_identifier, "hosted_web_0001");
  assert.equal(params.origin_context, "web");
  assert.deepEqual(params.shipping_address_collection.allowed_countries, ["US"]);
  assert.equal(params.shipping_options[0].shipping_rate_data.fixed_amount.amount, 2500);
  assert.equal(params.adaptive_pricing.enabled, true);
  assert.equal(params.shipping_options[0].shipping_rate_data.tax_behavior, "inclusive");
  assert.equal(params.automatic_tax, undefined);
  assert.equal(o.idempotencyKey, "checkout-req-12345678");
  assert.equal(params.payment_intent_data.metadata.source, "americanbms.com");
});

test("10 to 49 units use the volume price, Canada uses Canadian shipping", async () => {
  const s = mockStripe(), r = res();
  await makeCheckoutHandler(() => s, ENV)(cart({ items: [{ sku: "BMS16S200-RC1", qty: 12 }], country: "CA" }), r);
  assert.equal(r.code, 200);
  assert.deepEqual(s.calls.create[0].params.line_items, [{ price: "price_b", quantity: 12 }]);
  assert.equal(s.calls.create[0].params.shipping_options[0].shipping_rate_data.fixed_amount.amount, 4500);
});

test("a retried request returns the same session; a changed cart with the same key is refused", async () => {
  const s = mockStripe(), h = makeCheckoutHandler(() => s, ENV);
  const r1 = res(), r2 = res(), r3 = res();
  await h(cart(), r1); await h(cart(), r2);
  assert.equal(r1.body.id, r2.body.id);
  await h(cart({ items: [{ sku: "BMS16S200-RC1", qty: 4 }] }), r3);
  assert.equal(r3.code, 409);
});

test("rejects other countries, 50 or more units, unknown models and other origins", async () => {
  const s = mockStripe(), h = makeCheckoutHandler(() => s, ENV);
  for (const [req, code] of [
    [cart({ country: "DE" }), 400],
    [cart({ items: [{ sku: "BMS16S200-RC1", qty: 50 }] }), 400],
    [cart({ items: [{ sku: "OTHER", qty: 1 }] }), 400],
    [{ ...cart(), headers: { origin: "https://evil.example" } }, 403]
  ]) { const r = res(); await h(req, r); assert.equal(r.code, code); }
  assert.equal(s.calls.create.length, 0);
});

test("a price that no longer matches the catalog stops checkout", async () => {
  const s = mockStripe({ prices: { abms_200a_unit_1_9: { id: "price_a", unit_amount: 100 } } }), r = res();
  await makeCheckoutHandler(() => s, ENV)(cart(), r);
  assert.equal(r.code, 500);
  assert.equal(s.calls.create.length, 0);
});

test("automatic tax is on only when configured", async () => {
  const s = mockStripe(), r = res();
  await makeCheckoutHandler(() => s, { ...ENV, STRIPE_AUTOMATIC_TAX: "true" })(cart(), r);
  assert.deepEqual(s.calls.create[0].params.automatic_tax, { enabled: true });
});

test("order status shows only that order and checks the token format", async () => {
  const s = mockStripe(), id = "cs_test_" + "b".repeat(24);
  s.sessions.set(id, { id, status: "complete", payment_status: "paid", amount_total: 227200, currency: "usd", customer_details: { email: "x@y.z" } });
  const h = makeStatusHandler(() => s, ENV);
  const r = res(); await h({ method: "GET", headers: {}, query: { session_id: id } }, r);
  assert.equal(r.code, 200);
  assert.equal(r.body.payment_status, "paid");
  assert.equal(r.body.customer_details, undefined);
  const bad = res(); await h({ method: "GET", headers: {}, query: { session_id: "pi_123" } }, bad);
  assert.equal(bad.code, 400);
});

function signed(event) {
  const payload = JSON.stringify(event);
  const header = realStripe.webhooks.generateTestHeaderString({ payload, secret: WHSEC });
  return { method: "POST", headers: { "stripe-signature": header }, rawBody: Buffer.from(payload) };
}
function seed(s, { paymentStatus = "paid", status = "complete", piStatus = "succeeded", meta = {} } = {}) {
  const id = "cs_test_" + "c".repeat(24);
  s.pis.set("pi_1", { id: "pi_1", status: piStatus, metadata: { ...meta } });
  s.sessions.set(id, { id, status, payment_status: paymentStatus, amount_total: 77400, currency: "usd", metadata: { source: "americanbms.com", ship_country: "US" }, get payment_intent() { return s.pis.get("pi_1"); } });
  return id;
}
// sessions.retrieve returns a JSON copy, so expand the PaymentIntent by hand through the getter above
test("webhook: rejects a bad signature", async () => {
  const s = mockStripe(), r = res();
  await makeWebhookHandler(() => s, ENV)({ method: "POST", headers: { "stripe-signature": "t=1,v1=bad" }, rawBody: Buffer.from("{}") }, r);
  assert.equal(r.code, 400);
});

test("webhook: a paid session marks the order to ship, once, even if the event repeats", async () => {
  const s = mockStripe(), id = seed(s), h = makeWebhookHandler(() => s, ENV);
  const ev = { id: "evt_1", type: "checkout.session.completed", data: { object: { id } } };
  const r1 = res(), r2 = res();
  await h(signed(ev), r1); await h(signed(ev), r2);
  assert.equal(r1.body.state, "to_ship");
  assert.equal(r2.body.unchanged, true);
  assert.equal(s.calls.update.length, 1);
  assert.equal(s.pis.get("pi_1").metadata.fulfillment_status, "to_ship");
});

test("webhook: an older failure event cannot undo a confirmed payment", async () => {
  const s = mockStripe(), id = seed(s, { meta: { fulfillment_status: "to_ship" } }), r = res();
  await makeWebhookHandler(() => s, ENV)(signed({ id: "evt_2", type: "checkout.session.async_payment_failed", data: { object: { id } } }), r);
  assert.equal(s.calls.update.length, 0);
  assert.equal(s.pis.get("pi_1").metadata.fulfillment_status, "to_ship");
});

test("webhook: a delayed payment waits, then a later success moves it to ship", async () => {
  const s = mockStripe(), id = seed(s, { paymentStatus: "unpaid", piStatus: "processing" }), h = makeWebhookHandler(() => s, ENV);
  const r1 = res(); await h(signed({ id: "evt_3", type: "checkout.session.completed", data: { object: { id } } }), r1);
  assert.equal(r1.body.state, "awaiting_payment");
  s.sessions.get(id).payment_status = "paid";
  const r2 = res(); await h(signed({ id: "evt_4", type: "checkout.session.async_payment_succeeded", data: { object: { id } } }), r2);
  assert.equal(r2.body.state, "to_ship");
});

test("webhook: a Stripe error returns 500 so Stripe retries", async () => {
  const s = mockStripe(), r = res();
  await makeWebhookHandler(() => s, ENV)(signed({ id: "evt_5", type: "checkout.session.completed", data: { object: { id: "cs_test_" + "z".repeat(24) } } }), r);
  assert.equal(r.code, 500);
});

test("state rules", () => {
  assert.equal(canMove(undefined, "to_ship"), true);
  assert.equal(canMove("shipped", "to_ship"), false);
  assert.equal(canMove("payment_failed", "to_ship"), true);
  assert.equal(canMove("to_ship", "payment_failed"), false);
});

test("returns the buyer to the allowed site the checkout started from", async () => {
  const s = mockStripe(), r = res();
  await makeCheckoutHandler(() => s, ENV)({ ...cart(), headers: { origin: "http://localhost:8642" } }, r);
  assert.equal(r.code, 200);
  const { params } = s.calls.create[0];
  assert.equal(params.success_url, "http://localhost:8642/order-success.html?session_id={CHECKOUT_SESSION_ID}");
  assert.equal(params.cancel_url, "http://localhost:8642/cart.html");
});

test("web style webhook entry verifies the exact signed bytes and marks the order to ship", async () => {
  const s = mockStripe();
  s.sessions.set("cs_test_web", { id: "cs_test_web", status: "complete", payment_status: "paid", amount_total: 77400, currency: "usd", metadata: { source: "americanbms.com", ship_country: "US" }, payment_intent: { id: "pi_web", metadata: {} } });
  s.pis.set("pi_web", { id: "pi_web", metadata: {} });
  const payload = JSON.stringify({ id: "evt_web", type: "checkout.session.completed", data: { object: { id: "cs_test_web" } } }, null, 2);
  const header = realStripe.webhooks.generateTestHeaderString({ payload, secret: WHSEC });
  const fetchHandler = makeWebhookFetch(() => s, ENV);
  const ok = await fetchHandler(new Request("https://x.test/api/webhook", { method: "POST", headers: { "Stripe-Signature": header, "Content-Type": "application/json" }, body: payload }));
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).state, "to_ship");
  assert.equal(s.calls.update[0].p.metadata.fulfillment_status, "to_ship");
  const bad = await fetchHandler(new Request("https://x.test/api/webhook", { method: "POST", headers: { "Stripe-Signature": header }, body: payload + " " }));
  assert.equal(bad.status, 400);
});
