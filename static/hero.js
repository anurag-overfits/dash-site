// Landing hero, in 3D, in two labelled stages. TRAINING: random SE(3) gripper poses drift gradually into the word "DASH"
// over 5,000 iterations (as samples do during drifting training). INFERENCE: fresh noise reaches the word in one shot
// (one network call).
// An illustration of the idea, not output of a trained model.
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

const hero = document.getElementById("hero");
const canvas = document.getElementById("hero-canvas");
const phaseEl = document.getElementById("phase"), bigEl = document.getElementById("phase-big"),
  subEl = document.getElementById("phase-sub"), progEl = document.getElementById("phase-prog"), flashEl = document.getElementById("hero-flash");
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
  const word = sampleWord("DASH", small ? 250 : 470);
  const LAYERS = small ? 2 : 3;                           // the word is a solid block of poses, LAYERS deep
  const N = word.pts.length * LAYERS, SIZE = word.spacing * 0.8;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2));
  const BG = new THREE.Color("#060a14");
  const scene = new THREE.Scene(); scene.background = BG; scene.fog = new THREE.Fog(BG, 16, 34);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x1a0b22, 1.1));
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(-4, 6, 9); scene.add(key);
  const rim = new THREE.DirectionalLight(0x7fdcff, 1.4); rim.position.set(6, -3, -4); scene.add(rim);

  const group = new THREE.Group(); scene.add(group);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.35 });
  const mesh = new THREE.InstancedMesh(gripperGeometry(), mat, N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(mesh);

  // targets: every letter point, repeated in LAYERS depth layers
  const target = [], u = new Float32Array(N), cols = [];
  const C1 = new THREE.Color("#ff3ccf"), C2 = new THREE.Color("#7a5cff"), C3 = new THREE.Color("#2fd0ff");
  const dz = word.spacing * 1.15;
  for (let l = 0; l < LAYERS; l++) {
    for (const [x, y] of word.pts) {
      const i = target.length;
      target.push(new THREE.Vector3(x, y, (l - (LAYERS - 1) / 2) * dz));
      u[i] = (x + 5) / 10;
      const c = u[i] < 0.5 ? C1.clone().lerp(C2, u[i] * 2) : C2.clone().lerp(C3, (u[i] - 0.5) * 2);
      cols.push(c); mesh.setColorAt(i, c);
    }
  }

  // motion streaks for the one-call jump (additive lines from where a pose was ~70 ms ago to where it is now)
  const sPos = new Float32Array(N * 6), sCol = new Float32Array(N * 6);
  const sGeo = new THREE.BufferGeometry();
  sGeo.setAttribute("position", new THREE.BufferAttribute(sPos, 3));
  sGeo.setAttribute("color", new THREE.BufferAttribute(sCol, 3));
  const streaks = new THREE.LineSegments(sGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  streaks.frustumCulled = false; group.add(streaks);

  const baseQ = new THREE.Quaternion();                 // fingers down, fork in the image plane
  const noiseP = [], noiseQ = [], spinAxis = [], spinW = [], fromP = [], fromQ = [];
  // per-pose training speed and wobble, so the shape emerges gradually and unevenly, like samples during training
  const rate = new Float32Array(N), rrate = new Float32Array(N), ph = [], jAxis = [];
  for (let i = 0; i < N; i++) {
    rate[i] = 0.75 + 1.1 * Math.random(); rrate[i] = 0.7 + 1.0 * Math.random();
    ph.push([6.28 * Math.random(), 6.28 * Math.random(), 6.28 * Math.random(), 6.28 * Math.random()]);
    jAxis.push(new THREE.Vector3(gauss(), gauss(), gauss()).normalize());
  }
  function newNoise() {
    for (let i = 0; i < N; i++) {
      noiseP[i] = new THREE.Vector3(gauss() * 4.4, gauss() * 2.6, gauss() * 3.6);
      noiseQ[i] = randomQuat();
      spinAxis[i] = new THREE.Vector3(gauss(), gauss(), gauss()).normalize();
      spinW[i] = 0.3 + Math.random() * 0.6;
    }
  }
  newNoise();
  for (let i = 0; i < N; i++) { fromP[i] = noiseP[i].clone(); fromQ[i] = noiseQ[i].clone(); }

  // composer with a soft bloom
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.5, 0.2);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  function resize() {
    const w = hero.clientWidth, h = hero.clientHeight;
    renderer.setSize(w, h, false); composer.setSize(w, h); bloom.setSize(w, h);
    camera.aspect = w / h;
    const frac = w < 720 ? 0.78 : 0.52;                   // word width as a fraction of the viewport
    const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    let d = 10 / (frac * 2 * tanH * camera.aspect);
    d = Math.max(d, (word.height * 1.25) / (0.42 * 2 * tanH)); // and at most ~42% of the height
    const visH = 2 * d * tanH;
    const dy = visH * (w < 720 ? 0.10 : 0.065);           // word sits above the centre: stage panel above, text below
    camera.position.set(0, -dy, d); camera.lookAt(0, -dy, 0);
    scene.fog.near = d - 3; scene.fog.far = d + 20;       // fog scales with the camera distance
    camera.updateProjectionMatrix();
  }
  resize(); window.addEventListener("resize", resize);

  // timeline: train (gradual drift from noise to the word) -> trained -> fresh noise -> one-call jump -> idle
  const PRE = 0.5, TRAIN = 3.0, TRAINED = 0.8, SCATTER = 0.7, NOISE = 1.0, STAGGER = 0.3, DUR = 0.6, STEPS = 5000;
  let phase = reduce ? "idle" : "pre", next = null, t0 = 0, clock = 0, wave = reduce ? 0 : 0;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), qs = new THREE.Quaternion(), p = new THREE.Vector3(), pPrev = new THREE.Vector3();
  const sc = new THREE.Vector3(SIZE, SIZE, SIZE), yAxis = new THREE.Vector3(0, 1, 0);
  const curP = target.map((v) => v.clone()), curQ = Array.from({ length: N }, () => new THREE.Quaternion());

  function setPanel(kind, big, sub, prog, done) {      // the training / inference stage panel above the word
    if (!phaseEl) return;
    phaseEl.classList.toggle("is-train", kind === "train"); phaseEl.classList.toggle("is-infer", kind === "infer");
    phaseEl.classList.toggle("done", !!done);
    if (bigEl.dataset.s !== big) { bigEl.dataset.s = big; bigEl.textContent = big; }
    if (subEl.dataset.s !== sub) { subEl.dataset.s = sub; subEl.innerHTML = sub; }
    progEl.style.width = (100 * prog).toFixed(1) + "%";
  }
  function flash() { if (!flashEl || reduce) return; flashEl.classList.remove("on"); void flashEl.offsetWidth; flashEl.classList.add("on"); }
  function noisePose(i, t, outP, outQ) {
    outP.copy(noiseP[i]); outP.x += 0.12 * Math.sin(0.9 * t + i); outP.y += 0.12 * Math.cos(0.7 * t + 2 * i);
    qs.setFromAxisAngle(spinAxis[i], spinW[i] * t); outQ.copy(noiseQ[i]).multiply(qs);
  }
  function idlePose(i, t, outP, outQ) {
    outP.copy(target[i]);
    outQ.copy(baseQ).multiply(qs.setFromAxisAngle(yAxis, wave * Math.sin(2.0 * t - 7.0 * u[i])));  // twist wave
  }
  // gradual: exponential approach that starts from rest (velocity ramps up), lands exactly on the target at TE,
  // plus a wobble that dies out; tau runs 0..TE
  const TE = 6.0, ramp = (x) => x - (1 - Math.exp(-3 * x)) / 3;
  const left = (r, tau) => { const a = Math.exp(-r * ramp(tau)), b = Math.exp(-r * ramp(TE)); return Math.max(0, (a - b) / (1 - b)); };
  function trainPose(i, tau, outP, outQ) {
    const e = left(rate[i], tau), on = (1 - Math.exp(-3 * tau)) * Math.max(0, 1 - tau / TE);
    const sig = 0.6 * Math.exp(-tau / 1.5) * on, f = ph[i];
    outP.copy(target[i]).addScaledVector(p.copy(fromP[i]).sub(target[i]), e);
    outP.x += sig * Math.sin(1.7 * tau + f[0]); outP.y += sig * Math.sin(1.3 * tau + f[1]); outP.z += sig * Math.sin(1.1 * tau + f[2]);
    idlePose(i, clock, p, q);
    outQ.slerpQuaternions(fromQ[i], q, 1 - left(rrate[i], tau));
    outQ.multiply(qs.setFromAxisAngle(jAxis[i], 0.9 * Math.exp(-tau / 1.5) * on * Math.sin(2.1 * tau + f[3])));
  }
  function dashPose(i, tt, outP, outQ) {
    const s = easeOut(clamp01((tt - STAGGER * u[i]) / DUR));
    idlePose(i, clock, outP, outQ);
    outP.lerpVectors(fromP[i], outP, s);
    outQ.slerpQuaternions(fromQ[i], outQ, s);
  }
  function capture() { for (let i = 0; i < N; i++) { fromP[i] = curP[i].clone(); fromQ[i] = curQ[i].clone(); } }
  function go(ph_, nx) { capture(); phase = ph_; next = nx || null; t0 = clock; }
  function replay() {
    if (phase === "scatter" || phase === "dash") return;
    newNoise(); go("scatter", "train");
  }
  if (replayBtn) replayBtn.addEventListener("click", (e) => { e.stopPropagation(); replay(); });

  // pointer: parallax on hover, drag to rotate, click to replay
  let mx = 0, my = 0, sx = 0, sy = 0, dragYaw = 0, dragPitch = 0, drag = null;
  hero.addEventListener("pointermove", (e) => {
    const r = hero.getBoundingClientRect();
    mx = (e.clientX - r.left) / r.width - 0.5; my = (e.clientY - r.top) / r.height - 0.5;
    if (drag) {
      const ddx = e.clientX - drag.x, ddy = e.clientY - drag.y;
      if (Math.abs(ddx) + Math.abs(ddy) > 4) drag.moved = true;
      dragYaw += ddx * 0.006; dragPitch = Math.max(-0.6, Math.min(0.6, dragPitch + ddy * 0.004));
      drag.x = e.clientX; drag.y = e.clientY;
    }
  });
  canvas.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointerup", () => { if (drag && !drag.moved) replay(); drag = null; });
  canvas.addEventListener("pointercancel", () => { drag = null; });

  let visible = true, last = null, yaw = -0.8, pitch = 0.38;
  new IntersectionObserver((e) => { visible = e[0].isIntersecting; }, { threshold: 0 }).observe(hero);

  function frame(ts) {
    requestAnimationFrame(frame);
    if (!visible) { last = null; return; }
    const dt = last === null ? 0 : Math.min((ts - last) / 1000, 0.05); last = ts; clock += dt;
    let tt = clock - t0;
    if (phase === "pre" && tt > PRE) { go("train"); tt = 0; }
    else if (phase === "train" && tt > TRAIN) { phase = "trained"; t0 = clock; tt = 0; }
    else if (phase === "trained" && tt > TRAINED) { newNoise(); go("scatter", "noise"); tt = 0; }
    else if (phase === "scatter" && tt > SCATTER) { if (next === "train") go("train"); else { phase = "noise"; t0 = clock; } tt = 0; }
    else if (phase === "noise" && tt > NOISE) { go("dash"); tt = 0; flash(); }
    else if (phase === "dash" && tt > STAGGER + DUR + 0.1) { phase = "idle"; t0 = clock; tt = 0; }

    const toTrain = next === "train";
    if (phase === "train") {
      const it = Math.round(STEPS * Math.min(1, tt / TRAIN));
      setPanel("train", "Training", "iteration <b>" + it.toLocaleString() + "</b> / " + STEPS.toLocaleString() + " &middot; poses drift toward the data", tt / TRAIN);
    } else if (phase === "trained") setPanel("train", "Training", "done: " + STEPS.toLocaleString() + " iterations &#10003;", 1);
    else if (phase === "pre" || ((phase === "scatter" || phase === "noise") && toTrain)) setPanel("train", "Training", "iteration <b>0</b> / " + STEPS.toLocaleString() + " &middot; random poses", 0);
    else if (phase === "scatter" || phase === "noise") setPanel("infer", "Inference", "fresh random noise &middot; network calls: <b>0</b>", 1);
    else if (phase === "dash") setPanel("infer", "Inference", "one shot &middot; network calls: <b>1</b>", 1);
    else setPanel("infer", "Inference", "fresh noise &rarr; poses in <b>1 network call</b>", 1, true);

    const waveTarget = reduce ? 0 : (phase === "pre" || phase === "train" || (phase === "scatter" && next === "train")) ? 0 : 0.5;
    wave += (waveTarget - wave) * Math.min(1, dt * 1.5);

    let anyMove = false;
    for (let i = 0; i < N; i++) {
      pPrev.copy(curP[i]);
      if (phase === "train") trainPose(i, Math.min(TE, tt * (TE / TRAIN)), curP[i], curQ[i]);  // TE units played in TRAIN s
      else if (phase === "pre") noisePose(i, clock, curP[i], curQ[i]);
      else if (phase === "noise") noisePose(i, clock, curP[i], curQ[i]);
      else if (phase === "scatter") {
        const s = easeInOut(clamp01(tt / SCATTER));
        noisePose(i, clock, p, q);
        curP[i].lerpVectors(fromP[i], p, s); curQ[i].slerpQuaternions(fromQ[i], q, s);
      } else if (phase === "dash") dashPose(i, tt, curP[i], curQ[i]);
      else idlePose(i, clock, curP[i], curQ[i]);
      m4.compose(curP[i], curQ[i], sc); mesh.setMatrixAt(i, m4);
      const sp = dt > 0 ? pPrev.distanceTo(curP[i]) / dt : 0;
      const k = phase === "dash" ? Math.min(1, sp / 25) : 0;
      if (k > 0.02) anyMove = true;
      const f = Math.min(8, 0.07 / Math.max(dt, 1e-3));
      sPos.set([curP[i].x + (pPrev.x - curP[i].x) * f, curP[i].y + (pPrev.y - curP[i].y) * f, curP[i].z + (pPrev.z - curP[i].z) * f,
        curP[i].x, curP[i].y, curP[i].z], 6 * i);
      const c = cols[i];
      sCol.set([0, 0, 0, c.r * k, c.g * k, c.b * k], 6 * i);
    }
    mesh.instanceMatrix.needsUpdate = true;
    sGeo.attributes.position.needsUpdate = true; sGeo.attributes.color.needsUpdate = true;
    streaks.visible = anyMove;

    // camera: starts at an angle on the noise cloud and swings round to face the word as it forms; then a slow sway
    const prog = phase === "train" ? easeInOut(clamp01(tt / TRAIN)) : (phase === "pre" || (phase === "scatter" && next === "train")) ? 0 : 1;
    const yawT = -0.8 * (1 - prog), pitchT = 0.38 * (1 - prog);
    const kk = Math.min(1, dt * 2.5);
    yaw += (yawT - yaw) * kk; pitch += (pitchT - pitch) * kk;
    sx += (mx - sx) * 0.05; sy += (my - sy) * 0.05;
    const sway = reduce ? 0 : 0.32 * Math.sin(0.25 * clock);
    group.rotation.y = yaw + sway * prog + sx * 0.3 + dragYaw;
    group.rotation.x = pitch + sy * 0.15 + dragPitch;
    composer.render();
  }
  // warm up before the clock starts: compile every shader and draw once, so the first visible frames do not stall
  for (let i = 0; i < N; i++) { noisePose(i, 0, curP[i], curQ[i]); m4.compose(curP[i], curQ[i], sc); mesh.setMatrixAt(i, m4); }
  renderer.compile(scene, camera); composer.render(); composer.render();
  hero.classList.add("webgl-ready");
  requestAnimationFrame(() => requestAnimationFrame(frame));
  window.__heroState = () => ({ phase, clock: +clock.toFixed(2), N });
}
