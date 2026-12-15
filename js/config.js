/* American BMS site settings. Edit this file, not the page code.
   Prices are in US dollars. Every price change here must also be made in
   checkout-api/lib/catalog.js and in the Stripe catalog, because the checkout server charges the Stripe price. */
window.ABMS = window.ABMS || {};
window.ABMS.config = {
  currency: "USD",

  /* false: the live site shows "Price on request" and quote buttons.
     true:  the live site shows prices and online checkout. The local preview always shows prices. */
  pricingApproved: true,

  products: {
    "BMS16S200-RC1": {
      name: "American BMS 200A",
      subtitle: "48 V class BMS for LFP, BMLMP and sodium ion, 200 A",
      url: "bms-200a.html",
      image: "assets/img/board-hero-600.webp",
      maxOnline: 49,
      tiers: [
        { min: 1,  max: 9,  price: 749 },
        { min: 10, max: 49, price: 679 }
      ]
    }
  },

  /* Countries with online checkout. Every other country gets a quote. */
  shipping: {
    US: { name: "United States", rate: 25, note: "Ground, 2 to 5 business days after dispatch" },
    CA: { name: "Canada", rate: 45, note: "Ground, 4 to 8 business days after dispatch, duties included" }
  },

  checkout: {
    /* Stripe Checkout endpoint from checkout-api (for example https://american-bms-checkout.vercel.app/api/checkout).
       Leave empty until the endpoint is live. */
    apiUrl: "https://americanbms-checkout-api.vercel.app/api/checkout",
    /* Optional fallback: a Stripe Payment Link for one unit with adjustable quantity. */
    paymentLink: ""
  },

  /* Live data source for live.html. "demo" streams modeled telemetry.
     "json" polls a URL that returns the fields shown on the live page. */
  live: { source: "demo", url: "", intervalMs: 1000 }
};
