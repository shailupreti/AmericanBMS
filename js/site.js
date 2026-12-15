/* American BMS: shared page behavior */
(function () {
  "use strict";
  var A = window.ABMS = window.ABMS || {};
  var host = location.hostname;
  A.isPreview = location.protocol === "file:" || host === "localhost" || host === "127.0.0.1" || host === "" || /\.local$/.test(host);
  (function () {
    var c = (A.config && A.config.checkout) || {};
    A.storeOn = A.isPreview || !!(A.config && A.config.pricingApproved && (c.apiUrl || c.paymentLink));
  })();

  /* storage that never throws */
  A.store = (function () {
    var mem = {};
    function ok() { try { var k = "__abms"; localStorage.setItem(k, "1"); localStorage.removeItem(k); return true; } catch (e) { return false; } }
    var has = ok();
    return {
      get: function (k) { try { if (has) return JSON.parse(localStorage.getItem(k)); } catch (e) {} return mem[k] || null; },
      set: function (k, v) { mem[k] = v; try { if (has) localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
    };
  })();

  A.money = function (n) {
    try { return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n % 1 ? 2 : 0 }).format(n); }
    catch (e) { return "$" + Math.round(n).toLocaleString(); }
  };

  A.cartCount = function () {
    var c = A.store.get("abms_cart_v1"); var n = 0, P = (A.config && A.config.products) || {};
    if (c && Array.isArray(c.items)) c.items.forEach(function (i) { var q = parseInt(i && i.qty, 10); if (i && P[i.sku] && !isNaN(q) && q > 0) n += q; });
    return n;
  };
  A.renderCount = function () {
    var n = A.cartCount();
    document.querySelectorAll("[data-cart-count]").forEach(function (el) { el.textContent = n; el.hidden = n === 0; });
  };

  function ready(fn) { if (document.readyState !== "loading") fn(); else document.addEventListener("DOMContentLoaded", fn); }

  ready(function () {
    /* copy that depends on whether online checkout is live */
    document.querySelectorAll("[data-store]").forEach(function (el) { el.hidden = (el.getAttribute("data-store") === "on") !== A.storeOn; });
    A.renderCount();
    document.querySelectorAll("[data-year]").forEach(function (el) { el.textContent = new Date().getFullYear(); });

    /* preview banner, local only */
    if (A.isPreview && !/kiosk=1/.test(location.search)) {
      var cfg = A.config || {};
      var bar = document.createElement("div");
      bar.className = "preview-bar";
      bar.setAttribute("role", "region"); bar.setAttribute("aria-label", "Preview notice");
      var live = cfg.pricingApproved && cfg.checkout && cfg.checkout.apiUrl;
      bar.innerHTML = "<strong>Local preview.</strong> " +
        (live ? "Online checkout takes real payments and runs only on americanbms.com." :
          "Prices shown are a proposal awaiting approval" + (cfg.checkout && cfg.checkout.apiUrl ? "." : ", and checkout runs in preview mode until Stripe is connected.")) +
        " Contact form messages from this preview reach admin@c4v.us.";
      document.body.insertBefore(bar, document.body.firstChild);
    }

    /* header shadow */
    var header = document.querySelector(".site-header");
    var onScroll = function () { if (header) header.classList.toggle("scrolled", window.scrollY > 8); };
    window.addEventListener("scroll", onScroll, { passive: true }); onScroll();

    /* mobile menu */
    var btn = document.querySelector(".menu-btn"), nav = document.getElementById("site-nav");
    if (btn && nav) {
      var setTop = function () { var r = header.getBoundingClientRect(); nav.style.setProperty("--nav-top", Math.max(0, r.bottom) + "px"); };
      var close = function () { nav.classList.remove("open"); btn.setAttribute("aria-expanded", "false"); btn.setAttribute("aria-label", "Open menu"); document.body.classList.remove("menu-open"); };
      btn.addEventListener("click", function () {
        var open = !nav.classList.contains("open");
        if (open) { setTop(); nav.classList.add("open"); btn.setAttribute("aria-expanded", "true"); btn.setAttribute("aria-label", "Close menu"); document.body.classList.add("menu-open"); var f = nav.querySelector("a"); if (f) f.focus(); }
        else close();
      });
      document.addEventListener("keydown", function (e) {
        if (!nav.classList.contains("open")) return;
        if (e.key === "Escape") { close(); btn.focus(); return; }
        if (e.key === "Tab") {
          var items = [].slice.call(nav.querySelectorAll("a")).concat([btn]), first = items[0], last = items[items.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
          else if (items.indexOf(document.activeElement) === -1) { e.preventDefault(); first.focus(); }
        }
      });
      nav.addEventListener("click", function (e) { if (e.target.tagName === "A") close(); });
      window.addEventListener("resize", function () { if (window.innerWidth > 1060) close(); });
    }

    /* make horizontally scrolling tables reachable by keyboard */
    document.querySelectorAll(".table-wrap").forEach(function (t) {
      if (t.scrollWidth > t.clientWidth + 2) { t.tabIndex = 0; t.setAttribute("role", "region"); var cap = t.querySelector("caption"); t.setAttribute("aria-label", cap ? cap.textContent : "Table"); }
    });

    /* reveal on scroll */
    var rev = document.querySelectorAll(".reveal");
    if ("IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }); }, { rootMargin: "0px 0px -8% 0px" });
      rev.forEach(function (el) { io.observe(el); });
    } else rev.forEach(function (el) { el.classList.add("in"); });

    /* background videos: respect reduced motion, pause control */
    document.querySelectorAll("video[data-bg]").forEach(function (v) {
      var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      var ctrl = v.parentNode.querySelector(".hero-ctrl");
      var setIcon = function () {
        if (!ctrl) return;
        ctrl.innerHTML = v.paused ? '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>' : '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>';
        ctrl.setAttribute("aria-label", v.paused ? "Play background video" : "Pause background video");
      };
      if (reduce) { v.removeAttribute("autoplay"); v.pause(); }
      else { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
      if (ctrl) ctrl.addEventListener("click", function () { if (v.paused) v.play(); else v.pause(); setIcon(); });
      v.addEventListener("play", setIcon); v.addEventListener("pause", setIcon); setIcon();
    });

    /* contact form: same FormSubmit endpoint and fields as the previous site */
    var form = document.getElementById("contactForm");
    if (form) {
      var params = new URLSearchParams(location.search);
      var topic = params.get("topic"), sel = form.querySelector("#interest"), msg = form.querySelector("#message");
      var map = { volume: "bms200a", order: "bms200a", quote: "bms200a", international: "international", oem: "oem", program: "oem", ci: "commercial", utility: "utility", chemistry: "oem", residential: "residential", inverters: "bms200a", compliance: "bms200a", documents: "bms200a" };
      if (topic && map[topic] && sel) sel.value = map[topic];
      if (msg && !msg.value) {
        var q = params.get("qty"), c = params.get("country");
        if (topic === "international") msg.value = "I would like a quote for " + (q || "[quantity]") + " x American BMS 200A (BMS16S200-RC1), delivered to " + (c || "[country]") + ".";
        else if (topic === "volume") msg.value = "I would like volume pricing for " + (q || "50 or more") + " x American BMS 200A (BMS16S200-RC1). Expected annual volume: ";
        else if (topic === "order") msg.value = "I would like to order " + (q || "[quantity]") + " x American BMS 200A (BMS16S200-RC1). Ship to: " + (c || "[country]") + ".";
        else if (topic === "documents") msg.value = "Please send the American BMS 200A technical specification and register map. Our application: ";
        else if (topic === "inverters") msg.value = "Please send the current inverter profile list for the American BMS 200A. Our inverter make and model: ";
        else if (topic === "compliance") msg.value = "Please send the American BMS 200A compliance pack. Our pack and target standard: ";
        else if (topic === "ci") msg.value = "We would like a custom American BMS for a commercial and industrial system. Application, system voltage, energy and power, chemistry, number of racks, PCS or EMS, and timing: ";
        else if (topic === "utility") msg.value = "We would like a custom American BMS for a utility scale project. String voltage, bank size in MWh, chemistry, number of containers, PCS or EMS, and timing: ";
        else if (topic === "chemistry") msg.value = "We would like to talk about a chemistry profile for our cell. Cell maker, chemistry and format: ";
        else if (topic === "program") msg.value = "We would like to talk about the American BMS platform. Our application, system size and timing: ";
      }
      var status = form.querySelector(".form-status");
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        if (form._honey && form._honey.value) return;
        if (!form.checkValidity()) { form.reportValidity(); return; }
        var btn = form.querySelector('button[type="submit"]'); var label = btn.textContent;
        btn.textContent = "Sending..."; btn.disabled = true;
        if (status) { status.className = "form-status"; status.textContent = ""; }
        var data = {}; new FormData(form).forEach(function (v, k) { data[k] = v; });
        fetch("https://formsubmit.co/ajax/admin@c4v.us", {
          method: "POST", headers: { "Content-Type": "application/json", "Accept": "application/json" }, body: JSON.stringify(data)
        }).then(function (r) { return r.json(); }).then(function (d) {
          if (d && (d.success === true || d.success === "true")) {
            form.reset(); btn.textContent = "Message sent";
            if (status) { status.className = "form-status ok"; status.textContent = "Thank you. We reply within one business day."; }
          } else throw new Error("fail");
        }).catch(function () {
          btn.textContent = label;
          if (status) { status.className = "form-status error"; status.innerHTML = "Sorry, the message did not go through. Please try again, or call +1 (607) 444 2443."; }
        }).finally(function () { setTimeout(function () { btn.textContent = label; btn.disabled = false; }, 2500); });
      });
    }
  });
})();
