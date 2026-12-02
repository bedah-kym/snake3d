// Snake Party 3D — eat to grow, cut off your friends, be the biggest snake when time runs out.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Net } from './net.js';
import QRCode from 'qrcode';
import './style.css';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const flashEl = $('flash');
const hudLen = $('hudLen');
const hudKills = $('hudKills');
const hudRank = $('hudRank');
const hudBest = $('hudBest');
const timerEl = $('timer');
const boardEl = $('board');
const feedEl = $('feed');
const bannerEl = $('banner');
const overlay = $('overlay');
const overlayTitle = $('overlayTitle');
const overlayText = $('overlayText');
const howto = $('howto');
const nameInput = $('nameInput');
const menuBtns = $('menuBtns');
const joinBtns = $('joinBtns');
const resultsEl = $('results');
const startBtn = $('start');
const roomLine = $('roomLine');
const hostPanel = $('hostPanel');
const hostRoomEl = $('hostRoom');
const hostPlayersEl = $('hostPlayers');
const beginBtn = $('beginBtn');
const qrPanel = $('qrPanel');
const qrCanvas = $('qrCanvas');
const qrUrl = $('qrUrl');
const touchpad = $('touchpad');
const boostBtn = $('boostBtn');
const IS_TOUCH = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

const MAX_PARTICLES = 900;
// --- Renderer ---
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#0a0c10');
scene.fog = new THREE.Fog('#0a0c10', 13, 32);

const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
const BASE_FOV = 50;

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.9, 0.5, 0.65);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const hemi = new THREE.HemisphereLight('#b9c8ff', '#201a14', 0.7);
scene.add(hemi);

const sun = new THREE.DirectionalLight('#fff4e0', 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 80;
sun.shadow.camera.left = -30;
sun.shadow.camera.right = 30;
sun.shadow.camera.top = 30;
sun.shadow.camera.bottom = -30;
scene.add(sun);
scene.add(sun.target);

// --- Sky, sun, clouds, weather (procedural, no extra deps) ---
function makeRadialTexture(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, inner); g.addColorStop(1, outer);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
function makeSkyTexture() {
  const c = document.createElement('canvas'); c.width = 16; c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#1b2733');
  g.addColorStop(0.55, '#33424f');
  g.addColorStop(1, '#5a6773');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 16, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function makeCloudTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const ctx = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const x = 30 + Math.random() * 68, y = 40 + Math.random() * 48, r = 10 + Math.random() * 26;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.85)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  return new THREE.CanvasTexture(c);
}

scene.background = makeSkyTexture();
scene.fog.color.set('#3c4855');

const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({
  map: makeRadialTexture('rgba(255,246,210,1)', 'rgba(255,220,140,0)'),
  color: 0xfff3c4, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
}));
sunSprite.scale.set(26, 26, 1);
sunSprite.frustumCulled = false;
scene.add(sunSprite);

const cloudTex = makeCloudTexture();
const clouds = [];
for (let i = 0; i < 16; i++) {
  const mat = new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.4 + Math.random() * 0.35, depthWrite: false, color: 0xdfe7ee });
  const s = new THREE.Sprite(mat);
  s.userData = { ox: (Math.random() - 0.5) * 150, oz: (Math.random() - 0.5) * 150, y: 30 + Math.random() * 20, sp: 1.5 + Math.random() * 2 };
  s.scale.set(24 + Math.random() * 26, 10 + Math.random() * 8, 1);
  s.frustumCulled = false;
  scene.add(s);
  clouds.push(s);
}

const RAIN_N = 700;
const rainGeo = new THREE.BufferGeometry();
const rainPos = new Float32Array(RAIN_N * 2 * 3);
const rainOff = new Float32Array(RAIN_N * 3);
for (let i = 0; i < RAIN_N; i++) {
  rainOff[i * 3] = (Math.random() - 0.5) * 52;
  rainOff[i * 3 + 1] = Math.random() * 40;
  rainOff[i * 3 + 2] = (Math.random() - 0.5) * 52;
}
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3).setUsage(THREE.DynamicDrawUsage));
const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xaebccb, transparent: true, opacity: 0.5 }));
rain.frustumCulled = false;
scene.add(rain);

const weather = { state: 'rain', t: 0, dur: 22, lightning: 0, nextLightning: 5 };
function nextWeather() {
  const r = Math.random();
  weather.state = r < 0.55 ? 'rain' : (r < 0.82 ? 'storm' : 'clear');
  weather.dur = weather.state === 'storm' ? 14 : (weather.state === 'clear' ? 16 : 22);
  weather.t = 0;
}
function updateWeather(dt, now) {
  weather.t += dt;
  if (weather.t > weather.dur) nextWeather();
  const cp = camera.position;
  sunSprite.position.set(cp.x + 18, cp.y + 22, cp.z - 55);
  for (const s of clouds) {
    s.userData.ox += s.userData.sp * dt;
    if (s.userData.ox > 75) s.userData.ox -= 150;
    s.position.set(cp.x + s.userData.ox, s.userData.y, cp.z + s.userData.oz);
  }
  const raining = weather.state === 'rain' || weather.state === 'storm';
  rain.visible = raining;
  if (raining) {
    const fall = weather.state === 'storm' ? 60 : 40;
    for (let i = 0; i < RAIN_N; i++) {
      rainOff[i * 3 + 1] -= fall * dt;
      if (rainOff[i * 3 + 1] < 0) rainOff[i * 3 + 1] += 40;
      const wx = cp.x + rainOff[i * 3];
      const wy = cp.y + rainOff[i * 3 + 1] - 16;
      const wz = cp.z + rainOff[i * 3 + 2];
      const b = i * 6;
      rainPos[b] = wx; rainPos[b + 1] = wy; rainPos[b + 2] = wz;
      rainPos[b + 3] = wx - 0.3; rainPos[b + 4] = wy - 1.5; rainPos[b + 5] = wz - 0.1;
    }
    rainGeo.attributes.position.needsUpdate = true;
  }
  if (weather.state === 'storm') {
    weather.nextLightning -= dt;
    if (weather.nextLightning <= 0) { weather.lightning = 1; weather.nextLightning = 3 + Math.random() * 4; }
  }
  weather.lightning = Math.max(0, weather.lightning - dt * 3);
  if (flashEl) flashEl.style.opacity = (weather.lightning * 0.55).toFixed(3);
}

// --- Deterministic hash + noise ---
function hash2(ix, iy) {
  let h = (ix * 374761393) ^ (iy * 668265263);
  h = (h ^ (h >> 13)) * 1274126177;
  h = h ^ (h >> 16);
  return (h >>> 0) / 4294967295;
}
function lerp(a, b, t) { return a + (b - a) * t; }
function valueNoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
}
function fbm(x, y, oct) {
  let v = 0, amp = 0.5, f = 1, tot = 0;
  for (let i = 0; i < oct; i++) { v += valueNoise(x * f, y * f) * amp; tot += amp; amp *= 0.5; f *= 2; }
  return v / tot;
}

// --- Procedural textures ---
function makeNoiseTexture(base, spots, size = 256, density = 4000) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < density; i++) {
    ctx.fillStyle = spots[Math.floor(Math.random() * spots.length)];
    ctx.globalAlpha = 0.08 + Math.random() * 0.14;
    const s = 1 + Math.random() * 3;
    ctx.fillRect(Math.random() * size, Math.random() * size, s, s);
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 1);
  return tex;
}

const grassTex = makeNoiseTexture('#3f7a30', ['#4f9a3a', '#2e5f24', '#5cae46', '#6fbf52']);
const sandTex = makeNoiseTexture('#c2b280', ['#d3c48f', '#a89968', '#e0d19c']);
const waterTex = makeNoiseTexture('#2a5f7a', ['#34789a', '#1f4c63', '#3d87ad']);

function makeScaleTexture(base, accent, bump = false) {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  const cols = 4, rows = 4;
  const cw = size / cols, ch = size / rows;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const cx = x * cw + cw / 2 + (y % 2 ? cw / 2 : 0);
      const cy = y * ch + ch / 2;
      const r = cw * 0.55;
      const grad = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r);
      if (bump) {
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.7, '#8a8a8a');
        grad.addColorStop(1, '#3a3a3a');
      } else {
        grad.addColorStop(0, accent);
        grad.addColorStop(0.75, base);
        grad.addColorStop(1, '#0d2b18');
      }
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function makeCircleTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
// --- Particles ---
const particlePos = new Float32Array(MAX_PARTICLES * 3);
const particleCol = new Float32Array(MAX_PARTICLES * 3);
const particleVel = new Float32Array(MAX_PARTICLES * 3);
const particleBase = new Float32Array(MAX_PARTICLES * 3);
const particleLife = new Float32Array(MAX_PARTICLES);
const particleMax = new Float32Array(MAX_PARTICLES);
let particleCursor = 0;

const particleGeo = new THREE.BufferGeometry();
particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePos, 3).setUsage(THREE.DynamicDrawUsage));
particleGeo.setAttribute('color', new THREE.BufferAttribute(particleCol, 3).setUsage(THREE.DynamicDrawUsage));
const particleMat = new THREE.PointsMaterial({
  size: 0.24, map: makeCircleTexture(), vertexColors: true, transparent: true,
  blending: THREE.AdditiveBlending, depthWrite: false
});
const particles = new THREE.Points(particleGeo, particleMat);
particles.frustumCulled = false;
scene.add(particles);

function spawnBurst(pos, hex, count, speed, life) {
  const c = new THREE.Color(hex);
  for (let k = 0; k < count; k++) {
    const idx = particleCursor++ % MAX_PARTICLES;
    particlePos[idx * 3] = pos.x;
    particlePos[idx * 3 + 1] = pos.y;
    particlePos[idx * 3 + 2] = pos.z;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.random() * Math.PI * 0.5;
    const s = speed * (0.4 + Math.random() * 0.6);
    particleVel[idx * 3] = Math.cos(theta) * Math.cos(phi) * s;
    particleVel[idx * 3 + 1] = Math.sin(phi) * s + 1.2;
    particleVel[idx * 3 + 2] = Math.sin(theta) * Math.cos(phi) * s;
    particleBase[idx * 3] = c.r; particleBase[idx * 3 + 1] = c.g; particleBase[idx * 3 + 2] = c.b;
    particleLife[idx] = life * (0.6 + Math.random() * 0.4);
    particleMax[idx] = particleLife[idx];
  }
}
function updateParticles(gdt) {
  for (let i = 0; i < MAX_PARTICLES; i++) {
    if (particleLife[i] <= 0) continue;
    particleLife[i] -= gdt;
    if (particleLife[i] <= 0) { particleCol[i * 3] = particleCol[i * 3 + 1] = particleCol[i * 3 + 2] = 0; continue; }
    particleVel[i * 3 + 1] -= 9.8 * gdt;
    particlePos[i * 3] += particleVel[i * 3] * gdt;
    particlePos[i * 3 + 1] += particleVel[i * 3 + 1] * gdt;
    particlePos[i * 3 + 2] += particleVel[i * 3 + 2] * gdt;
    const f = particleLife[i] / particleMax[i];
    particleCol[i * 3] = particleBase[i * 3] * f;
    particleCol[i * 3 + 1] = particleBase[i * 3 + 1] * f;
    particleCol[i * 3 + 2] = particleBase[i * 3 + 2] * f;
  }
  particleGeo.attributes.position.needsUpdate = true;
  particleGeo.attributes.color.needsUpdate = true;
}

