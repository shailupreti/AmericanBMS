/* American BMS: cart and checkout */
(function () {
  "use strict";
  var A = window.ABMS = window.ABMS || {};
  var cfg = A.config, KEY = "abms_cart_v1";
  var SKU = "BMS16S200-RC1";
  var COUNTRIES = [["US","United States"],["CA","Canada"],["AU","Australia"],["BH","Bahrain"],["BR","Brazil"],["BG","Bulgaria"],["CL","Chile"],["FR","France"],["DE","Germany"],["IN","India"],["ID","Indonesia"],["IE","Ireland"],["IL","Israel"],["IT","Italy"],["JP","Japan"],["KE","Kenya"],["MX","Mexico"],["NL","Netherlands"],["NZ","New Zealand"],["NG","Nigeria"],["PH","Philippines"],["PL","Poland"],["SA","Saudi Arabia"],["SG","Singapore"],["ZA","South Africa"],["KR","South Korea"],["ES","Spain"],["SE","Sweden"],["CH","Switzerland"],["TR","Turkey"],["AE","United Arab Emirates"],["GB","United Kingdom"],["VN","Vietnam"],["ZZ","Other country"]];

  function showPrices() { return A.isPreview || cfg.pricingApproved; }
  function product(sku) { return cfg.products[sku]; }
  function unitPrice(sku, qty) {
    var t = product(sku).tiers;
    for (var i = 0; i < t.length; i++) if (qty >= t[i].min && qty <= t[i].max) return t[i].price;
    return t[t.length - 1].price;
  }
  function online(country) { return !!cfg.shipping[country]; }
  function countryName(code) { for (var i = 0; i < COUNTRIES.length; i++) if (COUNTRIES[i][0] === code) return COUNTRIES[i][1]; return code; }
  function load() {
    var c = A.store.get(KEY);
    if (!c || !Array.isArray(c.items)) c = { items: [], country: "US" };
    c.items = c.items.filter(function (i) { return i && cfg.products[i.sku]; }).map(function (i) {
      var q = parseInt(i.qty, 10); return { sku: i.sku, qty: isNaN(q) ? 1 : Math.max(1, Math.min(q, cfg.products[i.sku].maxOnline)) };
    });
    if (typeof c.country !== "string") c.country = "US";
    return c;
  }
  function save(c) { A.store.set(KEY, c); A.renderCount(); }
  function clamp(n, lo, hi) { n = parseInt(n, 10); if (isNaN(n)) n = lo; return Math.max(lo, Math.min(hi, n)); }
  function fillCountries(sel, value) {
    if (!sel) return;
    sel.innerHTML = COUNTRIES.map(function (c) { return '<option value="' + c[0] + '">' + c[1] + '</option>'; }).join("");
    sel.value = value || "US";
  }
  function mode() {
    if (cfg.checkout.apiUrl) return "api";
    if (cfg.checkout.paymentLink) return "link";
    if (A.isPreview) return "preview";
    return "request";
  }
  A.cart = { load: load, save: save, unitPrice: unitPrice };

  function add(sku, qty, country) {
    var c = load(), found = false, max = product(sku).maxOnline, capped = false, total = qty;
    c.items.forEach(function (i) { if (i.sku === sku) { total = i.qty + qty; i.qty = clamp(total, 1, max); found = true; } });
    if (!found) c.items.push({ sku: sku, qty: clamp(qty, 1, max) });
    capped = total > max;
    if (country) c.country = country;
    save(c);
    return { capped: capped, max: max };
  }

  /* ---------- product page ---------- */
  function initProduct() {
    var box = document.getElementById("buy");
    if (!box) return;
    var qtyIn = box.querySelector("#qty"), country = box.querySelector("#ship-to");
    var priceEl = box.querySelector("[data-price]"), noteEl = box.querySelector("[data-price-note]");
    var addBtn = box.querySelector("[data-add]"), buyBtn = box.querySelector("[data-buy]"), status = box.querySelector(".status");
    var shipLine = box.querySelector("[data-ship-line]"), tiersEl = box.querySelector("[data-tiers]");
    var mobile = document.querySelector(".mobile-buy"), mobilePrice = mobile && mobile.querySelector("[data-mobile-price]"), mobileBtn = mobile && mobile.querySelector(".btn");
    var p = product(SKU);
    fillCountries(country, load().country);

    if (tiersEl) {
      tiersEl.innerHTML = p.tiers.map(function (t, i) {
        return '<div class="tier" data-tier="' + i + '"><b>' + (showPrices() ? A.money(t.price) : "Quote") + '</b>' + t.min + " to " + t.max + " units</div>";
      }).join("") + '<div class="tier" data-tier="q"><b>Quote</b>' + (p.maxOnline + 1) + " units and up</div>";
    }

    function update() {
      var q = clamp(qtyIn.value, 1, 999); qtyIn.value = q;
      var c = country.value, isOnline = online(c) && q <= p.maxOnline && showPrices();
      var unit = unitPrice(SKU, Math.min(q, p.maxOnline));
      if (showPrices() && q > p.maxOnline) {
        priceEl.textContent = "Volume quote"; noteEl.textContent = "Orders of " + (p.maxOnline + 1) + " units and up are priced with OEM terms.";
      } else if (showPrices()) {
        priceEl.innerHTML = A.money(unit) + (A.isPreview && !cfg.pricingApproved ? ' <span class="preview-tag">Proposed</span>' : "");
        if (!online(c)) noteEl.textContent = "per unit before freight and duties, which we include in your delivered quote";
        else noteEl.textContent = q > 1 ? "per unit, " + A.money(unit * q) + " for " + q + " units, plus shipping and any sales tax" : "per unit, plus shipping and any sales tax";
      } else {
        priceEl.textContent = "Price on request"; noteEl.textContent = "We reply with pricing and lead time within one business day.";
      }
      if (tiersEl) tiersEl.querySelectorAll(".tier").forEach(function (el) {
        var t = el.getAttribute("data-tier"), on = t === "q" ? q > p.maxOnline : (q >= p.tiers[t].min && q <= p.tiers[t].max);
        el.classList.toggle("active", on);
      });
      if (q > p.maxOnline) {
        addBtn.hidden = true; buyBtn.textContent = "Request volume pricing";
        shipLine.textContent = "Orders above " + p.maxOnline + " units are quoted, with OEM terms and scheduled deliveries.";
      } else if (!online(c)) {
        addBtn.hidden = true; buyBtn.textContent = "Request a delivered quote";
        shipLine.textContent = "Online checkout covers the US and Canada. For " + countryName(c) + " we send a delivered quote with freight and duties.";
      } else if (!showPrices()) {
        addBtn.hidden = true; buyBtn.textContent = "Request a quote";
        shipLine.textContent = "Ships to " + cfg.shipping[c].name + ". " + cfg.shipping[c].note + ".";
      } else {
        addBtn.hidden = false; buyBtn.textContent = "Buy now";
        shipLine.textContent = "Shipping to " + cfg.shipping[c].name + ": " + A.money(cfg.shipping[c].rate) + ". " + cfg.shipping[c].note + ".";
      }
      if (mobilePrice) mobilePrice.innerHTML = showPrices() ? A.money(unit) + "<small>per unit</small>" : "Price on request<small>Quote in one business day</small>";
      if (mobileBtn) mobileBtn.textContent = (showPrices() && online(c) && q <= p.maxOnline) ? "Buy now" : "Request a quote";
      return { q: q, c: c, isOnline: isOnline };
    }
    box.querySelectorAll("[data-step]").forEach(function (b) {
      b.addEventListener("click", function () { qtyIn.value = clamp(qtyIn.value, 1, 999) + parseInt(b.getAttribute("data-step"), 10); update(); });
    });
    qtyIn.addEventListener("input", function () { if (qtyIn.value !== "") update(); });
    qtyIn.addEventListener("change", update);
    country.addEventListener("change", function () { var c = load(); c.country = country.value; save(c); update(); });
    addBtn.addEventListener("click", function () {
      var s = update(); var r = add(SKU, s.q, s.c);
      status.className = "status";
      status.innerHTML = r.capped ? "Your cart now holds the online maximum of " + r.max + " units. For more, <a href=\"contact.html?topic=volume\">request volume pricing</a>. <a href=\"cart.html\">View cart</a>"
        : "Added to your cart. <a href=\"cart.html\">View cart</a>";
    });
    buyBtn.addEventListener("click", function () {
      var s = update();
      if (s.q > p.maxOnline) { location.href = "contact.html?topic=volume&qty=" + s.q; return; }
      if (!online(s.c)) { location.href = "contact.html?topic=international&qty=" + s.q + "&country=" + encodeURIComponent(countryName(s.c)); return; }
      if (!showPrices()) { location.href = "contact.html?topic=order&qty=" + s.q + "&country=" + encodeURIComponent(countryName(s.c)); return; }
      add(SKU, s.q, s.c);
      location.href = "cart.html";
    });
    update();

    if (mobile && "IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (es) { es.forEach(function (e) { mobile.classList.toggle("show", !e.isIntersecting && e.boundingClientRect.top < 0); }); });
      io.observe(box.querySelector(".buy-actions"));
    }

    /* gallery: photos and the 3D view */
    var stage = document.querySelector(".gallery-main"), thumbs = document.querySelectorAll(".thumb");
    thumbs.forEach(function (t) {
      t.addEventListener("click", function () {
        thumbs.forEach(function (x) { x.setAttribute("aria-current", "false"); });
        t.setAttribute("aria-current", "true");
        var img = t.querySelector("img"), old = stage.querySelector("img,video");
        var el;
        if (t.getAttribute("data-video")) {
          el = document.createElement("video");
          el.src = t.getAttribute("data-video"); el.poster = t.getAttribute("data-poster") || "";
          el.muted = true; el.loop = true; el.playsInline = true; el.setAttribute("playsinline", ""); el.controls = true;
          el.setAttribute("aria-label", img.alt);
          if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) el.autoplay = true;
        } else {
          el = document.createElement("img");
          el.src = t.getAttribute("data-full"); if (t.getAttribute("data-srcset")) el.srcset = t.getAttribute("data-srcset");
          el.sizes = "(max-width: 980px) 100vw, 680px"; el.alt = img.alt;
          if (!t.classList.contains("contain")) el.className = "cover";
        }
        stage.replaceChild(el, old);
        if (el.play && el.autoplay) { var pr = el.play(); if (pr && pr.catch) pr.catch(function () {}); }
      });
    });

    /* in-page nav highlight */
    var links = document.querySelectorAll(".subnav a");
    if (links.length && "IntersectionObserver" in window) {
      var obs = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) links.forEach(function (l) { l.classList.toggle("active", l.getAttribute("href") === "#" + e.target.id); }); });
      }, { rootMargin: "-45% 0px -50% 0px" });
      links.forEach(function (l) { var s = document.querySelector(l.getAttribute("href")); if (s) obs.observe(s); });
    }
  }

  /* ---------- cart page ---------- */
  function totals(c) {
    var sub = 0, units = 0;
    c.items.forEach(function (i) { sub += unitPrice(i.sku, i.qty) * i.qty; units += i.qty; });
    var ship = online(c.country) && units ? cfg.shipping[c.country].rate : 0;
    return { sub: sub, ship: ship, total: sub + ship, units: units };
  }
  function initCart() {
    var root = document.getElementById("cart");
    if (!root) return;
    var list = root.querySelector("[data-lines]"), sumEl = root.querySelector("[data-summary]");
    var country = root.querySelector("#cart-country"), go = root.querySelector("[data-checkout]"), status = root.querySelector(".status");
    var c = load(); fillCountries(country, c.country);
    function render() {
      c = load();
      if (!c.items.length) {
        root.innerHTML = '<div class="empty"><h2>Your cart is empty</h2><p class="muted">The American BMS 200A ships to the US and Canada from our online store.</p><p><a class="btn btn-primary" href="bms-200a.html">Shop the 200A</a></p></div>';
        return;
      }
      list.innerHTML = c.items.map(function (i, idx) {
        var p = product(i.sku), u = unitPrice(i.sku, i.qty);
        return '<div class="cart-line"><img src="' + p.image + '" alt="" width="120" height="90">' +
          '<div><h2><a href="' + p.url + '" style="color:inherit;text-decoration:none">' + p.name + '</a></h2><div class="meta">' + p.subtitle + '<br>Model ' + i.sku + (showPrices() ? ' &middot; ' + A.money(u) + ' each' : '') + '</div>' +
          '<div class="qty" style="margin-top:12px;height:42px"><button type="button" data-dec="' + idx + '" aria-label="Decrease quantity">&minus;</button><input type="number" inputmode="numeric" min="1" max="' + p.maxOnline + '" value="' + i.qty + '" data-q="' + idx + '" aria-label="Quantity"><button type="button" data-inc="' + idx + '" aria-label="Increase quantity">+</button></div> ' +
          '<button class="remove" type="button" data-rm="' + idx + '">Remove</button></div>' +
          '<div class="line-total">' + (showPrices() ? A.money(u * i.qty) : "Quote") + '</div></div>';
      }).join("");
      var t = totals(c), isOn = online(c.country);
      var rows = [];
      if (showPrices()) {
        rows.push(['Subtotal (' + t.units + (t.units === 1 ? ' unit' : ' units') + ')', A.money(t.sub)]);
        rows.push(['Shipping to ' + countryName(c.country), isOn ? A.money(t.ship) : 'Quoted']);
        rows.push(['Sales tax or GST', isOn ? 'Calculated at checkout' : 'Quoted']);
        sumEl.innerHTML = rows.map(function (r) { return '<div class="sum-row"><span>' + r[0] + '</span><span class="v">' + r[1] + '</span></div>'; }).join("") +
          '<div class="sum-row total"><span>' + (isOn ? 'Estimated total' : 'Product subtotal') + '</span><span class="v">' + A.money(isOn ? t.total : t.sub) + '</span></div>';
      } else {
        sumEl.innerHTML = '<p class="muted">Online prices are being finalized. Send your cart as a quote request and we reply within one business day.</p>';
      }
      go.textContent = !isOn ? "Request a delivered quote" : !showPrices() ? "Send quote request" : (mode() === "request" ? "Send order request" : "Checkout securely");
      root.querySelector("[data-ship-note]").textContent = isOn ? cfg.shipping[c.country].note + "." : "Online checkout covers the US and Canada. We quote freight, duties and lead time for " + countryName(c.country) + ".";
    }
    list.addEventListener("click", function (e) {
      var t = e.target, i;
      if ((i = t.getAttribute("data-rm")) !== null) { c.items.splice(+i, 1); save(c); render(); }
      else if ((i = t.getAttribute("data-inc")) !== null) { c.items[+i].qty = clamp(c.items[+i].qty + 1, 1, product(c.items[+i].sku).maxOnline); save(c); render(); }
      else if ((i = t.getAttribute("data-dec")) !== null) { c.items[+i].qty = clamp(c.items[+i].qty - 1, 1, 999); save(c); render(); }
    });
    list.addEventListener("change", function (e) {
      var i = e.target.getAttribute("data-q");
      if (i !== null) {
        var max = product(c.items[+i].sku).maxOnline, want = parseInt(e.target.value, 10);
        c.items[+i].qty = clamp(want, 1, max); save(c); render();
        if (want > max) { status.className = "status"; status.innerHTML = "Online orders are limited to " + max + " units. For more, <a href=\"contact.html?topic=volume&qty=" + want + "\">request volume pricing</a>."; }
      }
    });
    country.addEventListener("change", function () { c.country = country.value; save(c); render(); });
    go.addEventListener("click", function () {
      c = load(); var t = totals(c);
      var q = t.units, name = encodeURIComponent(countryName(c.country));
      if (!online(c.country) || !showPrices()) { location.href = "contact.html?topic=" + (online(c.country) ? "order" : "international") + "&qty=" + q + "&country=" + name; return; }
      var m = mode();
      if (m === "preview") { location.href = "checkout-preview.html"; return; }
      if (m === "request") { location.href = "contact.html?topic=order&qty=" + q + "&country=" + name; return; }
      if (m === "link") { location.href = cfg.checkout.paymentLink + (cfg.checkout.paymentLink.indexOf("?") > -1 ? "&" : "?") + "client_reference_id=web-" + Date.now(); return; }
      go.disabled = true; go.textContent = "Opening secure checkout...";
      status.className = "status"; status.textContent = "";
      /* one ID per checkout click: if the request is retried, Stripe returns the same session */
      var rid = (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID() : "r" + Date.now() + Math.random().toString(36).slice(2, 12);
      fetch(cfg.checkout.apiUrl, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: c.items, country: c.country, request_id: rid }) })
        .then(function (r) { return r.json().then(function (d) { if (!r.ok || !d.url) throw new Error(d.error || "Checkout is not available"); return d; }); })
        .then(function (d) { location.href = d.url; })
        .catch(function (err) {
          go.disabled = false; render();
          status.className = "status error";
          status.innerHTML = "Checkout could not open (" + String(err.message).replace(/[<>]/g, "") + "). Please try again, or <a href=\"contact.html?topic=order&qty=" + q + "&country=" + name + "\">send your order as a request</a>.";
        });
    });
    render();
  }

  /* ---------- checkout preview (local only) ---------- */
  function initPreview() {
    var el = document.getElementById("checkout-preview");
    if (!el) return;
    if (!A.isPreview) { location.replace("cart.html"); return; }
    var c = load(), t = totals(c);
    if (!c.items.length) { el.querySelector("[data-preview-summary]").innerHTML = '<p>Your cart is empty. <a href="bms-200a.html">Add the 200A</a> to try the flow.</p>'; return; }
    el.querySelector("[data-preview-summary]").innerHTML = c.items.map(function (i) {
      return '<div class="sum-row"><span>' + i.qty + ' x ' + product(i.sku).name + '</span><span class="v">' + A.money(unitPrice(i.sku, i.qty) * i.qty) + '</span></div>';
    }).join("") + '<div class="sum-row"><span>Shipping to ' + countryName(c.country) + '</span><span class="v">' + A.money(t.ship) + '</span></div>' +
      '<div class="sum-row"><span>Sales tax</span><span class="v">Set by Stripe Tax</span></div>' +
      '<div class="sum-row total"><span>Total before tax</span><span class="v">' + A.money(t.total) + '</span></div>';
  }

  /* ---------- order success: show what Stripe reports, never assume ---------- */
  function initSuccess() {
    var el = document.getElementById("order-success");
    if (!el) return;
    var id = new URLSearchParams(location.search).get("session_id");
    var title = el.querySelector("[data-title]"), lead = el.querySelector("[data-lead]"), ref = el.querySelector("[data-ref]");
    var steps = el.querySelector("[data-steps]"), icon = el.querySelector("[data-icon]"), actions = el.querySelector("[data-actions]");
    var TEXT = {
      paid: ["Thank you for your order", "Your payment is confirmed and Stripe has emailed your receipt. Within one business day we confirm the dispatch date, and we send tracking when your boards ship."],
      processing: ["Your payment is processing", "Stripe is still confirming your payment, which can take a few business days for bank payments. We confirm the dispatch date as soon as it clears."],
      open: ["Your payment was not completed", "No payment was taken. Your cart is saved, so you can go back and try again."],
      unknown: ["We are confirming your payment", "We could not reach Stripe just now. Check your email for the Stripe receipt, or contact us with the reference below and we will confirm your order."],
      preview: ["Thank you for your order", "Preview order. No payment was taken."]
    };
    function show(state, reference) {
      var t = TEXT[state];
      title.textContent = t[0]; lead.textContent = t[1];
      var ok = state === "paid" || state === "processing" || state === "preview";
      if (steps) steps.hidden = !(state === "paid" || state === "preview");
      if (icon) icon.hidden = !ok;
      if (ok) { var c = load(); c.items = []; save(c); }
      if (state === "open" && actions) actions.innerHTML = '<a class="btn btn-primary btn-lg" href="cart.html">Back to your cart</a><a class="btn btn-outline btn-lg" href="contact.html?topic=order">Order by quote instead</a>';
      if (ref) ref.textContent = reference ? "Stripe reference: " + reference : "";
    }
    if (!id) { show(A.isPreview ? "preview" : "open", ""); return; }
    var api = cfg.checkout && cfg.checkout.apiUrl;
    if (!api) { show(A.isPreview ? "preview" : "unknown", id.slice(-12).toUpperCase()); return; }
    var url = api.replace(/\/api\/checkout\/?$/, "/api/order-status") + "?session_id=" + encodeURIComponent(id);
    fetch(url).then(function (r) { if (!r.ok) throw new Error("status " + r.status); return r.json(); })
      .then(function (d) {
        var state = (d.payment_status === "paid" || d.payment_status === "no_payment_required") ? "paid" : d.status === "complete" ? "processing" : (d.status === "open" || d.status === "expired") ? "open" : "unknown";
        show(state, d.reference || id.slice(-12).toUpperCase());
      })
      .catch(function () { show("unknown", id.slice(-12).toUpperCase()); });
  }

  function ready(fn) { if (document.readyState !== "loading") fn(); else document.addEventListener("DOMContentLoaded", fn); }
  ready(function () { initProduct(); initCart(); initPreview(); initSuccess(); });
})();
