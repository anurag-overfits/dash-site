// DASH project page: theme toggle, BibTeX copy, nav highlight, toy training animation, speed race.
(function () {
  var root = document.documentElement;
  function css(name) { return getComputedStyle(root).getPropertyValue(name).trim(); }

  // ---------- theme toggle ----------
  var tbtn = document.getElementById("theme-toggle");
  function themeIcon() { tbtn.innerHTML = root.getAttribute("data-theme") === "dark" ? '<i class="fas fa-sun"></i>' : '<i class="fas fa-moon"></i>'; }
  themeIcon();
  tbtn.addEventListener("click", function () {
    var t = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", t); localStorage.setItem("theme", t); themeIcon();
    if (window.__toyDraw) window.__toyDraw();
    if (window.__raceDraw) window.__raceDraw();
  });

  // ---------- copy BibTeX ----------
  document.getElementById("copy-bib").addEventListener("click", function () {
    var b = this;
    navigator.clipboard.writeText(document.getElementById("bibtex").textContent).then(function () {
      b.textContent = "Copied"; setTimeout(function () { b.textContent = "Copy"; }, 1500);
    });
  });

  // ---------- nav highlight ----------
  var links = document.querySelectorAll(".nav-links a"), map = {};
  links.forEach(function (a) { map[a.getAttribute("href").slice(1)] = a; });
  var navObs = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (e.isIntersecting && map[e.target.id]) {
        links.forEach(function (a) { a.classList.remove("active"); });
        map[e.target.id].classList.add("active");
      }
    });
  }, { rootMargin: "-40% 0px -55% 0px" });
  document.querySelectorAll("section[id]").forEach(function (s) { navObs.observe(s); });

  // ---------- pause videos when off screen ----------
  var vidObs = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) { if (e.isIntersecting) e.target.play().catch(function () {}); else e.target.pause(); });
  }, { threshold: 0.2 });
  document.querySelectorAll("video").forEach(function (v) { vidObs.observe(v); });

  // ---------- toy training animation ----------
  (function () {
    var host = document.getElementById("toy-panels");
    if (!host) return;
    var D = null, canvases = [], playing = true, visible = false, t0 = null, tPaused = 0;
    var SEG = 0.13, HOLD = 2.5;                       // seconds per checkpoint interval, pause at the end
    var stepEl = document.getElementById("toy-step"), playBtn = document.getElementById("toy-play");

    fetch("static/anim/toy_training.json").then(function (r) { return r.json(); }).then(function (d) {
      D = d;
      var xs = [], ys = [];
      d.cylinders.forEach(function (c) { xs.push(c.x - c.r, c.x + c.r); ys.push(c.y - c.r, c.y + c.r); });
      d.data.forEach(function (p) { xs.push(p[0]); ys.push(p[1]); });
      var pad = 0.12;
      D.box = [Math.min.apply(0, xs) - pad, Math.max.apply(0, xs) + pad, Math.min.apply(0, ys) - pad, Math.max.apply(0, ys) + pad];
      d.runs.forEach(function (run) {
        var wrap = document.createElement("div"); wrap.className = "panel" + (run.key === "dash" ? " ours" : "");
        var title = document.createElement("div"); title.className = "panel-title"; title.textContent = run.name;
        var cv = document.createElement("canvas");
        var f = run.final;
        var stats = document.createElement("div"); stats.className = "panel-stats";
        stats.innerHTML = "after training: <b>" + f["stragglers (%)"].toFixed(1) + "%</b> stragglers · mode masses " +
          f["mode masses"] + " <span class='dim'>(true 0.50 / 0.30 / 0.20)</span>";
        wrap.appendChild(title); wrap.appendChild(cv); wrap.appendChild(stats); host.appendChild(wrap);
        canvases.push(cv);
      });
      window.__toyDraw = function () { draw(currentT()); };
      new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }, { threshold: 0.1 }).observe(host);
      requestAnimationFrame(loop);
    });

    function total() { return (D.steps.length - 1) * SEG + HOLD; }
    function currentT() { return t0 === null ? 0 : tPaused; }
    function loop(ts) {
      if (playing && visible) {
        if (t0 === null) t0 = ts - tPaused * 1000;
        tPaused = ((ts - t0) / 1000) % total();
        draw(tPaused);
      } else { t0 = null; }
      requestAnimationFrame(loop);
    }
    playBtn.addEventListener("click", function () {
      playing = !playing;
      playBtn.innerHTML = playing ? '<i class="fas fa-pause"></i>' : '<i class="fas fa-play"></i>';
    });

    function draw(t) {
      var n = D.steps.length, u = Math.min(t / SEG, n - 1), i = Math.min(Math.floor(u), n - 2), a = Math.min(u - i, 1);
      if (u >= n - 1) { i = n - 2; a = 1; }
      var step = Math.round(D.steps[i] + a * (D.steps[i + 1] - D.steps[i]));
      stepEl.textContent = "training step " + step.toLocaleString() + " / " + D.steps[n - 1].toLocaleString();
      var ink = css("--text"), faint = css("--divider"), theme = css("--theme");
      D.runs.forEach(function (run, k) {
        var cv = canvases[k], dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
        if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
        var g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
        var b = D.box, s = Math.min(w / (b[1] - b[0]), h / (b[3] - b[2]));
        var ox = (w - s * (b[1] - b[0])) / 2, oy = (h - s * (b[3] - b[2])) / 2;
        function X(x) { return ox + (x - b[0]) * s; } function Y(y) { return h - oy - (y - b[2]) * s; }
        g.lineWidth = 1; g.strokeStyle = faint;                                  // cylinders
        D.cylinders.forEach(function (c) { g.beginPath(); g.arc(X(c.x), Y(c.y), c.r * s, 0, 2 * Math.PI); g.stroke(); });
        var L = 0.045 * s;
        function arrows(pts, color, alpha, lw) {
          g.globalAlpha = alpha; g.strokeStyle = color; g.lineWidth = lw; g.beginPath();
          pts.forEach(function (p) { var x = X(p[0]), y = Y(p[1]); g.moveTo(x, y); g.lineTo(x + p[2] * L, y - p[3] * L); });
          g.stroke(); g.globalAlpha = 1;
        }
        arrows(D.data, ink, 0.12, 1);                                             // real data (faint)
        var A = run.frames[i], B = run.frames[i + 1], pts = new Array(A.length);
        for (var j = 0; j < A.length; j++) {
          var p = A[j], q = B[j];
          pts[j] = [p[0] + a * (q[0] - p[0]), p[1] + a * (q[1] - p[1]), p[2] + a * (q[2] - p[2]), p[3] + a * (q[3] - p[3])];
          var nn = Math.hypot(pts[j][2], pts[j][3]) || 1; pts[j][2] /= nn; pts[j][3] /= nn;
        }
        arrows(pts, run.key === "dash" ? theme : ink, 0.85, 1.2);
      });
    }
  })();

  // ---------- speed race (Table IV, seconds per call) ----------
  (function () {
    var rowsEl = document.getElementById("race-rows");
    if (!rowsEl) return;
    var TASKS = [
      { name: "Robot policy", unit: "one action chunk", base: "Diffusion · 100 calls", b: [10.9, 40.0, 1.42, 14.8], d: [0.14, 0.72, 0.021, 0.21] },
      { name: "Object rearrangement", unit: "one scene", base: "Diffusion · 200 calls", b: [32.5, 135, 3.59, 40.8], d: [0.16, 0.64, 0.018, 0.20] },
      { name: "Grasps", unit: "one point cloud", base: "EquiGraspFlow · 80 calls", b: [1.39, 6.78, 0.19, 2.04], d: [0.61, 3.69, 0.089, 1.32] }
    ];
    var dev = 0, start = null, bars = [], clock = document.getElementById("race-clock"), visible = false, done = false;
    function fmt(s) { return s >= 100 ? s.toFixed(0) + " s" : s >= 1 ? s.toFixed(1) + " s" : (s * 1000).toFixed(0) + " ms"; }
    function build() {
      rowsEl.innerHTML = ""; bars = [];
      TASKS.forEach(function (t) {
        var row = document.createElement("div"); row.className = "race-task";
        row.innerHTML = "<div class='race-name'>" + t.name + " <span class='dim'>· " + t.unit + "</span></div>";
        [[t.base, t.b[dev], "base"], ["DASH · 1 call", t.d[dev], "ours"]].forEach(function (r) {
          var line = document.createElement("div"); line.className = "race-line " + r[2];
          line.innerHTML = "<span class='race-lbl'>" + r[0] + "</span><span class='race-track'><span class='race-bar'></span></span><span class='race-t'></span>";
          row.appendChild(line);
          bars.push({ t: r[1], bar: line.querySelector(".race-bar"), lbl: line.querySelector(".race-t") });
        });
        rowsEl.appendChild(row);
      });
      start = null; done = false;
    }
    function maxT() { return Math.max.apply(0, bars.map(function (b) { return b.t; })); }
    function frame(ts) {
      if (visible && !done) {
        if (start === null) start = ts;
        var M = maxT(), dur = Math.min(M, 6), speed = M / dur;
        var sim = (ts - start) / 1000 * speed;
        bars.forEach(function (b) {
          var e = Math.min(sim, b.t);
          b.bar.style.width = (100 * e / M) + "%";
          b.lbl.textContent = e >= b.t ? fmt(b.t) : fmt(e) + "…";
          b.lbl.classList.toggle("fin", e >= b.t);
        });
        clock.textContent = speed > 1.05 ? "played " + Math.round(speed) + "× faster than real time" : "real time";
        if (sim >= M) done = true;
      }
      requestAnimationFrame(frame);
    }
    document.querySelectorAll("#race-tabs button").forEach(function (btn) {
      btn.addEventListener("click", function () {
        document.querySelectorAll("#race-tabs button").forEach(function (x) { x.classList.remove("on"); });
        btn.classList.add("on"); dev = +btn.dataset.dev; build();
      });
    });
    document.getElementById("race-replay").addEventListener("click", build);
    new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }, { threshold: 0.3 }).observe(rowsEl);
    build(); requestAnimationFrame(frame);
  })();
})();