// --- Audio ---
let audioCtx = null;
function ensureAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') audioCtx.resume();
}
function blip({ freq, endFreq, dur, type = 'sine', vol = 0.15, delay = 0 }) {
  if (!audioCtx) return;
  const t = audioCtx.currentTime + delay;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(vol, t + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(audioCtx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.03);
}
const soundEat = () => blip({ freq: 440, endFreq: 920, dur: 0.12, type: 'square', vol: 0.1 });

scene.fog = new THREE.Fog('#3c4855', 26, 62);

const soundTurn = () => blip({ freq: 520, dur: 0.03, type: 'square', vol: 0.025 });
const soundTick = () => blip({ freq: 660, dur: 0.12, type: 'triangle', vol: 0.12 });
const soundGo = () => blip({ freq: 990, endFreq: 1320, dur: 0.25, type: 'triangle', vol: 0.14 });
const soundDie = () => blip({ freq: 320, endFreq: 55, dur: 0.7, type: 'sawtooth', vol: 0.18 });
const soundKill = () => {
  blip({ freq: 523, dur: 0.08, type: 'triangle', vol: 0.12 });
  blip({ freq: 784, endFreq: 1046, dur: 0.16, type: 'triangle', vol: 0.13, delay: 0.08 });
};
const soundGold = () => [784, 988, 1175, 1568].forEach((f, i) => blip({ freq: f, dur: 0.12, type: 'square', vol: 0.08, delay: i * 0.05 }));
const soundWin = () => [523, 659, 784, 1046].forEach((f, i) => blip({ freq: f, dur: 0.22, type: 'triangle', vol: 0.13, delay: i * 0.12 }));

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------
const A = 18;                 // arena half-size: cells -A..A
const STEP = 0.13;            // seconds per cell
const BOOST_STEP = 0.075;     // seconds per cell while boosting
const BOOST_BURN = 0.4;       // boosting costs one segment this often
const MIN_BOOST_LEN = 6;
const START_LEN = 4;
const RESPAWN = 2.5;
const SHIELD = 1.6;           // spawn protection (ghost through snakes)
const ROUND_TIME = 120;
const COUNTDOWN = 3;
const SEG_CAP = 600;
const PALETTE = [0x4dff88, 0x4dd0ff, 0xffb347, 0xff5ca8, 0xc77dff, 0xffe14d, 0xff6a4d, 0x7dffef];
const FRUIT_COLOR = 0xff5c3a;
const BOT_NAMES = ['Viper', 'Noodle', 'Slinky', 'Mamba', 'Zigzag', 'Pretzel', 'Wiggles', 'Sir Hiss'];
const DIRS = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }];
const key = (x, y) => x + ',' + y;
let arenaA = A;              // current playable half-size (shrinks at the end of a round)
const SHRINK_AT = 30;         // seconds left when the walls start closing in
const SHRINK_TO = 8;          // final half-size
const GOLD_EVERY = 14;        // seconds between golden fruit
const GOLD_VALUE = 5;
const inArena = (x, y) => Math.abs(x) <= arenaA && Math.abs(y) <= arenaA;
const edgeDist = (x, y) => arenaA - Math.max(Math.abs(x), Math.abs(y));
const hex = (c) => '#' + c.toString(16).padStart(6, '0');

// ---------------------------------------------------------------------------
// World: checkerboard arena, glowing walls, scenery outside
// ---------------------------------------------------------------------------
const OUT = 18;
const SPAN = A + OUT;
const CELLS = (2 * SPAN + 1) ** 2;
const FLAT_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
const ONE = new THREE.Vector3(1, 1, 1);
const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

function buildWorld() {
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  const ground = new THREE.InstancedMesh(planeGeo, new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1 }), CELLS);
  const water = new THREE.InstancedMesh(planeGeo, new THREE.MeshStandardMaterial({ map: waterTex, roughness: 0.3, metalness: 0.2, emissive: '#0a2a3a', emissiveIntensity: 0.25 }), CELLS);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.14, 0.9, 6), new THREE.MeshStandardMaterial({ color: '#6b4a2b', roughness: 0.9 }), 2000);
  const canopies = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.55, 0), new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true }), 2000);
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.35, 0), new THREE.MeshStandardMaterial({ color: '#8a8f96', roughness: 0.9, flatShading: true }), 1000);
  let g = 0, w = 0, t = 0, r = 0;
  for (let y = -SPAN; y <= SPAN; y++) {
    for (let x = -SPAN; x <= SPAN; x++) {
      const m = fbm(x * 0.07, y * 0.07, 4);
      const e = fbm(x * 0.12 + 137, y * 0.12 + 137, 3);
      const edge = Math.max(Math.abs(x), Math.abs(y)) - A; // >0 outside the arena
      _p.set(x, 0, y);
      _m.compose(_p, FLAT_Q, ONE);
      if (edge <= 0) {
        // Arena floor: soft checkerboard so the grid is readable.
        const chk = (x + y) & 1 ? 0.9 : 1.0;
        _c.setRGB(0.42 * chk, 0.78 * chk, 0.36 * chk).multiplyScalar(0.85 + e * 0.25);
        ground.setMatrixAt(g, _m); ground.setColorAt(g, _c); g++;
        continue;
      }
      if (m > 0.7 && edge > 3) {
        water.setMatrixAt(w, _m); water.setColorAt(w, _c.setRGB(0.75 + e * 0.2, 0.85, 1)); w++;
        continue;
      }
      _c.setRGB(0.3, 0.5, 0.22).multiplyScalar(0.7 + e * 0.4);
      ground.setMatrixAt(g, _m); ground.setColorAt(g, _c); g++;
      if (edge < 2) continue;
      const h = hash2(x * 3 + 11, y * 3 + 7);
      if (h < 0.16 && t < 2000) {
        const jx = hash2(x * 13, y * 13) - 0.5, jz = hash2(x * 31, y * 31) - 0.5, sc = 0.8 + hash2(x * 5, y * 5) * 0.8;
        _p.set(x + jx, 0.45, y + jz); _m.compose(_p, _q.identity(), ONE); trunks.setMatrixAt(t, _m);
        _p.set(x + jx, 1.35, y + jz); _s.setScalar(sc); _m.compose(_p, _q.identity(), _s); canopies.setMatrixAt(t, _m);
        canopies.setColorAt(t, _c.setRGB(0.18 + hash2(x * 7, y * 7) * 0.15, 0.4 + hash2(x * 11, y * 11) * 0.3, 0.12));
        t++;
      } else if (h > 0.95 && r < 1000) {
        _p.set(x, 0.18, y); _q.setFromEuler(new THREE.Euler(0, h * 40, 0)); _s.setScalar(0.6 + hash2(x * 3, y * 3) * 0.8);
        _m.compose(_p, _q, _s); rocks.setMatrixAt(r++, _m);
      }
    }
  }
  ground.count = g; water.count = w; trunks.count = canopies.count = t; rocks.count = r;
  for (const mesh of [ground, water, trunks, canopies, rocks]) {
    mesh.receiveShadow = true;
    mesh.castShadow = mesh === trunks || mesh === canopies || mesh === rocks;
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
}
buildWorld();

// Glowing walls that can close in, plus a red danger zone behind them.
const wallMat = new THREE.MeshStandardMaterial({ color: 0x2b3442, emissive: 0x2aa8ff, emissiveIntensity: 0.35, roughness: 0.4 });
const walls = [0, 1, 2, 3].map(() => {
  const w = new THREE.Mesh(new THREE.BoxGeometry(1, 0.55, 1), wallMat);
  w.castShadow = w.receiveShadow = true;
  scene.add(w);
  return w;
});
const dangerMat = new THREE.MeshBasicMaterial({ color: 0xff2a3a, transparent: true, opacity: 0.32, depthWrite: false });
const danger = [0, 1, 2, 3].map(() => {
  const d = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), dangerMat);
  d.rotation.x = -Math.PI / 2;
  d.position.y = 0.03;
  scene.add(d);
  return d;
});
function placeWalls(a) {
  const len = 2 * a + 3;
  const spec = [[0, -a - 1, len, 1], [0, a + 1, len, 1], [-a - 1, 0, 1, len], [a + 1, 0, 1, len]];
  spec.forEach(([x, z, sx, sz], i) => { walls[i].position.set(x, 0.27, z); walls[i].scale.set(sx, 1, sz); });
  // danger strips cover the ring between the wall and the original edge
  const gap = A - a;
  danger.forEach(d => { d.visible = gap > 0; });
  if (gap > 0) {
    const outer = 2 * A + 1, mid = a + 1 + gap / 2;
    danger[0].position.set(0, 0.03, -mid); danger[0].scale.set(outer, gap, 1);
    danger[1].position.set(0, 0.03, mid); danger[1].scale.set(outer, gap, 1);
    danger[2].position.set(-mid, 0.03, 0); danger[2].scale.set(gap, 2 * a + 1, 1);
    danger[3].position.set(mid, 0.03, 0); danger[3].scale.set(gap, 2 * a + 1, 1);
  }
  wallMat.emissive.set(gap > 0 ? 0xff3a2a : 0x2aa8ff);
  wallMat.emissiveIntensity = gap > 0 ? 0.8 : 0.35;
}
placeWalls(A);

// ---------------------------------------------------------------------------
// Snake visuals (shared by host and clients)
// ---------------------------------------------------------------------------
const scaleMap = makeScaleTexture('#c8c8c8', '#ffffff');
const scaleBump = makeScaleTexture('#000000', '#999999', true);
const segGeo = new THREE.BoxGeometry(0.84, 0.84, 0.84);
const headGeo = new THREE.BoxGeometry(0.98, 0.9, 0.98);
const eyeWhiteGeo = new THREE.SphereGeometry(0.13, 16, 16);
const pupilGeo = new THREE.SphereGeometry(0.06, 12, 12);
const eyeWhiteMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
const pupilMat = new THREE.MeshBasicMaterial({ color: '#111111' });

