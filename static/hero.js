// Landing hero: hundreds of SE(3) gripper poses start as random noise and reach the word "DASH" in one dash.
// An illustration of one-step generation (noise -> poses in a single jump), not output of a trained model.
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

const hero = document.getElementById("hero");
const canvas = document.getElementById("hero-canvas");
const statusEl = document.getElementById("hero-status-text");
const replayBtn = document.getElementById("hero-replay");
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

if (hero && canvas) init().catch((e) => { console.warn("hero:", e); hero.classList.add("no-webgl"); });

// ---- target poses: points inside the letters of the word ----
function sampleWord(word, n) {
  const W = 1400, H = 460, c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = "700 400px Roboto, 'Helvetica Neue', Arial, sans-serif";
  g.fillText(word, W / 2, H / 2 + 10);
  const img = g.getImageData(0, 0, W, H).data;
  const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H && img[4 * ((y | 0) * W + (x | 0)) + 3] > 140;
  let area = 0;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (inside(x, y)) area += 4;
  const s = Math.sqrt(area / n / 0.866);
  const pts = [];
  let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
  for (let r = 0, y = s / 2; y < H; y += s * 0.866, r++) {
    for (let x = (r % 2 ? s / 2 : 0) + s / 4; x < W; x += s) {
      if (inside(x, y)) { pts.push([x, y]); minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); }
    }
  }
  const scale = 10 / (maxx - minx), cx = (minx + maxx) / 2, cy = (miny + maxy) / 2;
  return { pts: pts.map(([x, y]) => [(x - cx) * scale, -(y - cy) * scale]), spacing: s * scale, height: (maxy - miny) * scale };
}

// ---- gripper glyph: stem, palm, two fingers (fingers point along -y), merged into one geometry ----
function gripperGeometry() {
  const parts = [
    [0.13, 0.36, 0.13, 0, 0.47, 0],      // stem
    [0.92, 0.13, 0.13, 0, 0.24, 0],      // palm
    [0.13, 0.62, 0.13, -0.395, -0.14, 0], // fingers
    [0.13, 0.62, 0.13, 0.395, -0.14, 0],
  ];
  const pos = [], nor = [];
  for (const [w, h, d, x, y, z] of parts) {
    const b = new THREE.BoxGeometry(w, h, d).toNonIndexed(); b.translate(x, y - 0.1, z);
    pos.push(...b.attributes.position.array); nor.push(...b.attributes.normal.array);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return geo;
}

function gauss() { return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()); }
function randomQuat() {                                   // uniform on SO(3)
  const u1 = Math.random(), u2 = 2 * Math.PI * Math.random(), u3 = 2 * Math.PI * Math.random();
  const a = Math.sqrt(1 - u1), b = Math.sqrt(u1);
  return new THREE.Quaternion(a * Math.sin(u2), a * Math.cos(u2), b * Math.sin(u3), b * Math.cos(u3));
}
const easeOut = (s) => (s >= 1 ? 1 : 1 - Math.pow(2, -10 * s));
const easeInOut = (s) => (s < 0.5 ? 4 * s * s * s : 1 - Math.pow(-2 * s + 2, 3) / 2);
const clamp01 = (s) => Math.max(0, Math.min(1, s));

