/* American BMS home hero: the 200A board turning in 3D.
   Frames come from the launch film's 3D board (front face only) packed in a WebP sprite sheet.
   The still image is the first frame, so the switch to the canvas is seamless.
   Skipped for reduced motion and data saver; pauses when off screen or in a hidden tab.
   Move the pointer across the board to turn it by hand. */
(function () {
  "use strict";
  var host = document.querySelector(".hero-board[data-spin]");
  if (!host || !window.HTMLCanvasElement) return;
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var conn = navigator.connection || {};
  if (reduce || conn.saveData || /(^|-)2g$/.test(conn.effectiveType || "")) return;
  var meta; try { meta = JSON.parse(host.getAttribute("data-spin")); } catch (e) { return; }
  var canvas = host.querySelector(".spin-canvas"), wrap = host.querySelector(".spin-wrap");
  if (!canvas || !wrap) return;

  function start() {
    var cssW = wrap.getBoundingClientRect().width * (window.devicePixelRatio || 1);
    var sheet = meta.sheets[cssW > 560 ? "800" : "480"] || meta.sheets["800"];
    var img = new Image();
    img.decoding = "async";
    img.onload = function () { run(img, sheet); };
    img.src = sheet.src;
  }

  function run(img, sh) {
    var N = meta.frames, ctx = canvas.getContext("2d");
    canvas.width = sh.w; canvas.height = sh.h;
    ctx.imageSmoothingQuality = "high";
    function frame(i) { return [(i % sh.cols) * sh.w, Math.floor(i / sh.cols) * sh.h]; }
    function draw(f) {
      f = Math.max(0, Math.min(N - 1, f));
      var a = Math.floor(f), b = Math.min(N - 1, a + 1), t = f - a, pa = frame(a), pb = frame(b);
      ctx.clearRect(0, 0, sh.w, sh.h);
      ctx.globalAlpha = 1;
      ctx.drawImage(img, pa[0], pa[1], sh.w, sh.h, 0, 0, sh.w, sh.h);
      if (t > 0.01) { ctx.globalAlpha = t; ctx.drawImage(img, pb[0], pb[1], sh.w, sh.h, 0, 0, sh.w, sh.h); }
    }
    var PERIOD = 10000;                                 // one full swing there and back, ms
    var u0 = (meta.start != null ? meta.start : N / 2) / (N - 1);
    var phase = Math.acos(1 - 2 * u0) / (2 * Math.PI); // where on the swing the still sits
    var pos = u0, target = null, last = performance.now(), visible = true, raf = 0;
    draw(pos * (N - 1));
    host.classList.add("spinning");

    function tick(now) {
      var dt = Math.min(64, now - last); last = now;
      if (target === null) {
        phase += dt / PERIOD;
        var auto = 0.5 - 0.5 * Math.cos(2 * Math.PI * phase);
        pos += (auto - pos) * Math.min(1, dt / 400);    // glide back after the pointer leaves
      } else {
        pos += (target - pos) * Math.min(1, dt / 140);
      }
      draw(pos * (N - 1));
      raf = visible && !document.hidden ? requestAnimationFrame(tick) : 0;
    }
    function resume() { if (!raf && visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(tick); } }
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) { visible = es[0].isIntersecting; resume(); }).observe(host);
    }
    document.addEventListener("visibilitychange", resume);
    host.addEventListener("pointermove", function (e) {
      var r = wrap.getBoundingClientRect();
      target = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    });
    host.addEventListener("pointerleave", function () {
      if (target !== null) { phase = Math.acos(1 - 2 * Math.max(0, Math.min(1, pos))) / (2 * Math.PI); target = null; }
    });
    resume();
  }

  if (document.readyState === "complete") setTimeout(start, 300);
  else window.addEventListener("load", function () { setTimeout(start, 300); });
})();