function makeNameSprite(name, color) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(0,0,0,0.8)';
  ctx.strokeText(name, 128, 32);
  ctx.fillStyle = hex(color);
  ctx.fillText(name, 128, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true, toneMapped: false }));
  sp.scale.set(2.6, 0.65, 1);
  sp.renderOrder = 20;
  return sp;
}

function makeVisual(name, color) {
  const mat = new THREE.MeshStandardMaterial({ color, map: scaleMap, bumpMap: scaleBump, bumpScale: 0.04, roughness: 0.45, metalness: 0.1, emissive: color, emissiveIntensity: 0.06 });
  const headMat = mat.clone();
  headMat.emissiveIntensity = 0.25;
  const body = new THREE.InstancedMesh(segGeo, mat, SEG_CAP);
  body.castShadow = true;
  body.frustumCulled = false;
  body.count = 0;
  const head = new THREE.Mesh(headGeo, headMat);
  head.castShadow = true;
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(eyeWhiteGeo, eyeWhiteMat);
    eye.position.set(side * 0.22, 0.18, 0.47);
    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    pupil.position.set(side * 0.22, 0.18, 0.58);
    head.add(eye, pupil);
  }
  const tag = makeNameSprite(name, color);
  scene.add(body, head, tag);
  return { mat, headMat, body, head, tag, rot: 0 };
}
function disposeVisual(v) {
  scene.remove(v.body, v.head, v.tag);
  v.body.dispose();
  v.tag.material.map.dispose();
}

// points: [{x,z}] head first. Renders a tapered body, head and name tag.
function drawSnake(s, points, now, dt) {
  const v = s.vis;
  const n = points.length;
  const show = s.alive && n > 0;
  const blink = s.shield && Math.sin(now * 30) > 0;
  v.head.visible = v.tag.visible = show && !blink;
  if (!show || blink) { v.body.count = 0; return; }
  const boosting = s.boostOn;
  for (let i = 1; i < n && i < SEG_CAP; i++) {
    const f = i / Math.max(1, n - 1);
    const sc = 1 - 0.38 * Math.pow(f, 1.4);
    const bob = Math.sin(now * 6 - i * 0.6) * 0.04;
    _p.set(points[i].x, 0.42 * sc + 0.08 + bob, points[i].z);
    _s.setScalar(sc);
    _m.compose(_p, _q.identity(), _s);
    v.body.setMatrixAt(i - 1, _m);
  }
  v.body.count = Math.max(0, Math.min(n, SEG_CAP) - 1);
  v.body.instanceMatrix.needsUpdate = true;
  const h = points[0];
  v.head.position.set(h.x, 0.5, h.z);
  const target = Math.atan2(s.dir.x, s.dir.y);
  let diff = target - v.rot;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  v.rot += diff * (1 - Math.exp(-dt * 20));
  v.head.rotation.y = v.rot;
  v.tag.position.set(h.x, 1.55, h.z);
  const glow = boosting ? 0.6 + Math.sin(now * 25) * 0.2 : 0.06;
  v.mat.emissiveIntensity += (glow - v.mat.emissiveIntensity) * (1 - Math.exp(-dt * 12));
  if (boosting && Math.random() < 0.5 && n > 1) {
    const t = points[n - 1];
    spawnBurst(new THREE.Vector3(t.x, 0.4, t.z), s.color, 1, 1.5, 0.4);
  }
}

// ---------------------------------------------------------------------------
// Food (one instanced mesh for everything)
// ---------------------------------------------------------------------------
const FOOD_CAP = 900;
const food = new Map(); // key -> { x, y, c (palette idx or -1), born }
const foodMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.26, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), FOOD_CAP);
foodMesh.frustumCulled = false;
scene.add(foodMesh);
function foodColor(c) { return c === -2 ? 0xffd23a : c < 0 ? FRUIT_COLOR : PALETTE[c % PALETTE.length]; }
function drawFood(now) {
  let i = 0;
  for (const f of food.values()) {
    if (i >= FOOD_CAP) break;
    const fruit = f.c < 0;
    const gold = f.c === -2;
    const age = Math.min(1, (now - (f.born || 0)) * 4);
    const sc = (gold ? 2.1 + Math.sin(now * 6) * 0.2 : fruit ? 1.35 : 0.95) * (0.3 + 0.7 * age);
    _p.set(f.x, 0.35 + Math.sin(now * 3 + f.x * 1.7 + f.y) * 0.08, f.y);
    _q.setFromEuler(new THREE.Euler(now + f.x, now * (gold ? 4 : 1.3) + f.y, 0));
    _s.setScalar(sc);
    _m.compose(_p, _q, _s);
    foodMesh.setMatrixAt(i, _m);
    foodMesh.setColorAt(i, _c.set(foodColor(f.c)).multiplyScalar(gold ? 2.2 : fruit ? 1.6 : 1.3));
    i++;
  }
  foodMesh.count = i;
  foodMesh.instanceMatrix.needsUpdate = true;
  if (foodMesh.instanceColor) foodMesh.instanceColor.needsUpdate = true;
}

// ---------------------------------------------------------------------------
// Game state (host-authoritative; local play is a host without a network)
// ---------------------------------------------------------------------------
const net = new Net();
let mode = 'menu';            // 'menu' | 'local' | 'host' | 'client'
let phase = 'menu';           // 'menu' | 'lobby' | 'countdown' | 'playing' | 'over'
let myId = 'host';
let roomCode = '';
let gameTime = 0;
let timeLeft = ROUND_TIME;
let countdownEnd = 0;
let paused = false;
let shake = 0;
let lastCount = -1;
let results = null;
let feed = [];                // { seq, text, color }
let feedSeq = 0;
let lastFeedSeen = 0;
let lastNetSend = 0;
let boostHeld = false;
function readStore(k) { try { return localStorage.getItem(k); } catch { return null; } }
let bestLen = Number(readStore('snakePartyBest') || 0);
const snakes = new Map();     // id -> snake
const clock = new THREE.Clock();
let myName = (readStore('snakePartyName') || '').slice(0, 14);
nameInput.value = myName;

function makeSnake(id, name, ci, bot) {
  const color = PALETTE[ci % PALETTE.length];
  const s = {
    id, name, ci, color, bot,
    cells: [], prev: [], disp: [], dir: { x: 1, y: 0 }, queue: [],
    alive: false, respawnAt: 0, shieldUntil: 0, shield: false,
    boost: false, boostOn: false, burnAcc: 0, stepAcc: 0, grow: 0,
    kills: 0, peak: 0, target: null, deaths: 0, golds: 0, bigCut: 0,
    persona: bot ? (BOT_PERSONA[name] || 'greedy') : null,
    vis: makeVisual(name, color)
  };
  snakes.set(id, s);
  return s;
}
function removeSnake(id) {
  const s = snakes.get(id);
  if (!s) return;
  disposeVisual(s.vis);
  snakes.delete(id);
}
function clearSnakes() { for (const id of [...snakes.keys()]) removeSnake(id); }
function freeColor() {
  const used = new Set([...snakes.values()].map(s => s.ci));
  for (let i = 0; i < PALETTE.length; i++) if (!used.has(i)) return i;
  return Math.floor(Math.random() * PALETTE.length);
}
function me() { return snakes.get(myId); }

// --- Occupancy ---
let occ = new Map();
let occDirty = true;
function buildOcc() {
  occ = new Map();
  for (const s of snakes.values()) {
    if (!s.alive || s.shield) continue;
    for (let i = 0; i < s.cells.length; i++) occ.set(key(s.cells[i].x, s.cells[i].y), { s, i });
  }
  occDirty = false;
}
function blocked(x, y, self) {
  if (!inArena(x, y)) return true;
  const o = occ.get(key(x, y));
  if (!o) return false;
  // a tail that is about to move away is safe to follow
  if (o.i === o.s.cells.length - 1 && o.s.grow === 0) return false;
  return true;
}

function spawnSnake(s) {
  if (occDirty) buildOcc();
  let best = null;
  for (let tries = 0; tries < 200; tries++) {
    const d = DIRS[Math.floor(Math.random() * 4)];
    const r = Math.max(2, arenaA - 5);
    const x = Math.floor((Math.random() * 2 - 1) * r);
    const y = Math.floor((Math.random() * 2 - 1) * r);
    let ok = true;
    for (let k = -START_LEN; k <= 5 && ok; k++) if (occ.has(key(x + d.x * k, y + d.y * k))) ok = false;
    if (!ok) continue;
    let near = Infinity;
    for (const o of snakes.values()) if (o !== s && o.alive && o.cells.length) near = Math.min(near, Math.abs(o.cells[0].x - x) + Math.abs(o.cells[0].y - y));
    if (!best || near > best.near) best = { x, y, d, near };
    if (near > 8) break;
  }
  if (!best) { s.alive = false; s.respawnAt = gameTime + 0.5; return; } // no room yet: try again shortly
  const { x, y, d } = best;
  s.cells = [];
  for (let k = 0; k < START_LEN; k++) s.cells.push({ x: x - d.x * k, y: y - d.y * k });
  s.prev = s.cells.map(c => ({ ...c }));
  s.disp = s.cells.map(c => ({ x: c.x, z: c.y }));
  s.dir = { ...d };
  s.vis.rot = Math.atan2(d.x, d.y);
  s.queue = [];
  s.alive = true;
  s.grow = 0;
  s.stepAcc = 0;
  s.burnAcc = 0;
  s.shieldUntil = gameTime + SHIELD;
  s.shield = true;
  s.peak = Math.max(s.peak, s.cells.length);
  occDirty = true;
}

function pushTurn(s, d) {
  if (!s || !s.alive) return;
  const last = s.queue.length ? s.queue[s.queue.length - 1] : s.dir;
  if ((d.x === last.x && d.y === last.y) || (d.x === -last.x && d.y === -last.y)) return;
  if (s.queue.length < 3) s.queue.push(d);
}

function addFood(x, y, c) {
  if (!inArena(x, y)) return;
  const k = key(x, y);
  if (food.has(k)) return;
  food.set(k, { x, y, c, born: clock.elapsedTime });
}
function refillFood() {
  let fruit = 0;
  for (const f of food.values()) if (f.c === -1) fruit++;
  const want = 18 + snakes.size * 3;
  if (occDirty) buildOcc();
  for (let guard = 0; fruit < want && guard < 60; guard++) {
    const x = Math.floor((Math.random() * 2 - 1) * (arenaA + 0.99));
    const y = Math.floor((Math.random() * 2 - 1) * (arenaA + 0.99));
    if (!inArena(x, y) || occ.has(key(x, y)) || food.has(key(x, y))) continue;
    addFood(x, y, -1);
    fruit++;
  }
}

function pushFeed(text, color, extra) {
  if (mode === 'menu') return; // attract mode stays quiet
  const e = { seq: ++feedSeq, text, color, ...(extra || {}) };
  feed.push(e);
  if (feed.length > 6) feed.shift();
  if (mode !== 'client') reactToFeed(e);
}