async function init() {
  try { await document.fonts.load("700 400px Roboto"); } catch (e) { /* fall back to system font */ }
  const small = window.innerWidth < 720;
  const word = sampleWord("DASH", small ? 420 : 760);
  const N = word.pts.length, SIZE = word.spacing * 0.82;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2));
  const BG = new THREE.Color("#060a14");
  const scene = new THREE.Scene(); scene.background = BG; scene.fog = new THREE.Fog(BG, 16, 34);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x1a0b22, 1.1));
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(-4, 6, 9); scene.add(key);
  const rim = new THREE.DirectionalLight(0x7fdcff, 1.4); rim.position.set(6, -3, -4); scene.add(rim);

  const group = new THREE.Group(); scene.add(group);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.35, emissive: 0x000000 });
  const mesh = new THREE.InstancedMesh(gripperGeometry(), mat, N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(mesh);

  const C1 = new THREE.Color("#ff3ccf"), C2 = new THREE.Color("#7a5cff"), C3 = new THREE.Color("#2fd0ff");
  const cols = [], u = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    u[i] = (word.pts[i][0] + 5) / 10;
    const c = u[i] < 0.5 ? C1.clone().lerp(C2, u[i] * 2) : C2.clone().lerp(C3, (u[i] - 0.5) * 2);
    cols.push(c); mesh.setColorAt(i, c);
  }

  // motion streaks (additive lines from where a pose was a moment ago to where it is now)
  const sPos = new Float32Array(N * 6), sCol = new Float32Array(N * 6);
  const sGeo = new THREE.BufferGeometry();
  sGeo.setAttribute("position", new THREE.BufferAttribute(sPos, 3));
  sGeo.setAttribute("color", new THREE.BufferAttribute(sCol, 3));
  const streaks = new THREE.LineSegments(sGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  streaks.frustumCulled = false; group.add(streaks);

  const target = word.pts.map(([x, y]) => new THREE.Vector3(x, y, 0));
  const baseQ = new THREE.Quaternion();                 // fingers down, fork in the image plane
  const noiseP = [], noiseQ = [], spinAxis = [], spinW = [], fromP = [], fromQ = [];
  function newNoise() {
    for (let i = 0; i < N; i++) {
      noiseP[i] = new THREE.Vector3(gauss() * 4.2, gauss() * 2.4, gauss() * 3 - 1.5);
      noiseQ[i] = randomQuat();
      spinAxis[i] = new THREE.Vector3(gauss(), gauss(), gauss()).normalize();
      spinW[i] = 0.4 + Math.random() * 0.8;
    }
  }
  newNoise();

  // composer with a soft bloom
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.5, 0.2);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  function resize() {
    const w = hero.clientWidth, h = hero.clientHeight;
    renderer.setSize(w, h, false); composer.setSize(w, h); bloom.setSize(w, h);
    camera.aspect = w / h;
    const frac = w < 720 ? 0.8 : 0.6;                    // word width as a fraction of the viewport
    const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    let d = 10 / (frac * 2 * tanH * camera.aspect);
    d = Math.max(d, (word.height * 1.25) / (0.42 * 2 * tanH)); // and at most ~42% of the height
    const visH = 2 * d * tanH;
    const dy = visH * (w < 720 ? 0.17 : 0.15);            // word sits above the centre, text below it
    camera.position.set(0, -dy, d); camera.lookAt(0, -dy, 0);
    scene.fog.near = d - 2; scene.fog.far = d + 18;       // fog scales with the camera distance
    camera.updateProjectionMatrix();
  }
  resize(); window.addEventListener("resize", resize);

  // timeline
  const NOISE = 1.3, STAGGER = 0.32, DUR = 0.62, SCATTER = 0.7;
  let phase = reduce ? "idle" : "noise", t0 = 0, clock = 0;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), qs = new THREE.Quaternion(), p = new THREE.Vector3(), pPrev = new THREE.Vector3();
  const sc = new THREE.Vector3(SIZE, SIZE, SIZE), yAxis = new THREE.Vector3(0, 1, 0);
  const curP = Array.from({ length: N }, () => new THREE.Vector3()), curQ = Array.from({ length: N }, () => new THREE.Quaternion());

  function setStatus(s) { if (statusEl && statusEl.dataset.s !== s) { statusEl.dataset.s = s; statusEl.innerHTML = s; } }
  function noisePose(i, t, outP, outQ) {
    outP.copy(noiseP[i]); outP.x += 0.12 * Math.sin(0.9 * t + i); outP.y += 0.12 * Math.cos(0.7 * t + 2 * i);
    qs.setFromAxisAngle(spinAxis[i], spinW[i] * t); outQ.copy(noiseQ[i]).multiply(qs);
  }
  function idlePose(i, t, outP, outQ) {
    outP.copy(target[i]);
    const a = reduce ? 0 : 0.55 * Math.sin(2.0 * t - 7.0 * u[i]);  // a wave of twists across the letters
    outQ.copy(baseQ).multiply(qs.setFromAxisAngle(yAxis, a));
  }
  function dashPose(i, tt, outP, outQ) {                  // tt: time since the dash started
    const s = easeOut(clamp01((tt - STAGGER * u[i]) / DUR));
    idlePose(i, clock, outP, outQ);
    outP.lerpVectors(fromP[i], outP, s);
    outQ.slerpQuaternions(fromQ[i], outQ, s);
    return s;
  }
  function startDash() {
    for (let i = 0; i < N; i++) { fromP[i] = curP[i].clone(); fromQ[i] = curQ[i].clone(); }
    phase = "dash"; t0 = clock;
  }
  function replay() {
    if (phase === "scatter" || phase === "dash") return;
    for (let i = 0; i < N; i++) { fromP[i] = curP[i].clone(); fromQ[i] = curQ[i].clone(); }
    newNoise(); phase = "scatter"; t0 = clock;
  }
  if (replayBtn) replayBtn.addEventListener("click", (e) => { e.stopPropagation(); replay(); });
  canvas.addEventListener("click", replay);

  // pointer parallax
  let mx = 0, my = 0, sx = 0, sy = 0;
  hero.addEventListener("pointermove", (e) => {
    const r = hero.getBoundingClientRect();
    mx = (e.clientX - r.left) / r.width - 0.5; my = (e.clientY - r.top) / r.height - 0.5;
  });

  let visible = true, last = null;
  new IntersectionObserver((e) => { visible = e[0].isIntersecting; }, { threshold: 0 }).observe(hero);

  function frame(ts) {
    requestAnimationFrame(frame);
    if (!visible) { last = null; return; }
    const dt = last === null ? 0 : Math.min((ts - last) / 1000, 0.05); last = ts; clock += dt;
    const tt = clock - t0;
    if (phase === "noise" && tt > NOISE) startDash();
    if (phase === "dash" && tt > STAGGER + DUR + 0.1) phase = "idle";
    if (phase === "scatter" && tt > SCATTER) { phase = "noise"; t0 = clock; }

    setStatus(phase === "noise" || phase === "scatter" ? "random noise" :
      phase === "dash" ? "<b>1 network call</b>" : "noise &rarr; poses in <b>1 network call</b>");

    let anyMove = false;
    for (let i = 0; i < N; i++) {
      pPrev.copy(curP[i]);
      if (phase === "noise") noisePose(i, clock, curP[i], curQ[i]);
      else if (phase === "scatter") {
        const s = easeInOut(clamp01(tt / SCATTER));
        noisePose(i, clock, p, q);
        curP[i].lerpVectors(fromP[i], p, s); curQ[i].slerpQuaternions(fromQ[i], q, s);
      } else if (phase === "dash") { dashPose(i, tt, curP[i], curQ[i]); }
      else idlePose(i, clock, curP[i], curQ[i]);
      m4.compose(curP[i], curQ[i], sc); mesh.setMatrixAt(i, m4);
      // streak: from a short trail behind to the current position, brighter when fast
      const sp = dt > 0 ? pPrev.distanceTo(curP[i]) / dt : 0;
      const k = phase === "dash" ? Math.min(1, sp / 25) : 0;
      if (k > 0.02) anyMove = true;
      const f = Math.min(8, 0.07 / Math.max(dt, 1e-3));   // tail = where the pose was ~70 ms ago
      const tx = curP[i].x + (pPrev.x - curP[i].x) * f, ty = curP[i].y + (pPrev.y - curP[i].y) * f, tz = curP[i].z + (pPrev.z - curP[i].z) * f;
      sPos.set([tx, ty, tz, curP[i].x, curP[i].y, curP[i].z], 6 * i);
      const c = cols[i];
      sCol.set([0, 0, 0, c.r * k, c.g * k, c.b * k], 6 * i);
    }
    mesh.instanceMatrix.needsUpdate = true;
    sGeo.attributes.position.needsUpdate = true; sGeo.attributes.color.needsUpdate = true;
    streaks.visible = anyMove;

    sx += (mx - sx) * 0.05; sy += (my - sy) * 0.05;
    group.rotation.y = (reduce ? 0 : 0.16 * Math.sin(0.3 * clock)) + sx * 0.35;
    group.rotation.x = sy * 0.18;
    composer.render();
  }
  hero.classList.add("webgl-ready");
  requestAnimationFrame(frame);
  window.__heroState = () => ({ phase, clock: +clock.toFixed(2), N });
}
