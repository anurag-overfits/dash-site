// DASH project page: theme toggle, BibTeX copy, nav state + highlight, scroll reveals, count-ups, speed race.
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

  // ---------- nav: transparent while the hero is on screen ----------
  var nav = document.getElementById("nav"), heroEl = document.getElementById("hero");
  if (nav && heroEl) {
    new IntersectionObserver(function (e) { nav.classList.toggle("on-hero", e[0].isIntersecting); },
      { rootMargin: "-60px 0px 0px 0px", threshold: 0 }).observe(heroEl);
  }

  // ---------- reveal on scroll, count-up numbers ----------
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function countUp(el) {
    var txt = el.getAttribute("data-count"), m = txt.match(/^([0-9.]+)(.*)$/);
    if (!m || reduce) return;
    var target = parseFloat(m[1]), dec = (m[1].split(".")[1] || "").length, suf = m[2], t0 = null, D = 1100;
    function step(ts) {
      if (t0 === null) t0 = ts;
      var u = Math.min(1, (ts - t0) / D), e = 1 - Math.pow(1 - u, 3);
      el.textContent = (target * e).toFixed(dec) + suf;
      if (u < 1) requestAnimationFrame(step); else el.textContent = txt;
    }
    requestAnimationFrame(step);
  }
  var revObs = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (!e.isIntersecting) return;
      e.target.classList.add("in");
      e.target.querySelectorAll("[data-count]").forEach(countUp);
      revObs.unobserve(e.target);
    });
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
  document.querySelectorAll(".reveal").forEach(function (el) { revObs.observe(el); });

  // ---------- maths: typeset a collapsed box only when it is first opened (keeps page load light) ----------
  document.querySelectorAll("details.more").forEach(function (d) {
    d.addEventListener("toggle", function () {
      if (d.open && !d.dataset.math && window.__renderMath && /\$\$|\\\(/.test(d.innerHTML)) { d.dataset.math = 1; window.__renderMath(d); }
    });
  });

  // ---------- play videos only while on screen (they load on first view) ----------
  var vidObs = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) { if (e.isIntersecting) e.target.play().catch(function () {}); else e.target.pause(); });
  }, { threshold: 0.2 });
  document.querySelectorAll("video").forEach(function (v) { vidObs.observe(v); });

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