const deathLog = { wall: 0, shrink: 0, self: 0, head: 0, cut: 0, gold: 0 };
function killSnake(s, killer, cause) {
  if (!s.alive) return;
  if (s.bot) deathLog[killer && killer !== s && cause !== 'head' ? 'cut' : arenaA < A && cause === 'wall' ? 'shrink' : cause]++;
  s.alive = false;
  s.respawnAt = gameTime + RESPAWN;
  // Drop most of the body as food in the snake's colour.
  for (let i = 0; i < s.cells.length; i++) if (i % 2 === 0 || i < 4) addFood(s.cells[i].x, s.cells[i].y, s.ci);
  const h = s.cells[0];
  if (h) spawnBurst(new THREE.Vector3(h.x, 0.6, h.y), s.color, 70, 7, 1);
  s.deaths++;
  const lost = s.cells.length;
  if (killer && killer !== s) {
    killer.kills++;
    killer.bigCut = Math.max(killer.bigCut, lost);
    // Rivalries last the whole session: who keeps getting whom, and revenge.
    const pair = killer.id + '>' + s.id;
    rivals.set(pair, (rivals.get(pair) || 0) + 1);
    const revenge = lastKiller.get(killer.id) === s.id;
    if (revenge) lastKiller.delete(killer.id);
    lastKiller.set(s.id, killer.id);
    pushFeed(`${revenge ? 'REVENGE! ' : ''}${killer.name} cut off ${s.name} (${lost})`, killer.color,
      { killer: killer.id, killerName: killer.name, victim: s.id, victimName: s.name, n: rivals.get(pair), revenge, lost });
  } else {
    pushFeed(`${s.name} ${cause === 'wall' ? 'hit the wall' : cause === 'head' ? 'bumped heads' : 'bit itself'}`, s.color,
      { victim: s.id, cause });
  }
  s.cells = [];
  s.prev = [];
  s.queue = [];
  occDirty = true;
}

// Personal moments, driven by feed events so host and clients share one path.
const rivals = new Map();       // 'killerId>victimId' -> count (this session)
const lastKiller = new Map();   // victimId -> who last cut them off
let lastReacted = 0;
function reactToFeed(e) {
  if (!e || e.seq <= lastReacted) return;
  lastReacted = e.seq;
  if (e.victim === myId) {
    soundDie();
    shake = 0.6;
    if (e.killer) {
      showBanner(e.n >= 2 ? `${e.killerName} got you ×${e.n} — revenge?` : `Cut off by ${e.killerName}!`, 'bad');
    } else {
      showBanner(e.cause === 'wall' ? 'You hit the wall!' : e.cause === 'head' ? 'Head-on!' : 'Ouch!', 'bad');
    }
  } else if (e.killer === myId) {
    if (e.revenge) { soundWin(); shake = 0.3; showBanner(`REVENGE on ${e.victimName}!`, 'good'); }
    else { soundKill(); showBanner(e.lost >= 20 ? `Huge cut-off! ${e.victimName} (${e.lost})` : `You cut off ${e.victimName}!`, 'good'); }
  }
}

function stepSnake(s) {
  if (s.bot) botThink(s);
  if (s.queue.length) {
    const d = s.queue.shift();
    if (!(d.x === -s.dir.x && d.y === -s.dir.y)) s.dir = d;
  }
  const h = s.cells[0];
  const nh = { x: h.x + s.dir.x, y: h.y + s.dir.y };
  s.prev = s.cells.map(c => ({ ...c }));
  if (!inArena(nh.x, nh.y)) { killSnake(s, null, 'wall'); return; }
  if (!s.shield) {
    const o = occ.get(key(nh.x, nh.y));
    const movingTail = o && o.i === o.s.cells.length - 1 && o.s.grow === 0;
    if (o && !movingTail) {
      if (o.i === 0 && o.s !== s) { killSnake(o.s, s, 'head'); killSnake(s, o.s, 'head'); return; }
      killSnake(s, o.s === s ? null : o.s, 'self');
      return;
    }
  }
  s.cells.unshift(nh);
  if (s.grow > 0) s.grow--; else s.cells.pop();
  const k = key(nh.x, nh.y);
  const f = food.get(k);
  if (f) {
    food.delete(k);
    const gold = f.c === -2;
    s.grow += gold ? GOLD_VALUE : 1;
    spawnBurst(new THREE.Vector3(nh.x, 0.5, nh.y), foodColor(f.c), gold ? 60 : 8, gold ? 6 : 2.5, gold ? 0.9 : 0.35);
    if (gold) { deathLog.gold++; s.golds++; }
    if (gold) pushFeed(`${s.name} grabbed the golden fruit (+${GOLD_VALUE})`, 0xffd23a);
    if (s.id === myId && mode !== 'client') { if (gold) { soundGold(); showBanner('+' + GOLD_VALUE + '!', 'good'); } else soundEat(); }
  }
  s.peak = Math.max(s.peak, s.cells.length + s.grow);
  occDirty = true;
}

// Boosting burns your own length into a trail of food.
function burn(s) {
  if (s.grow > 0) { s.grow--; return; }
  if (s.cells.length <= MIN_BOOST_LEN) return;
  const t = s.cells.pop();
  s.prev.pop();
  addFood(t.x, t.y, s.ci);
  occDirty = true;
}

// --- Bots ---------------------------------------------------------------
// Each bot has a personality (what it wants) and the difficulty sets how well
// it plays: how often it rethinks, how far it reads danger, how well it boosts.
const PERSONAS = {
  greedy: { label: 'greedy', food: 1.4, drops: 1.2, hunt: 0.15, caution: 0.8 },
  hunter: { label: 'hunter', food: 0.9, drops: 1.0, hunt: 1.0, caution: 0.9 },
  cautious: { label: 'cautious', food: 1.0, drops: 0.9, hunt: 0.05, caution: 1.8 },
  scavenger: { label: 'scavenger', food: 0.8, drops: 2.6, hunt: 0.35, caution: 1.0 }
};
const BOT_PERSONA = { Viper: 'hunter', Noodle: 'greedy', Slinky: 'cautious', Mamba: 'hunter', Zigzag: 'scavenger', Pretzel: 'cautious', Wiggles: 'greedy', 'Sir Hiss': 'scavenger' };
const LEVELS = {
  easy: { rethink: 0.55, blunder: 0.03, readHeads: 0.35, aggro: 0.35, boostSkill: 0.25, noise: 2.2 },
  normal: { rethink: 0.85, blunder: 0.01, readHeads: 0.75, aggro: 0.7, boostSkill: 0.6, noise: 0.9 },
  hard: { rethink: 1, blunder: 0.002, readHeads: 1, aggro: 1, boostSkill: 1, noise: 0.35 }
};
let botLevel = readStore('snakePartyBots') || 'normal';
if (!LEVELS[botLevel]) botLevel = 'normal';

// Breadth-first count of reachable free cells, capped at `limit`.
function floodSpace(x, y, limit) {
  const seen = new Set([key(x, y)]);
  const q = [x, y];
  for (let qi = 0; qi < q.length && seen.size < limit; qi += 2) {
    const cx = q[qi], cy = q[qi + 1];
    for (const d of DIRS) {
      const nx = cx + d.x, ny = cy + d.y, k = key(nx, ny);
      if (seen.has(k) || blocked(nx, ny)) continue;
      seen.add(k);
      q.push(nx, ny);
    }
  }
  return seen.size;
}

// Cells another snake's head could enter on its next step.
function threatCells(self) {
  const t = new Map();
  for (const o of snakes.values()) {
    if (o === self || !o.alive || o.shield || !o.cells.length) continue;
    const oh = o.cells[0];
    for (const d of DIRS) {
      if (d.x === -o.dir.x && d.y === -o.dir.y) continue;
      const k = key(oh.x + d.x, oh.y + d.y);
      t.set(k, Math.max(t.get(k) || 0, d.x === o.dir.x && d.y === o.dir.y ? 1 : 0.6));
    }
  }
  return t;
}

function pickFoodTarget(s, P) {
  const h = s.cells[0];
  let best = null, bestV = -Infinity;
  for (const f of food.values()) {
    const d = Math.abs(f.x - h.x) + Math.abs(f.y - h.y);
    if (d > 26) continue;
    let v = f.c === -2 ? 7 : f.c >= 0 ? P.drops : P.food;
    // clusters (dropped bodies) are worth more
    let near = 0;
    for (const dd of DIRS) if (food.has(key(f.x + dd.x, f.y + dd.y))) near++;
    v *= 1 + near * 0.35 * P.drops;
    if (shrinking() && edgeDist(f.x, f.y) < 3) v *= 0.2;
    const score = v / (d + 2) + Math.random() * 0.02;
    if (score > bestV) { bestV = score; best = { x: f.x, y: f.y }; }
  }
  return best || { x: 0, y: 0 };
}

// Find a snake worth cutting off and the cell in front of its head to aim for.
function pickVictim(s, P, L) {
  if (Math.random() > P.hunt * L.aggro) return null;
  const h = s.cells[0];
  let best = null, bestD = Infinity;
  for (const o of snakes.values()) {
    if (o === s || !o.alive || o.shield || !o.cells.length) continue;
    const oh = o.cells[0];
    const d = Math.abs(oh.x - h.x) + Math.abs(oh.y - h.y);
    if (d > 11 || d >= bestD) continue;
    // prefer juicy targets: anything at least half our size
    if (o.cells.length * 2 < s.cells.length && o.id !== myId) continue;
    bestD = d;
    const lead = Math.max(2, Math.min(6, Math.round(d / 2)));
    best = { x: oh.x + o.dir.x * lead, y: oh.y + o.dir.y * lead, o, d };
  }
  if (best && !inArena(best.x, best.y)) return null;
  return best;
}

