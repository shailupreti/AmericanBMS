/* American BMS: live telemetry. Demo stream modeled on a 16 kWh, 16S 314 Ah LFP pack,
   or a JSON feed set in config.js (live.source = "json"). */
(function () {
  "use strict";
  var A = window.ABMS = window.ABMS || {};
  var LC = (A.config && A.config.live) || { source: "demo", intervalMs: 1000 };
  var N = 16, NT = 8, CAP_AH = 314, NOM_KWH = 16.08, HIST = 300;

  function rnd(seed) { return function () { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }; }
  var R = rnd(20261111);
  function gauss() { var u = R() || 1e-9, v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

  /* LFP open circuit voltage against state of charge (per cell, volts) */
  var OCV = [[0, 2.80], [3, 3.05], [8, 3.17], [15, 3.215], [25, 3.255], [35, 3.282], [50, 3.296], [65, 3.305], [75, 3.318], [85, 3.33], [92, 3.345], [97, 3.39], [99, 3.46], [100, 3.55]];
  function ocv(s) { s = clamp(s, 0, 100); for (var i = 1; i < OCV.length; i++) if (s <= OCV[i][0]) { var a = OCV[i - 1], b = OCV[i]; return a[1] + (b[1] - a[1]) * (s - a[0]) / (b[0] - a[0]); } return 3.55; }

  /* ---------- demo engine ---------- */
  var cells = [], temps = [], packs = [];
  for (var i = 0; i < N; i++) cells.push({ capF: 1 + gauss() * 0.006, socOff: gauss() * 0.35, r: 0.00021 + R() * 0.00005, off: gauss() * 0.0012, bal: false });
  for (var j = 0; j < NT; j++) temps.push({ off: gauss() * 0.35, t: 23.4 + gauss() * 0.3 });
  [64.0, 58.5, 71.2, 49.6].forEach(function (s, k) { packs.push({ soc: s, id: k + 1, i: 0 }); });

  var S = {
    t: 0, soc: 64.0, soh: 99.1, cycles: 214, current: 0, voltage: 52.8, power: 0, cellsV: [], tempsC: [], board: 27, postP: 24, postN: 24,
    ccl: 200, dcl: 200, spread: 0, vmin: 0, vmax: 0, tmin: 0, tmax: 0, mode: "Idle", heater: false, path: "Closed",
    inKwh: 0, outKwh: 0, hist: [], events: [], packs: packs, source: LC.source === "json" && LC.url ? "json" : "demo", updated: Date.now(), paused: false, speed: 1
  };
  var clockShift = 0;
  function log(msg, level) {
    S.events.unshift({ at: new Date(Date.now() + clockShift), msg: msg, level: level || "info" });
    if (S.events.length > 40) S.events.pop();
  }
  function profile(t) {
    var p = t % 300, noise = gauss();
    if (p < 90) { var cloud = (p > 40 && p < 52) ? -38 : 0; return 70 + 30 * Math.sin(p / 90 * Math.PI) + cloud + noise * 2.2; }
    if (p < 150) return -42 + Math.sin(p / 7) * 6 + noise * 2.5;
    if (p < 168) return 0.3 + noise * 0.2;
    var base = -88 + Math.sin(p / 11) * 14 + noise * 3;
    if (p >= 200 && p < 203) base -= 70;
    return base;
  }
  var lastMode = "", balAnnounced = false, cclAnnounced = false, lastPhase = -1;
  function stepDemo(dt) {
    S.t += dt;
    var I = profile(S.t);
    if (I > 0 && S.soc > 96) I = Math.min(I, S.ccl);
    S.current = I;
    var dAh = I * dt / 3600;
    S.soc = clamp(S.soc + dAh / CAP_AH * 100, 2, 100);
    var e = Math.abs(I) * S.voltage * dt / 3.6e6;
    if (I > 0) S.inKwh += e; else S.outKwh += e;
    S.cycles = 214 + Math.floor((S.outKwh) / NOM_KWH);
    /* cells */
    var sum = 0, vmin = 9, vmax = 0;
    S.cellsV = cells.map(function (c) {
      var s = clamp(S.soc + c.socOff + (S.soc - 50) * (c.capF - 1) * 0.5, 0, 100);
      var v = ocv(s) + c.off * 0.4 + I * c.r + gauss() * 0.0004;
      if (c.bal) v -= 0.0015;
      sum += v; vmin = Math.min(vmin, v); vmax = Math.max(vmax, v); return v;
    });
    S.voltage = sum; S.vmin = vmin; S.vmax = vmax; S.spread = (vmax - vmin) * 1000;
    /* passive balancing while charging above the knee */
    var balNow = I > 2 && vmax > 3.335 && S.spread > 6;
    cells.forEach(function (c, k) { c.bal = balNow && S.cellsV[k] > vmax - 0.002; });
    if (balNow && !balAnnounced) { var top = S.cellsV.indexOf(vmax) + 1; log("Passive balancing started on cell " + top + " (" + vmax.toFixed(3) + " V), 150 mA"); balAnnounced = true; }
    if (!balNow && balAnnounced) { log("Balancing complete, spread " + S.spread.toFixed(1) + " mV"); balAnnounced = false; }
    /* thermal */
    var heat = I * I * 0.00042;
    var amb = 23.4;
    var tmin = 99, tmax = -99;
    S.tempsC = temps.map(function (x) { x.t += ((amb + x.off + heat) - x.t) * dt / 240 + gauss() * 0.01; tmin = Math.min(tmin, x.t); tmax = Math.max(tmax, x.t); return x.t; });
    S.tmin = tmin; S.tmax = tmax;
    S.board += ((amb + 3.2 + I * I * 0.00095) - S.board) * dt / 120;
    S.postP += ((amb + 0.8 + I * I * 0.0004) - S.postP) * dt / 180;
    S.postN += ((amb + 0.7 + I * I * 0.00038) - S.postN) * dt / 180;
    /* limits published to the inverter */
    var ccl = 200; if (S.soc > 90) ccl = Math.max(20, 200 * (100 - S.soc) / 10); if (tmin < 5) ccl = Math.min(ccl, 40);
    var dcl = 200; if (S.soc < 10) dcl = Math.max(20, 200 * S.soc / 10);
    if (ccl < 200 && !cclAnnounced) { log("Charge limit published to inverter: " + Math.round(ccl) + " A (SOC " + S.soc.toFixed(1) + "%)"); cclAnnounced = true; }
    if (ccl >= 200) cclAnnounced = false;
    S.ccl = ccl; S.dcl = dcl;
    S.mode = I > 1 ? "Charging" : (I < -1 ? "Discharging" : "Idle");
    S.power = S.voltage * I / 1000;
    var phase = Math.floor((S.t % 300) / 30);
    if (S.mode !== lastMode) { log(S.mode === "Charging" ? "Charging from solar, " + I.toFixed(0) + " A" : S.mode === "Discharging" ? "Supplying home loads, " + Math.abs(I).toFixed(0) + " A" : "Idle, power path held closed"); lastMode = S.mode; }
    if (Math.floor(S.t) % 60 === 0 && phase !== lastPhase) { log("Health record written to Digital DNA (SOH " + S.soh.toFixed(1) + "%)"); }
    if (Math.floor(S.t % 300) === 200) log("Load step absorbed: " + Math.abs(I).toFixed(0) + " A for 3 s, within the continuous rating", "ev-note");
    lastPhase = phase;
    /* parallel array: the DC-DC stage steers current toward the packs that need it */
    var mean = packs.reduce(function (a, p) { return a + p.soc; }, 0) / packs.length;
    var total = I * packs.length;
    packs.forEach(function (p) {
      var w = 1 + (I < 0 ? 1 : -1) * (p.soc - mean) * 0.06;
      p.i = clamp(total / packs.length * w, -200, 200);
      p.soc = clamp(p.soc + p.i * dt / 3600 / CAP_AH * 100, 1, 100);
    });
    S.hist.push({ i: S.current, v: S.voltage });
    if (S.hist.length > HIST) S.hist.shift();
    S.updated = Date.now();
  }
  /* warm the history so charts start full */
  (function warm() {
    clockShift = -(HIST + 2) * 1000;
    log("Stream connected. Demo unit, secure boot verified");
    for (var k = 0; k < HIST; k++) { clockShift = -(HIST - k) * 1000; stepDemo(1); }
    clockShift = 0; S.inKwh = 0.42; S.outKwh = 0.31;
  })();

  /* ---------- JSON feed ---------- */
  function pollJson() {
    fetch(LC.url, { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (d) {
      S.soc = +d.soc_pct; S.soh = +d.soh_pct; S.voltage = +d.pack_voltage_v; S.current = +d.pack_current_a;
      S.power = d.power_kw != null ? +d.power_kw : S.voltage * S.current / 1000;
      if (d.cell_voltages_v) S.cellsV = d.cell_voltages_v.map(Number);
      if (d.cell_temps_c) S.tempsC = d.cell_temps_c.map(Number);
      S.vmin = Math.min.apply(null, S.cellsV); S.vmax = Math.max.apply(null, S.cellsV); S.spread = (S.vmax - S.vmin) * 1000;
      S.tmin = Math.min.apply(null, S.tempsC); S.tmax = Math.max.apply(null, S.tempsC);
      S.ccl = d.ccl_a != null ? +d.ccl_a : S.ccl; S.dcl = d.dcl_a != null ? +d.dcl_a : S.dcl; S.cycles = d.cycle_count != null ? +d.cycle_count : S.cycles;
      S.mode = S.current > 1 ? "Charging" : (S.current < -1 ? "Discharging" : "Idle");
      S.hist.push({ i: S.current, v: S.voltage }); if (S.hist.length > HIST) S.hist.shift();
      S.updated = Date.now(); emit();
    }).catch(function () { log("Feed unreachable, retrying", "warn"); emit(); });
  }

  /* ---------- pub/sub ---------- */
  var subs = [];
  function emit() { subs.forEach(function (f) { try { f(S); } catch (e) {} }); }
  var timer = null;
  function tick() {
    if (!S.paused) { if (S.source === "demo") { for (var k = 0; k < S.speed; k++) stepDemo(1); emit(); } else pollJson(); }
  }
  A.live = {
    state: S,
    subscribe: function (f) { subs.push(f); f(S); if (!timer) timer = setInterval(tick, LC.intervalMs || 1000); },
    pause: function (p) { S.paused = p; emit(); },
    setSpeed: function (x) { S.speed = x; },
    stop: function () { clearInterval(timer); timer = null; }
  };
  document.addEventListener("visibilitychange", function () { if (document.hidden) { clearInterval(timer); timer = null; } else if (subs.length && !timer) timer = setInterval(tick, LC.intervalMs || 1000); });

  /* ---------- rendering helpers ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function setText(root, key, val) { var el = root.querySelector('[data-k="' + key + '"]'); if (el && el.textContent !== val) el.textContent = val; }
  function fit(canvas) {
    var r = canvas.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    var ctx = canvas.getContext("2d"); ctx.setTransform(d, 0, 0, d, 0, 0); return { ctx: ctx, w: r.width, h: r.height };
  }
  function trend(canvas, hist) {
    var f = fit(canvas), ctx = f.ctx, w = f.w, h = f.h;
    ctx.clearRect(0, 0, w, h);
    var padL = 44, padR = 50, padT = 14, padB = 26, cw = w - padL - padR, ch = h - padT - padB;
    var iMax = 180, iMin = -180, vMin = 49, vMax = 56;
    var vs = hist.map(function (x) { return x.v; }); if (vs.length) { vMin = Math.floor(Math.min.apply(null, vs) - 0.4); vMax = Math.ceil(Math.max.apply(null, vs) + 0.4); }
    ctx.font = "11px DM Sans, sans-serif"; ctx.fillStyle = "#A9B1BD"; ctx.strokeStyle = "rgba(255,255,255,.08)"; ctx.lineWidth = 1;
    [-180, -90, 0, 90, 180].forEach(function (g) {
      var y = padT + ch * (1 - (g - iMin) / (iMax - iMin));
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + cw, y); ctx.strokeStyle = g === 0 ? "rgba(255,255,255,.25)" : "rgba(255,255,255,.08)"; ctx.stroke();
      ctx.textAlign = "right"; ctx.fillText(g + " A", padL - 8, y + 4);
    });
    for (var k = 0; k <= 4; k++) { var vv = vMin + (vMax - vMin) * k / 4, yy = padT + ch * (1 - k / 4); ctx.textAlign = "left"; ctx.fillText(vv.toFixed(1) + " V", padL + cw + 8, yy + 4); }
    ctx.textAlign = "left"; ctx.fillText("5 min ago", padL, h - 6); ctx.textAlign = "right"; ctx.fillText("now", padL + cw, h - 6);
    if (hist.length < 2) return;
    var n = hist.length, x = function (idx) { return padL + cw * idx / (HIST - 1) + cw * (HIST - n) / (HIST - 1); };
    var y0 = padT + ch * (1 - (0 - iMin) / (iMax - iMin));
    ctx.beginPath(); ctx.moveTo(x(0), y0);
    hist.forEach(function (p, idx) { ctx.lineTo(x(idx), padT + ch * (1 - (clamp(p.i, iMin, iMax) - iMin) / (iMax - iMin))); });
    ctx.lineTo(x(n - 1), y0); ctx.closePath(); ctx.fillStyle = "rgba(46,107,255,.22)"; ctx.fill();
    ctx.beginPath(); hist.forEach(function (p, idx) { var yy = padT + ch * (1 - (clamp(p.i, iMin, iMax) - iMin) / (iMax - iMin)); if (idx) ctx.lineTo(x(idx), yy); else ctx.moveTo(x(idx), yy); });
    ctx.strokeStyle = "#2E6BFF"; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); hist.forEach(function (p, idx) { var yy = padT + ch * (1 - (p.v - vMin) / (vMax - vMin)); if (idx) ctx.lineTo(x(idx), yy); else ctx.moveTo(x(idx), yy); });
    ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = 1.5; ctx.stroke();
  }
  function bars(root, st) {
    var wrap = root.querySelector("[data-cellbars]"); if (!wrap) return;
    if (!wrap.children.length) { for (var k = 0; k < N; k++) { var b = document.createElement("div"); b.className = "b"; wrap.appendChild(b); } }
    var lo = st.vmin - 0.004, hi = st.vmax + 0.002;
    var axis = root.querySelector("[data-cellaxis]");
    st.cellsV.forEach(function (v, k) {
      var b = wrap.children[k]; b.style.height = (12 + 88 * (v - lo) / (hi - lo)) + "%";
      b.classList.toggle("hi", v === st.vmax); b.classList.toggle("bal", !!(cells[k] && cells[k].bal) && st.source === "demo");
      b.title = "Cell " + (k + 1) + ": " + v.toFixed(3) + " V";
    });
    if (axis && !axis.children.length) { for (var m = 1; m <= N; m++) { var s = document.createElement("span"); s.textContent = m; axis.appendChild(s); } }
    var vals = root.querySelector("[data-cellvals]");
    if (vals) vals.innerHTML = st.cellsV.map(function (v, k) { return '<span' + (v === st.vmax ? ' class="hi"' : v === st.vmin ? ' class="lo"' : '') + '><b>' + (k + 1) + '</b>' + v.toFixed(3) + '</span>'; }).join("");
  }
  function sign(n, d) { return (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(d); }

  function render(root, st) {
    setText(root, "soc", st.soc.toFixed(1));
    setText(root, "v", st.voltage.toFixed(2));
    setText(root, "i", sign(st.current, 1));
    setText(root, "p", sign(st.power, 2));
    setText(root, "spread", st.spread.toFixed(1));
    setText(root, "tmax", st.tmax.toFixed(1));
    setText(root, "tmin", st.tmin.toFixed(1));
    setText(root, "soh", st.soh.toFixed(1));
    setText(root, "cycles", String(st.cycles));
    setText(root, "mode", st.mode);
    setText(root, "vmin", st.vmin.toFixed(3)); setText(root, "vmax", st.vmax.toFixed(3));
    setText(root, "ccl", Math.round(st.ccl) + " A"); setText(root, "dcl", Math.round(st.dcl) + " A");
    setText(root, "board", st.board.toFixed(1)); setText(root, "postp", st.postP.toFixed(1)); setText(root, "postn", st.postN.toFixed(1));
    setText(root, "energy", (st.soc / 100 * NOM_KWH * st.soh / 100).toFixed(1));
    setText(root, "in", st.inKwh.toFixed(2)); setText(root, "out", st.outKwh.toFixed(2));
    setText(root, "clock", new Date(st.updated).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
    var eta = root.querySelector('[data-k="eta"]');
    if (eta) {
      var txt = "Holding";
      if (st.current > 1) { var h = (100 - st.soc) / 100 * CAP_AH / st.current; txt = "Full in " + (h >= 1 ? Math.floor(h) + " h " : "") + Math.round((h % 1) * 60) + " min"; }
      else if (st.current < -1) { var h2 = st.soc / 100 * CAP_AH / -st.current; txt = "Reserve " + (h2 >= 1 ? Math.floor(h2) + " h " : "") + Math.round((h2 % 1) * 60) + " min"; }
      eta.textContent = txt;
    }
    var ring = root.querySelector("[data-socring]");
    if (ring) ring.style.strokeDashoffset = String(301.6 * (1 - st.soc / 100));
    root.querySelectorAll("[data-limit]").forEach(function (el) { var k = el.getAttribute("data-limit"); el.style.width = (st[k] / 200 * 100) + "%"; });
    var flow = root.querySelector("[data-flow]"); if (flow) flow.setAttribute("data-dir", st.mode);
    bars(root, st);
    var tw = root.querySelector("[data-temps]");
    if (tw) tw.innerHTML = st.tempsC.map(function (t, k) { var a = clamp((t - 18) / 22, 0.15, 1); return '<div class="tcell" style="--a:' + a.toFixed(2) + '"><span>T' + (k + 1) + '</span><b>' + t.toFixed(1) + '°</b></div>'; }).join("");
    var pk = root.querySelector("[data-packs]");
    if (pk) pk.innerHTML = st.packs.map(function (p) {
      return '<div class="pack"><div class="ph"><b>Pack ' + p.id + (p.id === 1 ? ' <em>master</em>' : '') + '</b><span>' + (p.i >= 0 ? 'charging' : 'discharging') + '</span></div>' +
        '<div class="pbar"><i style="width:' + p.soc.toFixed(1) + '%"></i></div><div class="pv"><span>' + p.soc.toFixed(1) + '% SOC</span><span>' + sign(p.i, 1) + ' A</span></div></div>';
    }).join("");
    var ev = root.querySelector("[data-events]");
    if (ev) ev.innerHTML = st.events.slice(0, 9).map(function (e) { return '<li class="' + e.level + '"><time>' + e.at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) + '</time>' + e.msg + '</li>'; }).join("");
    var cv = root.querySelector("canvas[data-trend]"); if (cv && cv.offsetParent !== null) trend(cv, st.hist);
    var src = root.querySelector('[data-k="source"]'); if (src) src.textContent = st.source === "demo" ? "Demo stream" : "Live feed";
  }

  function init() {
    document.querySelectorAll("[data-live]").forEach(function (root) {
      A.live.subscribe(function (st) { render(root, st); });
      var pb = root.querySelector("[data-pause]");
      if (pb) pb.addEventListener("click", function () { A.live.pause(!S.paused); pb.textContent = S.paused ? "Resume" : "Pause"; pb.setAttribute("aria-pressed", S.paused ? "true" : "false"); });
      root.querySelectorAll("[data-speed]").forEach(function (b) {
        b.addEventListener("click", function () { A.live.setSpeed(+b.getAttribute("data-speed")); root.querySelectorAll("[data-speed]").forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); }); });
      });
      var fs = root.querySelector("[data-fullscreen]");
      if (fs) {
        if (!document.fullscreenEnabled && !document.webkitFullscreenEnabled) fs.hidden = true;
        fs.addEventListener("click", function () {
          var el = root; if (document.fullscreenElement || document.webkitFullscreenElement) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
          (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
        });
      }
      var share = root.querySelector("[data-share]");
      if (share) share.addEventListener("click", function () {
        var url = location.href.split("#")[0];
        var done = function () { share.textContent = "Link copied"; setTimeout(function () { share.textContent = "Copy link"; }, 2000); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, function () { prompt("Copy this link", url); });
        else prompt("Copy this link", url);
      });
    });
    if (/kiosk=1/.test(location.search)) document.documentElement.classList.add("kiosk");
    var rt; window.addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(emit, 120); });
  }
  if (document.readyState !== "loading") init(); else document.addEventListener("DOMContentLoaded", init);
})();
