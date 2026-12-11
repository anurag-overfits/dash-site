// Toy training animation in 3D: classic drifting vs DASH on SE(3) (grasp poses around three cylinders).
// Data: static/anim/toy_training_se3.json, written by notebooks/make_web_toy_animation.py (real training runs).
import * as THREE from "three";

const host = document.getElementById("toy-panels");
if (host) {                                             // build the viewers only when the section comes near
  const io = new IntersectionObserver((e) => { if (e[0].isIntersecting) { io.disconnect(); init(); } }, { rootMargin: "500px 0px" });
  io.observe(host);
}

async function init() {
  const D = await (await fetch("static/anim/toy_training_se3.json")).json();
  const SEG = 0.15, HOLD = 3.0;                     // seconds per checkpoint interval, pause on the final model
  const N = D.steps.length, TOTAL = (N - 1) * SEG + HOLD;
  const stepEl = document.getElementById("toy-step"), playBtn = document.getElementById("toy-play");
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const STRAY = new THREE.Color("#e8710a");

  // cylinder frames (z-up world; each ring lies in its cylinder's local xy-plane at height h)
  const cyl = D.cylinders.map((c) => {
    const q = new THREE.Quaternion(c.q[1], c.q[2], c.q[3], c.q[0]);
    return { ...c, quat: q, inv: q.clone().invert(), centre: new THREE.Vector3(...c.c) };
  });
  const target = new THREE.Vector3(0.05, -0.13, 0.0);
  let azim = -0.9, elev = 0.62, dist = 2.1, playing = true, visible = false, t = 0, last = null, dragging = false;

  const panels = D.runs.map((run) => {
    const wrap = document.createElement("div"); wrap.className = "panel" + (run.key === "dash" ? " ours" : "");
    const title = document.createElement("div"); title.className = "panel-title"; title.textContent = run.name;
    const canvas = document.createElement("canvas"); canvas.className = "toy3d";
    const f = run.final, stats = document.createElement("div"); stats.className = "panel-stats";
    stats.innerHTML = `after training: <b>${f["stragglers (%)"].toFixed(1)}%</b> stragglers · share per cylinder ` +
      `<b>${f["mode masses"]}</b> <span class='dim'>(true 0.50 / 0.30 / 0.20)</span>`;
    wrap.append(title, canvas, stats); host.appendChild(wrap);

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 20); camera.up.set(0, 0, 1);
    scene.add(new THREE.AmbientLight(0xffffff, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(1, -1.5, 3); scene.add(sun);

    // ground grid
    const grid = new THREE.GridHelper(2.0, 20); grid.rotation.x = Math.PI / 2; grid.position.set(0.05, -0.1, -0.16);
    grid.material.transparent = true; grid.material.opacity = 0.35; scene.add(grid);

    // cylinders (solid, below the ring) and their target rings
    const cylMat = new THREE.MeshLambertMaterial({ color: 0xbfc3c9 });
    const ringMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.55 });
    cyl.forEach((c) => {
      const g = new THREE.Group(); g.position.copy(c.centre); g.quaternion.copy(c.quat);
      const rad = c.r - 0.055, top = c.h + 0.06, bot = -0.16;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, top - bot, 48), cylMat);
      m.rotation.x = Math.PI / 2; m.position.z = (top + bot) / 2; g.add(m);
      const pts = []; for (let k = 0; k <= 96; k++) { const a = (2 * Math.PI * k) / 96; pts.push(new THREE.Vector3(c.r * Math.cos(a), c.r * Math.sin(a), c.h)); }
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ringMat));
      scene.add(g);
    });

    // grippers: 4 segments each (stem, palm, two fingers), a fork whose fingers point at the cylinder
    const S = run.frames[0].length, SEGS = 4;
    const pos = new Float32Array(S * SEGS * 2 * 3), col = new Float32Array(S * SEGS * 2 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true }));
    lines.frustumCulled = false; scene.add(lines);
    return { run, renderer, scene, camera, canvas, grid, ringMat, pos, col, geo };
  });

  // pose interpolation and gripper geometry
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), m3 = new THREE.Matrix4();
  const ax = new THREE.Vector3(), fy = new THREE.Vector3(), p = new THREE.Vector3(), loc = new THREE.Vector3(), axl = new THREE.Vector3();
  const L = 0.055, W = 0.022, STEM = 0.035;
  function straggler(pw, axw) {                    // same rule as the notebook: > 0.3 rad from pointing at the nearest ring's axis
    let best = Infinity, ang = 0;
    for (const c of cyl) {
      loc.copy(pw).sub(c.centre).applyQuaternion(c.inv);
      const rr = Math.hypot(loc.x, loc.y), d = (rr - c.r) ** 2 + (loc.z - c.h) ** 2;
      if (d < best) {
        best = d; axl.copy(axw).applyQuaternion(c.inv);
        const inx = -loc.x / (rr || 1), iny = -loc.y / (rr || 1);
        ang = Math.acos(Math.max(-1, Math.min(1, (axl.x * inx + axl.y * iny) / (axl.length() || 1))));
      }
    }
    return ang > 0.3;
  }
  function fill(P, i, a, ink, ours) {
    const A = P.run.frames[i], B = P.run.frames[i + 1], pos = P.pos, col = P.col;
    let o = 0;
    for (let j = 0; j < A.length; j++) {
      const u = A[j], v = B[j];
      p.set(u[0] + a * (v[0] - u[0]), u[1] + a * (v[1] - u[1]), u[2] + a * (v[2] - u[2]));
      qa.set(u[4], u[5], u[6], u[3]); qb.set(v[4], v[5], v[6], v[3]); qa.slerp(qb, a);
      m3.makeRotationFromQuaternion(qa);
      ax.setFromMatrixColumn(m3, 0); fy.setFromMatrixColumn(m3, 1);
      // palm at the pose's position (on the ring); fingers reach forward along the approach axis
      const px = p.x, py = p.y, pz = p.z;
      const seg = [
        [px - STEM * ax.x, py - STEM * ax.y, pz - STEM * ax.z, px, py, pz],
        [px - W * fy.x, py - W * fy.y, pz - W * fy.z, px + W * fy.x, py + W * fy.y, pz + W * fy.z],
        [px - W * fy.x, py - W * fy.y, pz - W * fy.z, px - W * fy.x + L * ax.x, py - W * fy.y + L * ax.y, pz - W * fy.z + L * ax.z],
        [px + W * fy.x, py + W * fy.y, pz + W * fy.z, px + W * fy.x + L * ax.x, py + W * fy.y + L * ax.y, pz + W * fy.z + L * ax.z],
      ];
      const c = straggler(p, ax) ? STRAY : ink;
      for (const s of seg) {
        pos.set(s, o); for (let k = 0; k < 2; k++) { col[o + 3 * k] = c.r; col[o + 3 * k + 1] = c.g; col[o + 3 * k + 2] = c.b; }
        o += 6;
      }
    }
    P.geo.attributes.position.needsUpdate = true; P.geo.attributes.color.needsUpdate = true;
  }

  function draw() {
    let u = Math.min(t / SEG, N - 1), i = Math.min(Math.floor(u), N - 2), a = Math.min(u - i, 1);
    if (u >= N - 1) { i = N - 2; a = 1; }
    const step = Math.round(D.steps[i] + a * (D.steps[i + 1] - D.steps[i]));
    stepEl.textContent = "training step " + step.toLocaleString() + " / " + D.steps[N - 1].toLocaleString();
    const ink = new THREE.Color(css("--text")), theme = new THREE.Color(css("--theme")), faint = new THREE.Color(css("--text-light"));
    const eye = new THREE.Vector3(Math.cos(elev) * Math.cos(azim), Math.cos(elev) * Math.sin(azim), Math.sin(elev)).multiplyScalar(dist).add(target);
    for (const P of panels) {
      const w = P.canvas.clientWidth, h = P.canvas.clientHeight;
      if (!w || !h) continue;
      const sz = P.renderer.getSize(new THREE.Vector2());
      if (sz.x !== w || sz.y !== h) { P.renderer.setSize(w, h, false); P.camera.aspect = w / h; P.camera.updateProjectionMatrix(); }
      P.camera.position.copy(eye); P.camera.lookAt(target);
      P.ringMat.color.copy(faint); P.grid.material.color = faint;
      fill(P, i, a, P.run.key === "dash" ? theme : ink);
      P.renderer.render(P.scene, P.camera);
    }
  }

  function loop(ts) {
    if (last !== null && visible) {
      const dt = Math.min((ts - last) / 1000, 0.1);
      if (playing) t = (t + dt) % TOTAL;
      if (!dragging) azim += dt * 0.12;             // slow orbit
      draw();
    }
    last = ts; requestAnimationFrame(loop);
  }
  new IntersectionObserver((e) => { visible = e[0].isIntersecting; }, { threshold: 0.05 }).observe(host);
  playBtn.addEventListener("click", () => {
    playing = !playing;
    playBtn.innerHTML = playing ? '<i class="fas fa-pause"></i>' : '<i class="fas fa-play"></i>';
  });
  // drag any panel to rotate all three together
  let px0 = 0, py0 = 0;
  host.addEventListener("pointerdown", (e) => { if (e.target.tagName !== "CANVAS") return; dragging = true; px0 = e.clientX; py0 = e.clientY; e.target.setPointerCapture(e.pointerId); });
  host.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    azim -= (e.clientX - px0) * 0.008; elev = Math.max(0.05, Math.min(1.5, elev + (e.clientY - py0) * 0.006));
    px0 = e.clientX; py0 = e.clientY;
  });
  const stop = () => { dragging = false; };
  host.addEventListener("pointerup", stop); host.addEventListener("pointercancel", stop);
  window.__toyDraw = draw;
  window.__toyState = () => ({ t, azim });
  draw(); requestAnimationFrame(loop);
}