function botThink(s) {
  const L = LEVELS[botLevel];
  const P = PERSONAS[s.persona] || PERSONAS.greedy;
  if (occDirty) buildOcc();
  const h = s.cells[0];
  const straight = { x: h.x + s.dir.x, y: h.y + s.dir.y };
  // Slower bots only rethink some steps, as long as going straight is safe.
  if (Math.random() > L.rethink && !blocked(straight.x, straight.y) && edgeDist(straight.x, straight.y) > 1) return;

  if (!s.target || !food.has(key(s.target.x, s.target.y)) || Math.random() < 0.08) s.target = pickFoodTarget(s, P);
  const victim = pickVictim(s, P, L);
  const goal = victim || s.target;
  const threats = Math.random() < L.readHeads ? threatCells(s) : new Map();
  const len = s.cells.length + s.grow;
  const need = len + 3;
  const shrink = shrinking();

  let best = null, bestScore = -Infinity, bestSpace = 0;
  for (const d of DIRS) {
    if (d.x === -s.dir.x && d.y === -s.dir.y) continue;
    const nx = h.x + d.x, ny = h.y + d.y;
    let score;
    let space = 0;
    if (blocked(nx, ny)) score = -1e4;
    else {
      space = floodSpace(nx, ny, need * 2 + 10);
      score = -(Math.abs(goal.x - nx) + Math.abs(goal.y - ny)) * (victim ? 1.3 : 1);
      if (space < need) score -= 2000 - space * 10;       // never crawl into a dead end
      else score += Math.min(space, need * 2) * 0.02 * P.caution;
      const risk = threats.get(key(nx, ny)) || 0;
      score -= risk * 60 * P.caution;                       // don't trade heads
      const e = edgeDist(nx, ny);
      if (e < 2) score -= (2 - e) * 1.5 * P.caution;
      if (shrink && e < 4) score -= (4 - e) * 6;            // stay away from closing walls
      score += Math.random() * L.noise;
      if (d.x === s.dir.x && d.y === s.dir.y) score += 0.25;
    }
    if (score > bestScore) { bestScore = score; best = d; bestSpace = space; }
  }
  // Boxed in: follow our own tail, which is the space that opens up next.
  if (bestSpace < need && L.rethink >= 0.85 && s.cells.length > 4) {
    const tail = s.cells[s.cells.length - 1];
    let tb = null, td = Infinity;
    for (const d of DIRS) {
      if (d.x === -s.dir.x && d.y === -s.dir.y) continue;
      const nx = h.x + d.x, ny = h.y + d.y;
      if (blocked(nx, ny)) continue;
      const dist = Math.abs(tail.x - nx) + Math.abs(tail.y - ny);
      if (dist < td) { td = dist; tb = d; }
    }
    if (tb) best = tb;
  }
  if (Math.random() < L.blunder) best = DIRS[Math.floor(Math.random() * 4)];
  if (best && !(best.x === -s.dir.x && best.y === -s.dir.y)) s.queue = [best];

  // Boost to close a cut-off, or to escape a head bearing down on us.
  let wantBoost = false;
  if (victim && victim.d <= 7 && len > MIN_BOOST_LEN + 4) wantBoost = true;
  if (bestSpace >= need && threats.size) {
    for (const o of snakes.values()) {
      if (o === s || !o.alive || !o.cells.length) continue;
      const oh = o.cells[0];
      if (Math.abs(oh.x - h.x) + Math.abs(oh.y - h.y) <= 2 && len > MIN_BOOST_LEN + 2) wantBoost = true;
    }
  }
  s.boost = wantBoost && Math.random() < L.boostSkill;
}

// ---------------------------------------------------------------------------
// Rounds
// ---------------------------------------------------------------------------
function ensureBots() {
  const humans = [...snakes.values()].filter(s => !s.bot).length;
  const want = Math.max(1, 5 - humans);
  let bots = [...snakes.values()].filter(s => s.bot);
  while (bots.length > want) removeSnake(bots.pop().id);
  const used = new Set(bots.map(b => b.name));
  while (bots.length < want) {
    const name = BOT_NAMES.find(n => !used.has(n)) || 'Bot';
    used.add(name);
    bots.push(makeSnake('bot-' + name, name, freeColor(), true));
  }
}

function startRound() {
  ensureBots();
  food.clear();
  arenaA = A;
  placeWalls(A);
  nextGoldAt = gameTime + COUNTDOWN + 8;
  crownId = null;
  personalBestShown = false;
  for (const s of snakes.values()) {
    s.kills = 0;
    s.peak = 0;
    s.deaths = 0;
    s.golds = 0;
    s.bigCut = 0;
    s.alive = false;
    s.cells = [];
    occDirty = true;
  }
  for (const s of snakes.values()) spawnSnake(s);
  refillFood();
  feed = [];
  results = null;
  timeLeft = ROUND_TIME;
  phase = 'countdown';
  countdownEnd = gameTime + COUNTDOWN;
  lastCount = -1;
  hideOverlay();
  hostPanel.style.display = 'none';
  if (mode === 'host') sendState();
}

function standings() {
  return [...snakes.values()]
    .map(s => ({ id: s.id, name: s.name, color: s.color, len: s.alive ? s.cells.length : 0, kills: s.kills, peak: s.peak, alive: s.alive, deaths: s.deaths, golds: s.golds, bigCut: s.bigCut }))
    .sort((a, b) => b.len - a.len || b.kills - a.kills || b.peak - a.peak);
}

const NEXT_ROUND = 8;
let nextRoundAt = 0;
function endRound() {
  phase = 'over';
  nextRoundAt = gameTime + NEXT_ROUND;
  results = standings();
  showResults(results);
  if (mode === 'host') sendState();
}

function showResults(rows) {
  const mineIdx = rows.findIndex(r => r.id === myId);
  const mine = rows[mineIdx];
  const win = mineIdx === 0;
  const records = [];
  if (mine) {
    const rec = (k, v, label) => {
      const old = Number(readStore(k) || 0);
      if (v > old) {
        try { localStorage.setItem(k, String(v)); } catch { /* ignore */ }
        if (old > 0) records.push(`New best ${label}: ${v}!`);
      }
    };
    rec('snakePartyBest', mine.peak, 'length');
    rec('snakePartyBestKills', mine.kills, 'cut-offs in a round');
    rec('snakePartyBestGold', mine.golds || 0, 'golden fruit');
    bestLen = Math.max(bestLen, mine.peak);
  }
  if (win) soundWin();
  overlayTitle.textContent = win ? 'You win! 🏆' : rows[0] ? `${rows[0].name} wins!` : 'Round over';
  let line = 'Round over';
  if (mine) {
    if (win) {
      const lead = rows[1] ? mine.len - rows[1].len : 0;
      line = lead <= 3 && rows[1] ? `By a whisker — just ${lead} ahead of ${rows[1].name}!` : `You finished #1 with ${mine.len} · ${mine.kills} cut-offs`;
    } else if (!mine.alive) {
      line = `You were out at the buzzer — ${rows[0].name} won with ${rows[0].len}.`;
    } else {
      const gap = rows[0].len - mine.len;
      line = gap <= 8 ? `So close! Just ${gap} short of 1st.` : `#${mineIdx + 1} — ${gap} short of ${rows[0].name}.`;
    }
  }
  overlayText.textContent = line + (records.length ? '\n' + records.join('  ') : '');
  resultsEl.replaceChildren();
  const table = document.createElement('table');
  const headRow = document.createElement('tr');
  for (const t of ['#', 'Snake', 'Length', 'Cut-offs', 'Longest']) {
    const th = document.createElement('th'); th.textContent = t; headRow.append(th);
  }
  table.append(headRow);
  rows.forEach((r, i) => {
    const tr = document.createElement('tr');
    if (r.id === myId) tr.className = 'me';
    const cells = [String(i + 1), r.name, r.alive ? String(r.len) : '✕', String(r.kills), String(r.peak)];
    cells.forEach((v, j) => {
      const td = document.createElement('td');
      if (j === 1) {
        const dot = document.createElement('span');
        dot.className = 'dot';
        dot.style.background = hex(r.color);
        td.append(dot, document.createTextNode(v));
      } else td.textContent = v;
      tr.append(td);
    });
    table.append(tr);
  });
  resultsEl.append(table);
  // Highlights: something for more than just the winner.
  const award = (title, key, unit, min = 1) => {
    const best = [...rows].sort((a, b) => (b[key] || 0) - (a[key] || 0))[0];
    if (best && (best[key] || 0) >= min) return { title, name: best.name, color: best.color, v: `${best[key]} ${unit}`, mine: best.id === myId };
    return null;
  };
  const awards = [
    award('Biggest cut-off', 'bigCut', 'long', 5),
    award('Cut-off king', 'kills', 'cut-offs', 2),
    award('Gold digger', 'golds', 'golden', 1),
    award('Longest snake', 'peak', 'long', 5)
  ].filter(Boolean);
  const survivor = [...rows].filter(r => r.alive).sort((a, b) => (a.deaths || 0) - (b.deaths || 0))[0];
  if (survivor && (survivor.deaths || 0) === 0) awards.push({ title: 'Untouchable', name: survivor.name, color: survivor.color, v: 'never cut off', mine: survivor.id === myId });
  if (awards.length) {
    const wrap = document.createElement('div');
    wrap.className = 'awards';
    for (const a of awards) {
      const chip = document.createElement('div');
      chip.className = 'award' + (a.mine ? ' mine' : '');
      chip.style.borderColor = hex(a.color);
      const t = document.createElement('span'); t.className = 't'; t.textContent = a.title;
      const n = document.createElement('b'); n.textContent = a.name;
      const v = document.createElement('span'); v.className = 'v'; v.textContent = a.v;
      chip.append(t, n, v);
      wrap.append(chip);
    }
    resultsEl.append(wrap);
  }
  resultsEl.style.display = 'block';
  howto.style.display = 'none';
  menuBtns.style.display = 'none';
  joinBtns.style.display = 'none';
  nameInput.style.display = 'none';
  $('botLevelWrap').style.display = 'none';
  startBtn.style.display = 'inline-block';
  startBtn.disabled = false;
  startBtn.textContent = mode === 'client' ? "I'm ready" : 'Play Now';
  roomLine.textContent = '';
  overlay.classList.remove('hidden');
  updateBest();
}

function hideOverlay() { overlay.classList.add('hidden'); }

let bannerTimer = null;
function showBanner(text, kind = '') {
  bannerEl.textContent = text;
  bannerEl.className = '';
  void bannerEl.offsetWidth;
  bannerEl.className = 'show ' + kind;
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => { bannerEl.className = ''; }, 1600);
}

function fmtTime(s) {
  s = Math.max(0, Math.ceil(s));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

// ---------------------------------------------------------------------------
// Host simulation
// ---------------------------------------------------------------------------
let nextGoldAt = 0;
function shrinking() { return arenaA < A || (phase === 'playing' && mode !== 'menu' && timeLeft < SHRINK_AT + 4); }
function spawnGold() {
  if (occDirty) buildOcc();
  for (let t = 0; t < 80; t++) {
    const r = Math.max(2, arenaA - 3);
    const x = Math.floor((Math.random() * 2 - 1) * r), y = Math.floor((Math.random() * 2 - 1) * r);
    if (occ.has(key(x, y)) || food.has(key(x, y))) continue;
    food.delete(key(x, y));
    addFood(x, y, -2);
    pushFeed('A golden fruit appeared! (+' + GOLD_VALUE + ')', 0xffd23a);
    spawnBurst(new THREE.Vector3(x, 0.6, y), 0xffd23a, 40, 4, 0.8);
    return;
  }
}
function updateShrink() {
  if (mode === 'menu' || timeLeft > SHRINK_AT) return;
  const f = 1 - Math.max(0, timeLeft) / SHRINK_AT;
  const target = Math.round(A - (A - SHRINK_TO) * f);
  if (target >= arenaA) return;
  if (arenaA === A) { showBanner('The walls are closing in!', 'bad'); soundTick(); pushFeed('The arena is shrinking!', 0xff3a2a); }
  arenaA = target;
  placeWalls(arenaA);
  shake = Math.max(shake, 0.15);
  for (const [k, f2] of food) if (!inArena(f2.x, f2.y)) food.delete(k);
  for (const s of snakes.values()) {
    if (s.alive && s.cells.length && !inArena(s.cells[0].x, s.cells[0].y)) killSnake(s, null, 'wall');
  }
  occDirty = true;
}

function isBoosting(s) { return s.boost && s.cells.length + s.grow > MIN_BOOST_LEN; }

function hostUpdate(dt) {
  if (phase === 'over' && (mode === 'local' || mode === 'host')) {
    if (gameTime >= nextRoundAt) startRound();
    return;
  }
  if (phase === 'countdown') {
    const left = countdownEnd - gameTime;
    const n = Math.ceil(left);
    if (n !== lastCount && n > 0) { lastCount = n; showBanner(String(n)); soundTick(); }
    if (left <= 0) { phase = 'playing'; showBanner('GO!', 'good'); soundGo(); }
    return;
  }
  if (phase !== 'playing') return;
  timeLeft -= dt;
  updateShrink();
  if (mode !== 'menu' && gameTime >= nextGoldAt) {
    nextGoldAt = gameTime + GOLD_EVERY;
    if (![...food.values()].some(f => f.c === -2)) spawnGold();
  }
  for (const s of snakes.values()) {
    if (!s.alive) {
      if (gameTime >= s.respawnAt) spawnSnake(s);
      continue;
    }
    if (s.shield && gameTime >= s.shieldUntil) { s.shield = false; occDirty = true; }
    s.boostOn = isBoosting(s);
    const stepT = s.boostOn ? BOOST_STEP : STEP;
    s.stepAcc += dt;
    while (s.alive && s.stepAcc >= stepT) {
      s.stepAcc -= stepT;
      if (occDirty) buildOcc();
      stepSnake(s);
    }
    if (s.alive && s.boostOn) {
      s.burnAcc += dt;
      if (s.burnAcc >= BOOST_BURN) { s.burnAcc -= BOOST_BURN; burn(s); }
    }
  }
  refillFood();
  if (timeLeft <= 0) { timeLeft = 0; endRound(); }
}

// Host-side smooth positions: interpolate between the last two grid states.
function hostDisplay(s) {
  if (!s.alive) { s.disp = []; return; }
  const stepT = s.boostOn ? BOOST_STEP : STEP;
  const t = phase === 'playing' ? Math.min(1, s.stepAcc / stepT) : 1;
  s.disp = s.cells.map((c, i) => {
    const p = s.prev[i] || c;
    return { x: p.x + (c.x - p.x) * t, z: p.y + (c.y - p.y) * t };
  });
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------
function updateBest() { hudBest.textContent = bestLen ? String(bestLen) : '—'; }
updateBest();

let boardKey = '';
let crownId = null;
let personalBestShown = false;
function updateHud() {
  if (phase === 'over' && mode !== 'menu') {
    const left = Math.ceil(mode === 'client' ? clientNext : nextRoundAt - gameTime);
    roomLine.textContent = left > 0 ? `Next round in ${left}…` : 'Starting…';
  }
  const playing = mode !== 'menu' && (phase === 'countdown' || phase === 'playing');
  document.body.classList.toggle('in-round', playing);
  document.body.classList.toggle('touch', IS_TOUCH && playing);
  const m = me();
  const rows = standings();
  const rank = rows.findIndex(r => r.id === myId);
  hudLen.textContent = m && m.alive ? String(m.cells.length) : '—';
  hudKills.textContent = m ? String(m.kills) : '0';
  hudRank.textContent = rank >= 0 ? '#' + (rank + 1) + '/' + rows.length : '—';
  if (playing && phase === 'playing') {
    // Crown changes hands only on a strict overtake (no flicker on ties).
    const top = rows[0];
    const holder = rows.find(r => r.id === crownId);
    if (top && top.len > 0 && (!holder || top.len > holder.len) && top.id !== crownId) {
      const prev = crownId;
      crownId = top.id;
      if (timeLeft < 25 && prev) {
        if (prev === myId) { showBanner('Crown lost!', 'bad'); soundTick(); }
        else if (crownId === myId) { showBanner('You took the crown!', 'good'); soundGo(); }
      }
    }
    if (m && m.alive && !personalBestShown && bestLen >= 10 && m.cells.length > bestLen) {
      personalBestShown = true;
      showBanner('New personal best!', 'good');
      soundGold();
    }
  }
  timerEl.textContent = fmtTime(timeLeft);
  timerEl.classList.toggle('urgent', phase === 'playing' && timeLeft < 15);
  // leaderboard (rebuild only when it changes)
  const bk = crownId + rows.map(r => r.id + r.len + r.alive).join('|');
  if (bk !== boardKey) {
    boardKey = bk;
    boardEl.replaceChildren();
    rows.slice(0, 8).forEach((r, idx) => {
      const li = document.createElement('li');
      const rk = document.createElement('span');
      rk.className = 'rk';
      rk.textContent = String(idx + 1);
      li.append(rk);
      if (r.id === myId) li.className = 'me';
      if (r.id === crownId) li.classList.add('crown');
      if (!r.alive) li.classList.add('dead');
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = hex(r.color);
      const nm = document.createElement('span');
      nm.className = 'nm';
      nm.textContent = r.name;
      const ln = document.createElement('b');
      ln.textContent = r.alive ? String(r.len) : '✕';
      li.append(dot, nm, ln);
      boardEl.append(li);
    });
  }
  // kill feed
  for (const f of feed) {
    if (f.seq <= lastFeedSeen) continue;
    lastFeedSeen = f.seq;
    const div = document.createElement('div');
    div.textContent = f.text;
    div.style.borderLeftColor = hex(f.color);
    feedEl.append(div);
    setTimeout(() => div.remove(), 4500);
    while (feedEl.children.length > 4) feedEl.firstChild.remove();
  }
}

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
const camTarget = new THREE.Vector3();
const camFocus = new THREE.Vector3();
function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.05);
  const now = clock.elapsedTime;

  stickSteer(now);
  if (mode === 'client') clientUpdate(dt);
  else if (!paused) {
    gameTime += dt;
    hostUpdate(dt);
    for (const s of snakes.values()) { s.shield = s.alive && gameTime < s.shieldUntil; hostDisplay(s); }
    if (mode === 'host' && now - lastNetSend > 0.05) { lastNetSend = now; sendState(); }
  }

  for (const s of snakes.values()) drawSnake(s, s.disp, now, dt);
  drawFood(now);
  updateParticles(dt);

  // Camera: follow my head with a little look-ahead.
  const m = me();
  if (m && m.alive && m.disp.length) {
    camFocus.set(m.disp[0].x + m.dir.x * 2, 0, m.disp[0].z + m.dir.y * 2);
  } else if (phase === 'menu' || phase === 'lobby') {
    camFocus.set(Math.sin(now * 0.1) * 6, 0, Math.cos(now * 0.1) * 6);
  }
  camTarget.lerp(camFocus, 1 - Math.exp(-dt * 4));
  const overview = phase === 'menu' || phase === 'lobby' || phase === 'over';
  const zoom = camera.aspect < 1 ? 1.4 : 1; // portrait phones see less sideways, so pull back
  const desired = new THREE.Vector3(camTarget.x, (overview ? 34 : 17) * zoom, camTarget.z + (overview ? 20 : 11) * zoom);
  camera.position.lerp(desired, 1 - Math.exp(-dt * 5));
  if (shake > 0.001) {
    camera.position.x += (Math.random() - 0.5) * shake;
    camera.position.y += (Math.random() - 0.5) * shake;
    shake *= Math.exp(-dt * 7);
  }
  camera.lookAt(camTarget);
  sun.position.set(camTarget.x + 15, 25, camTarget.z + 12);
  sun.target.position.copy(camTarget);
  sun.target.updateMatrixWorld();

  updateWeather(dt, now);
  updateHud();
  composer.render();
}

// ---------------------------------------------------------------------------
// Networking
// ---------------------------------------------------------------------------
function sendState() {
  const st = {
    phase,
    timeLeft: Math.round(timeLeft * 10) / 10,
    cd: phase === 'countdown' ? Math.max(0, countdownEnd - gameTime) : 0,
    next: phase === 'over' ? Math.max(0, nextRoundAt - gameTime) : 0,
    a: arenaA,
    snakes: [...snakes.values()].map(s => [
      s.id, s.name, s.ci, s.alive ? 1 : 0, s.kills, s.boostOn ? 1 : 0, s.shield ? 1 : 0,
      s.dir.x, s.dir.y, s.peak, s.cells.flatMap(c => [c.x, c.y])
    ]),
    food: [...food.values()].flatMap(f => [f.x, f.y, f.c]),
    feed,
    results
  };
  net.send({ t: 'state', state: st });
}

// --- Client mirror ---
let clientRole = null;
let clientNext = 0;
let clientShownResults = false;
function applyState(st) {
  const prevPhase = phase;
  phase = st.phase;
  timeLeft = st.timeLeft;
  clientNext = st.next || 0;
  if (typeof st.a === 'number' && st.a !== arenaA) {
    if (st.a < arenaA && arenaA === A) showBanner('The walls are closing in!', 'bad');
    arenaA = st.a;
    placeWalls(arenaA);
  }
  if (phase === 'countdown') {
    const n = Math.ceil(st.cd);
    if (n !== lastCount && n > 0) { lastCount = n; showBanner(String(n)); soundTick(); }
  } else if (prevPhase === 'countdown' && phase === 'playing') { showBanner('GO!', 'good'); soundGo(); }
  if (phase === 'countdown' && prevPhase !== 'countdown') { crownId = null; personalBestShown = false; }
  if (phase !== 'countdown') lastCount = -1;

  const seen = new Set();
  for (const [id, name, ci, alive, kills, boostOn, shield, dx, dy, peak, flat] of st.snakes) {
    seen.add(id);
    let s = snakes.get(id);
    if (!s || s.ci !== ci || s.name !== name) { if (s) removeSnake(id); s = makeSnake(id, name, ci, false); }
    const wasAlive = s.alive;
    s.alive = !!alive; s.kills = kills; s.boostOn = !!boostOn; s.shield = !!shield; s.peak = peak;
    s.dir = { x: dx, y: dy };
    const cells = [];
    for (let i = 0; i < flat.length; i += 2) cells.push({ x: flat[i], y: flat[i + 1] });
    if (!wasAlive && s.alive) { s.disp = cells.map(c => ({ x: c.x, z: c.y })); s.vis.rot = Math.atan2(dx, dy); }
    s.cells = cells;
    if (wasAlive && !s.alive && s.disp.length) {
      spawnBurst(new THREE.Vector3(s.disp[0].x, 0.6, s.disp[0].z), s.color, 70, 7, 1);
    }
  }
  for (const id of [...snakes.keys()]) if (!seen.has(id)) removeSnake(id);

  food.clear();
  const f = st.food;
  for (let i = 0; i < f.length; i += 3) food.set(key(f[i], f[i + 1]), { x: f[i], y: f[i + 1], c: f[i + 2], born: 0 });

  // feed + my own death/kill moments
  for (const e of st.feed || []) reactToFeed(e);
  feed = st.feed || [];
  if (phase === 'over' && st.results && !clientShownResults) { clientShownResults = true; showResults(st.results); }
  if (phase !== 'over' && clientShownResults) { clientShownResults = false; hideOverlay(); }
  if ((phase === 'countdown' || phase === 'playing') && clientRole) hideOverlay();
  if (phase === 'lobby' && clientRole) {
    hideOverlay();
    if (prevPhase !== 'lobby') showBanner('Waiting for the host to start…');
  }
}

function clientUpdate(dt) {
  const k = 1 - Math.exp(-dt * 16);
  for (const s of snakes.values()) {
    if (!s.alive) { s.disp = []; continue; }
    while (s.disp.length < s.cells.length) {
      const last = s.disp[s.disp.length - 1] || { x: s.cells[0].x, z: s.cells[0].y };
      s.disp.push({ x: last.x, z: last.z });
    }
    s.disp.length = s.cells.length;
    for (let i = 0; i < s.cells.length; i++) {
      s.disp[i].x += (s.cells[i].x - s.disp[i].x) * k;
      s.disp[i].z += (s.cells[i].y - s.disp[i].z) * k;
    }
  }
}

// --- Join links / QR ---
async function computeJoinUrl(room) {
  const peerParam = new URLSearchParams(location.search).get('peer');
  const q = '?room=' + room + (peerParam ? '&peer=' + encodeURIComponent(peerParam) : '');
  const here = location.origin + location.pathname;
  if (net.mode === 'p2p') return here + q; // online: the same page, anywhere
  const hn = location.hostname;
  if (hn && hn !== 'localhost' && hn !== '127.0.0.1') return here + q;
  try {
    const info = await (await fetch('netinfo')).json();
    const pickU = info.urls.find(u => u.tail) || info.urls[0];
    if (pickU) return `http://${pickU.address}:${info.port}${location.pathname}${q}`;
  } catch { /* fall through */ }
  return here + q;
}
function showJoinQR(room) {
  qrPanel.style.display = 'block';
  qrUrl.textContent = 'Generating…';
  computeJoinUrl(room).then(url => {
    qrUrl.textContent = url;
    QRCode.toCanvas(qrCanvas, url, { width: 200, margin: 1, color: { dark: '#0a0c10', light: '#ffffff' } }, err => { if (err) qrUrl.textContent = 'QR error'; });
  });
}
$('qrClose').addEventListener('click', () => { qrPanel.style.display = 'none'; });

function updateHostPanel() {
  const humans = [...snakes.values()].filter(s => !s.bot);
  hostRoomEl.textContent = roomCode;
  hostPlayersEl.replaceChildren();
  for (const s of humans) {
    const li = document.createElement('li');
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = hex(s.color);
    li.append(dot, document.createTextNode(s.id === myId ? s.name + ' (you)' : s.name));
    hostPlayersEl.append(li);
  }
  beginBtn.textContent = humans.length > 1 ? `Start Round (${humans.length} players)` : 'Start Round (you + bots)';
}

net.on('hosted', m => {
  roomCode = m.room;
  phase = 'lobby';
  hostPanel.style.display = 'block';
  showJoinQR(m.room);
  updateHostPanel();
  hideOverlay();
});
net.on('joined', m => {
  myId = m.id;
  roomCode = m.room;
  reconnecting = false;
  if (clientRole) {
    net.send({ t: 'role', role: clientRole, name: myName });
    return;
  }
  overlayTitle.textContent = 'Party ' + roomCode;
  overlayText.textContent = 'Pick a name and jump in.';
  menuBtns.style.display = 'none';
  joinBtns.style.display = 'flex';
  $('botLevelWrap').style.display = 'none';
  roomLine.textContent = '';
});
net.on('error', m => {
  roomLine.textContent = m.msg || 'Error';
  if (mode === 'host' && phase === 'lobby' && !roomCode) { mode = 'menu'; overlay.classList.remove('hidden'); }
  if (mode === 'client' && !clientRole) { mode = 'menu'; menuBtns.style.display = 'flex'; overlay.classList.remove('hidden'); }
});
net.on('role', m => {
  if (mode !== 'host') return;
  const nm = String(m.name || 'Player').slice(0, 14) || 'Player';
  if (m.role === 'player') {
    if (!snakes.has(m.id)) {
      const s = makeSnake(m.id, nm, freeColor(), false);
      if (phase === 'countdown' || phase === 'playing') spawnSnake(s);
      pushFeed(`${nm} joined the party`, s.color);
      const bots = [...snakes.values()].filter(x => x.bot);
      if (bots.length > 1 && (phase === 'lobby' || phase === 'over')) ensureBots();
    }
  } else removeSnake(m.id);
  updateHostPanel();
});
net.on('peer-leave', m => {
  if (mode !== 'host') return;
  const s = snakes.get(m.id);
  if (s) pushFeed(`${s.name} left`, s.color);
  removeSnake(m.id);
  occDirty = true;
  updateHostPanel();
});
net.on('input', m => {
  if (mode !== 'host') return;
  const s = snakes.get(m.id);
  if (!s) return;
  const d = m.dir || {};
  if (d.x || d.z) pushTurn(s, d.x ? { x: Math.sign(d.x), y: 0 } : { x: 0, y: Math.sign(d.z) });
  s.boost = !!m.dash;
});
net.on('state', m => { if (mode === 'client') applyState(m.state); });
net.on('host-left', () => {
  if (mode !== 'client') return;
  overlayTitle.textContent = 'Host left';
  overlayText.textContent = 'The party is over — the host disconnected.';
  resultsEl.style.display = 'none';
  joinBtns.style.display = 'none';
  menuBtns.style.display = 'flex';
  overlay.classList.remove('hidden');
  mode = 'menu';
});
net.on('_close', () => { if (mode === 'client' && roomCode && !reconnecting) tryReconnect(); });

let reconnecting = false;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function tryReconnect() {
  reconnecting = true;
  for (let attempt = 1; attempt <= 6 && mode === 'client'; attempt++) {
    await sleep(700 * attempt);
    if (mode !== 'client') break;
    try {
      await net.connect();
      net.send({ t: 'join', room: roomCode });
      await sleep(400);
      if (!reconnecting) return;
    } catch { /* retry */ }
  }
  reconnecting = false;
  if (mode === 'client') {
    overlayTitle.textContent = 'Disconnected';
    overlayText.textContent = 'Could not reconnect to the host.';
    overlay.classList.remove('hidden');
  }
}

// ---------------------------------------------------------------------------
// Menus
// ---------------------------------------------------------------------------
let audioReady = false;
function readName() {
  myName = (nameInput.value || '').trim().slice(0, 14) || 'You';
  try { localStorage.setItem('snakePartyName', myName); } catch { /* ignore */ }
  return myName;
}
function begin() {
  ensureAudio();
  audioReady = true;
  touchpad.style.display = '';
}

const botLevelSel = $('botLevel');
botLevelSel.value = botLevel;
botLevelSel.addEventListener('change', () => {
  botLevel = botLevelSel.value;
  try { localStorage.setItem('snakePartyBots', botLevel); } catch { /* ignore */ }
});
$('btnLocal').addEventListener('click', () => {
  begin();
  mode = 'local';
  myId = 'host';
  clearSnakes();
  makeSnake('host', readName(), 0, false);
  startRound();
});
$('btnHost').addEventListener('click', () => {
  begin();
  mode = 'host';
  myId = 'host';
  clearSnakes();
  makeSnake('host', readName(), 0, false);
  food.clear();
  phase = 'lobby';
  roomLine.textContent = 'Connecting…';
  net.connect().then(() => net.send({ t: 'host' })).catch(() => { roomLine.textContent = 'Could not start online play.'; mode = 'menu'; });
});
function startJoin(code) {
  code = (code || prompt('Enter party code (e.g. ABCD)') || '').trim().toUpperCase();
  if (!code) return;
  mode = 'client';
  clientRole = null;
  clearSnakes();
  food.clear();
  roomLine.textContent = 'Connecting…';
  net.connect().then(() => net.send({ t: 'join', room: code })).catch(() => { roomLine.textContent = 'Could not connect.'; });
}
$('btnJoin').addEventListener('click', () => { begin(); startJoin(); });
function chooseRole(role) {
  begin();
  clientRole = role;
  net.send({ t: 'role', role, name: readName() });
  if (phase === 'lobby') showBanner('Waiting for the host to start…');
  joinBtns.style.display = 'none';
  if (role === 'spectator') touchpad.style.display = 'none'; else touchpad.style.display = '';
  hideOverlay();
}
$('btnPlay').addEventListener('click', () => chooseRole('player'));
$('btnSpectate').addEventListener('click', () => chooseRole('spectator'));
beginBtn.addEventListener('click', () => startRound());
startBtn.addEventListener('click', () => {
  if (mode === 'local' || mode === 'host') startRound();
  else if (mode === 'client') { net.send({ t: 'skip' }); startBtn.disabled = true; startBtn.textContent = 'Ready!'; }
});
net.on('skip', () => { if (mode === 'host' && phase === 'over') startRound(); });

// ---------------------------------------------------------------------------
// Input: arrows/WASD to turn, Space/Shift to boost, joystick + BOOST on touch
// ---------------------------------------------------------------------------
const KEYS = {
  ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 }, ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
  w: { x: 0, y: -1 }, s: { x: 0, y: 1 }, a: { x: -1, y: 0 }, d: { x: 1, y: 0 },
  W: { x: 0, y: -1 }, S: { x: 0, y: 1 }, A: { x: -1, y: 0 }, D: { x: 1, y: 0 }
};
function turn(d) {
  if (phase !== 'playing' && phase !== 'countdown') return;
  if (mode === 'client') net.send({ t: 'input', dir: { x: d.x, z: d.y }, dash: boostHeld });
  else pushTurn(me(), d);
  if (audioReady) soundTurn();
}
function setBoost(on) {
  if (boostHeld === on) return;
  boostHeld = on;
  boostBtn.classList.toggle('active', on);
  if (mode === 'client') net.send({ t: 'input', dir: { x: 0, z: 0 }, dash: on });
  else if (me()) me().boost = on;
}
window.addEventListener('keydown', e => {
  if (document.activeElement === nameInput) {
    if (e.key === 'Enter') $('btnLocal').click();
    return;
  }
  if (e.key === 'Enter' && phase === 'over' && mode !== 'menu') { startBtn.click(); return; }
  if (e.code === 'Space' || e.key === 'Shift') { e.preventDefault(); setBoost(true); return; }
  if ((e.key === 'p' || e.key === 'P') && mode === 'local') { paused = !paused; showBanner(paused ? 'Paused' : 'Go!'); return; }
  const d = KEYS[e.key];
  if (d) { e.preventDefault(); if (!e.repeat) turn(d); }
});
window.addEventListener('keyup', e => {
  if (e.code === 'Space' || e.key === 'Shift') setBoost(false);
});
window.addEventListener('blur', () => setBoost(false));

boostBtn.addEventListener('pointerdown', e => { e.preventDefault(); try { boostBtn.setPointerCapture(e.pointerId); } catch { /* ignore */ } setBoost(true); });
for (const ev of ['pointerup', 'pointercancel']) boostBtn.addEventListener(ev, () => setBoost(false));

// Floating joystick: touch anywhere on the left side and drag. The snake
// turns toward whichever way the stick points most (it lives on a grid).
const stickZone = $('stickZone');
const stickBase = $('stickBase');
const stickKnob = $('stickKnob');
const STICK_R = 52;        // knob travel in px
const STICK_DEAD = 14;     // ignore tiny wobbles
let stick = null;          // { id, cx, cy, dir }
function placeBase(cx, cy) {
  stickBase.style.left = cx + 'px';
  stickBase.style.top = cy + 'px';
}
function resetStick() {
  stick = null;
  stickBase.classList.remove('live');
  stickBase.style.left = stickBase.style.top = '';
  stickKnob.style.transform = '';
}
stickZone.addEventListener('pointerdown', e => {
  if (stick) return;
  e.preventDefault();
  try { stickZone.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  const r = stickZone.getBoundingClientRect();
  // keep the whole base on screen
  const cx = Math.max(70, Math.min(r.width - 70, e.clientX - r.left));
  const cy = Math.max(70, Math.min(r.height - 70, e.clientY - r.top));
  stick = { id: e.pointerId, cx: cx + r.left, cy: cy + r.top, dir: null };
  placeBase(cx, cy);
  stickBase.classList.add('live');
  stickZone.classList.add('used');
});
stickZone.addEventListener('pointermove', e => {
  if (!stick || e.pointerId !== stick.id) return;
  let dx = e.clientX - stick.cx, dy = e.clientY - stick.cy;
  const dist = Math.hypot(dx, dy);
  if (dist > STICK_R) { dx *= STICK_R / dist; dy *= STICK_R / dist; }
  stickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  if (dist < STICK_DEAD) return;
  // Hysteresis near the diagonals so the snake doesn't zig-zag by accident.
  const ax = Math.abs(dx), ay = Math.abs(dy);
  let d = null;
  const cur = stick.dir;
  const bias = 1.3;
  if (cur && cur.x !== 0 && ax * bias >= ay) d = { x: Math.sign(dx), y: 0 };
  else if (cur && cur.y !== 0 && ay * bias >= ax) d = { x: 0, y: Math.sign(dy) };
  else d = ax > ay ? { x: Math.sign(dx), y: 0 } : { x: 0, y: Math.sign(dy) };
  stick.dx = dx; stick.dy = dy;
  if (!cur || d.x !== cur.x || d.y !== cur.y) {
    stick.dir = d;
    stick.sentAt = 0;
    try { navigator.vibrate && navigator.vibrate(8); } catch { /* ignore */ }
  }
});

// While the stick is held, keep steering the snake toward it (called every frame).
// Pulling straight back makes a tight U-turn: sidestep, then reverse.
function stickSteer(now) {
  if (!stick || !stick.dir || controls !== 'joystick') return;
  const m = me();
  if (!m || !m.alive) return;
  const cur = m.queue && m.queue.length ? m.queue[m.queue.length - 1] : m.dir;
  const d = stick.dir;
  if (d.x === cur.x && d.y === cur.y) return;
  if (now - (stick.sentAt || 0) < 0.15) return;
  stick.sentAt = now;
  if (d.x === -cur.x && d.y === -cur.y) {
    const side = cur.x !== 0 ? { x: 0, y: Math.sign(stick.dy) || 1 } : { x: Math.sign(stick.dx) || 1, y: 0 };
    turn(side);
    turn(d);
  } else turn(d);
}
for (const ev of ['pointerup', 'pointercancel']) {
  stickZone.addEventListener(ev, e => { if (stick && e.pointerId === stick.id) resetStick(); });
}

// --- Other touch schemes: arrows, swipe, relative turn buttons ---
const CONTROLS = ['swipe', 'joystick', 'arrows', 'turn'];
let controls = readStore('snakePartyControls');
if (!CONTROLS.includes(controls)) controls = 'swipe';
document.body.dataset.controls = controls;
document.body.classList.toggle('is-touch', IS_TOUCH);
const controlsSel = $('controlsSel');
controlsSel.value = controls;
controlsSel.addEventListener('change', () => {
  controls = controlsSel.value;
  document.body.dataset.controls = controls;
  resetStick();
  try { localStorage.setItem('snakePartyControls', controls); } catch { /* ignore */ }
});
const buzz = () => { try { navigator.vibrate && navigator.vibrate(8); } catch { /* ignore */ } };

const PAD_DIRS = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
document.querySelectorAll('#dpad .pad').forEach(btn => {
  btn.addEventListener('pointerdown', e => { e.preventDefault(); turn(PAD_DIRS[btn.dataset.dir]); btn.classList.add('active'); buzz(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) btn.addEventListener(ev, () => btn.classList.remove('active'));
});

// Turn buttons steer relative to where the head is going. Remember the last
// requested heading so a quick double-tap makes a clean U-turn.
let heading = null, headingAt = 0;
function currentHeading() {
  const m = me();
  if (heading && performance.now() - headingAt < 400) return heading;
  if (!m) return { x: 1, y: 0 };
  return m.queue && m.queue.length ? m.queue[m.queue.length - 1] : m.dir;
}
document.querySelectorAll('.tbtn').forEach(btn => {
  btn.addEventListener('pointerdown', e => {
    e.preventDefault();
    const h = currentHeading();
    const d = btn.dataset.turn === 'left' ? { x: h.y, y: -h.x } : { x: -h.y, y: h.x };
    turn(d);
    heading = d; headingAt = performance.now();
    btn.classList.add('active');
    buzz();
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) btn.addEventListener(ev, () => btn.classList.remove('active'));
});

// Swipe: the turn fires as soon as the finger has moved far enough (not on
// lift), and the origin resets so one long drag can chain several turns.
const swipeZone = $('swipeZone');
let swipe = null;
swipeZone.addEventListener('pointerdown', e => {
  e.preventDefault();
  try { swipeZone.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  swipe = { id: e.pointerId, x: e.clientX, y: e.clientY };
  swipeZone.classList.add('used');
});
swipeZone.addEventListener('pointermove', e => {
  if (!swipe || e.pointerId !== swipe.id) return;
  const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
  if (Math.hypot(dx, dy) < 22) return;
  turn(Math.abs(dx) > Math.abs(dy) ? { x: Math.sign(dx), y: 0 } : { x: 0, y: Math.sign(dy) });
  buzz();
  swipe.x = e.clientX; swipe.y = e.clientY;
});
for (const ev of ['pointerup', 'pointercancel']) swipeZone.addEventListener(ev, () => { swipe = null; });

// Phones: the leaderboard is a compact chip; tap it to see everyone.
boardEl.addEventListener('click', () => boardEl.classList.toggle('open'));

function onResize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', onResize);
onResize();

// Attract mode behind the menu: a few bots roaming.
function attract() {
  myId = 'host';
  for (let i = 0; i < 4; i++) makeSnake('bot-' + BOT_NAMES[i], BOT_NAMES[i], i + 1, true);
  for (const s of snakes.values()) spawnSnake(s);
  refillFood();
  phase = 'playing';
  timeLeft = 1e9;
  feed = [];
}
attract();
tick();

// Browsers stop requestAnimationFrame in background tabs. If the host switches
// away, a worker timer keeps the round running for everyone else.
try {
  const w = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 50)'], { type: 'text/javascript' })));
  let last = performance.now();
  w.onmessage = () => {
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.25);
    last = now;
    if (!document.hidden || mode !== 'host' || paused) return;
    // advance in small slices so collisions stay exact
    for (let t = dt; t > 0; t -= 0.05) { const d = Math.min(0.05, t); gameTime += d; hostUpdate(d); }
    for (const sn of snakes.values()) sn.shield = sn.alive && gameTime < sn.shieldUntil;
    sendState();
  };
} catch { /* no workers: the round pauses while the host's tab is hidden */ }

const roomParam = new URLSearchParams(location.search).get('room');
if (roomParam) startJoin(roomParam);

if (new URLSearchParams(location.search).has('debug')) {
  window.__dbg = () => ({
    mode, phase, timeLeft: Math.round(timeLeft), food: food.size,
    snakes: [...snakes.values()].map(s => ({ id: s.id, name: s.name, alive: s.alive, len: s.cells.length, kills: s.kills, peak: s.peak })),
    me: me() && me().alive ? { head: me().cells[0], dir: me().dir, len: me().cells.length } : null,
    feed: feed.map(f => f.text)
  });
  window.__end = () => { timeLeft = 0.01; };
  window.__dbgDir = (name) => { const sn = [...snakes.values()].find(x => x.name === name); return sn ? sn.dir : null; };
  // Fast-forward the host simulation without rendering (bot benchmarks).
  window.__sim = (sec, level) => {
    if (level) botLevel = level;
    const stats = {};
    const origKill = killSnake;
    feed = [];
    for (let t = 0; t < sec && phase !== 'over'; t += 0.05) {
      gameTime += 0.05;
      const before = new Map([...snakes.values()].map(x => [x.id, x.alive]));
      hostUpdate(0.05);
      for (const x of snakes.values()) if (before.get(x.id) && !x.alive) (stats[x.name] ??= { deaths: 0 }).deaths++;
    }
    const log = { ...deathLog };
    for (const k in deathLog) deathLog[k] = 0;
    return { phase, arenaA, stats, log, snakes: [...snakes.values()].map(x => ({ n: x.name, p: x.persona, len: x.alive ? x.cells.length : 0, kills: x.kills, peak: x.peak })), feed: feed.map(f => f.text) };
  };
}
