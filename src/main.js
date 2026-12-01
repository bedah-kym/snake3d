import * as THREE from 'three';
import {
  Vehicle, MovingEntity, Vision, MemorySystem, StateMachine, State,
  WanderBehavior, SeekBehavior, EvadeBehavior, SeparationBehavior,
  FuzzyModule, FuzzyVariable, FuzzyRule, FuzzyAND, LeftShoulderFuzzySet, RightShoulderFuzzySet,
  Vector3 as YVec
} from 'yuka';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Net } from './net.js';
import QRCode from 'qrcode';
import './style.css';

const canvas = document.getElementById('game');
const scoreEl = document.getElementById('score');
const bestEl = document.getElementById('best');
const statusEl = document.getElementById('status');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlayTitle');
const overlayText = document.getElementById('overlayText');
const startBtn = document.getElementById('start');
const restartBtn = document.getElementById('restart');
const btnLocal = document.getElementById('btnLocal');
const btnHost = document.getElementById('btnHost');
const btnJoin = document.getElementById('btnJoin');
const roomLine = document.getElementById('roomLine');
const lobbyEl = document.getElementById('lobby');
const playersEl = document.getElementById('players');
const qrPanel = document.getElementById('qrPanel');
const qrCanvas = document.getElementById('qrCanvas');
const qrUrl = document.getElementById('qrUrl');
const qrClose = document.getElementById('qrClose');
const touchpad = document.getElementById('touchpad');
const rolePicker = document.getElementById('rolePicker');
const roleHunterBtn = document.getElementById('roleHunter');
const roleSpectateBtn = document.getElementById('roleSpectate');
const hostPanel = document.getElementById('hostPanel');
const hostRoomEl = document.getElementById('hostRoom');
const hostPlayersEl = document.getElementById('hostPlayers');
const beginBtn = document.getElementById('beginBtn');
const viewToggle = document.getElementById('viewToggle');
const flashEl = document.getElementById('flash');
const bossHud = document.getElementById('bossHud');
const bossFill = document.getElementById('bossFill');
const timerEl = document.getElementById('timer');
const bossPct = document.getElementById('bossPct');
const nameInput = document.getElementById('nameInput');
const classSel = document.getElementById('classSel');
const hostClass = document.getElementById('hostClass');

// --- Classes (unique hunters) ---
const CLASSES = {
  runner: { name: 'Runner', color: 0x4dd0ff, hp: 75, speed: 10.5, dps: 26, blurb: 'Fast striker' },
  warden: { name: 'Warden', color: 0xffb347, hp: 160, speed: 6.6, dps: 30, blurb: 'Tanky bruiser' },
  mender: { name: 'Mender', color: 0x4dff9d, hp: 100, speed: 7.6, dps: 18, blurb: 'Heals allies' },
  trapper: { name: 'Trapper', color: 0xc77dff, hp: 90, speed: 7.4, dps: 30, blurb: 'Slows the beast' }
};

// --- Profiles (persisted on the server, reclaimable by name) ---
let profile = { name: 'Hunter', classId: 'runner', level: 1, xp: 0, wins: 0 };
try {
  const saved = JSON.parse(localStorage.getItem('serpentProfile') || 'null');
  if (saved && saved.name) profile = Object.assign(profile, saved);
} catch { /* ignore */ }
const peerProfiles = new Map(); // host: peerId -> { name, classId, level, hp, ... }

// --- Match (PvE) state ---
const MATCH_TIME = 180;
const BOSS_BASE_HP = 1400;
const HUNTER_REGEN = 14;
const BOSS_DPS = 55;
const BOSS_CONTACT = 1.15;
let bossHp = BOSS_BASE_HP;
let bossMaxHp = BOSS_BASE_HP;
let timeLeft = MATCH_TIME;
let outcome = null;         // null | 'win' | 'lose'
let hostHunter = null;
let chapter = 1;

// --- Networking state ---
const net = new Net();
let mode = 'local';              // 'local' | 'host' | 'client'
let phase = 'menu';              // 'menu' | 'lobby' | 'playing' | 'over'
let myId = '';
let roomCode = '';
const remoteInputs = new Map();  // host: peerId -> {x,z}
const humanHunters = new Map();  // host: peerId -> hunter
const activePeers = new Set();   // host: connected peer ids
const peerRoles = new Map();     // host: peerId -> 'hunter' | 'spectator'
const keysHeld = new Set();      // client: held movement keys
let lastNetSend = 0;
// client render pools
let clientHunterMeshes = [];
let clientPowerupMesh = null;
let clientRole = null;       // client: 'hunter' | 'spectator'
let clientSelfIndex = -1;    // index into clientHunterMeshes for this client's hunter
let clientView = 'fpv';      // hunter client camera: 'fpv' | 'orbit'
let clientPhase = 'menu';    // last phase reported by host (for HUD)
const clientFacing = new THREE.Vector3(0, 0, -1);

// --- Tuning ---
const STEP_MS = 140;
const SEGMENT_SIZE = 0.82;
const RENDER_RADIUS = 22;
const TRAIL_LENGTH = 90;
const TRAIL_WIDTH = 0.42;
const MAX_PARTICLES = 500;
const HUNTER_MS = 650;
const HUNTER_COUNT = 5;
const FRUIT_GOOD = 6;
const FRUIT_POISON = 3;
const FRUIT_RING_MIN = 8;
const FRUIT_RING_MAX = 16;
const FRUIT_DESPAWN = 24;
const HIDE_DURATION = 2.0;
const HIDE_COOLDOWN = 4.0;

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

// --- Snake ---
const headGeo = new THREE.BoxGeometry(SEGMENT_SIZE, SEGMENT_SIZE, SEGMENT_SIZE);
const bodyGeo = new THREE.BoxGeometry(SEGMENT_SIZE, SEGMENT_SIZE, SEGMENT_SIZE);

const bodyMap = makeScaleTexture('#1b8a4a', '#34d06c');
const bodyBump = makeScaleTexture('#000000', '#999999', true);
const headMap = makeScaleTexture('#3ec46b', '#6bff9d');
const headBump = makeScaleTexture('#000000', '#aaaaaa', true);

const headMat = new THREE.MeshStandardMaterial({ map: headMap, bumpMap: headBump, bumpScale: 0.05, roughness: 0.35, metalness: 0.15, emissive: '#0e5a24', emissiveIntensity: 0.4 });
const bodyMat = new THREE.MeshStandardMaterial({ map: bodyMap, bumpMap: bodyBump, bumpScale: 0.04, roughness: 0.5, metalness: 0.1 });

const eyeWhiteGeo = new THREE.SphereGeometry(0.12, 16, 16);
const pupilGeo = new THREE.SphereGeometry(0.055, 16, 16);
const eyeWhiteMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
const pupilMat = new THREE.MeshBasicMaterial({ color: '#111111' });

let segments = [];

function createBodyMesh() {
  const m = new THREE.Mesh(bodyGeo, bodyMat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
function createHeadMesh() {
  const m = new THREE.Mesh(headGeo, headMat);
  m.castShadow = true;
  m.receiveShadow = true;
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(eyeWhiteGeo, eyeWhiteMat);
    eye.position.set(side * 0.18, 0.16, SEGMENT_SIZE / 2 + 0.02);
    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    pupil.position.set(side * 0.18, 0.16, SEGMENT_SIZE / 2 + 0.11);
    m.add(eye, pupil);
  }
  return m;
}
function stripEyes(mesh) { for (const child of [...mesh.children]) mesh.remove(child); }

// --- Terrain (infinite, instanced) ---
const GROUND_CAP = 2200;
const TREE_CAP = 800;
const ROCK_CAP = 500;

const groundMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1, metalness: 0 });
const sandMat = new THREE.MeshStandardMaterial({ map: sandTex, roughness: 1, metalness: 0 });
const waterMat = new THREE.MeshStandardMaterial({ map: waterTex, roughness: 0.3, metalness: 0.2, emissive: '#0a2a3a', emissiveIntensity: 0.25 });

const planeGeo = new THREE.PlaneGeometry(1, 1);
const ground = new THREE.InstancedMesh(planeGeo, groundMat, GROUND_CAP);
const sand = new THREE.InstancedMesh(planeGeo, sandMat, GROUND_CAP);
const water = new THREE.InstancedMesh(planeGeo, waterMat, GROUND_CAP);

const trunkGeo = new THREE.CylinderGeometry(0.09, 0.14, 0.9, 6);
const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b4a2b', roughness: 0.9 });
const canopyGeo = new THREE.IcosahedronGeometry(0.55, 0);
const canopyMat = new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true });
const rockGeo = new THREE.DodecahedronGeometry(0.35, 0);
const rockMat = new THREE.MeshStandardMaterial({ color: '#8a8f96', roughness: 0.9, flatShading: true });

const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, TREE_CAP);
const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, TREE_CAP);
const rocks = new THREE.InstancedMesh(rockGeo, rockMat, ROCK_CAP);

const FLAT_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
const ONE = new THREE.Vector3(1, 1, 1);
const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();

[ground, sand, water, trunks, canopies, rocks].forEach(m => {
  m.castShadow = m !== ground && m !== sand && m !== water;
  m.receiveShadow = true;
  m.frustumCulled = false;
  scene.add(m);
});

function groundType(moisture) {
  if (moisture > 0.72) return 'water';
  if (moisture > 0.67) return 'sand';
  return 'grass';
}
function groundColor(type, m, e) {
  if (type === 'water') return new THREE.Color(0.75 + e * 0.2, 0.85, 1.0);
  if (type === 'sand') return new THREE.Color(0.8 + e * 0.15, 0.76 + e * 0.15, 0.6 + e * 0.1);
  const lush = (m - 0.3) / 0.4;
  const g = 0.35 + lush * 0.5;
  return new THREE.Color(0.3 + g * 0.25, 0.55 + g * 0.4, 0.2 + g * 0.15).multiplyScalar(0.8 + e * 0.4);
}

function syncTerrain(cx, cy) {
  const R = RENDER_RADIUS;
  const gArr = [], sArr = [], wArr = [], tArr = [], rArr = [];
  for (let y = cy - R; y <= cy + R; y++) {
    for (let x = cx - R; x <= cx + R; x++) {
      const m = fbm(x * 0.07, y * 0.07, 4);
      const e = fbm(x * 0.12 + 137, y * 0.12 + 137, 3);
      const type = groundType(m);
      const col = groundColor(type, m, e);
      (type === 'water' ? wArr : type === 'sand' ? sArr : gArr).push({ x, y, col });

      if (type === 'grass') {
        const h = hash2(x * 3 + 11, y * 3 + 7);
        if (h < 0.10 && m > 0.32 && m < 0.7) {
          tArr.push({ x, y, jx: hash2(x * 13, y * 13) - 0.5, jz: hash2(x * 31, y * 31) - 0.5, sc: 0.8 + hash2(x * 5, y * 5) * 0.7 });
        } else if (h > 0.94) {
          rArr.push({ x, y, jx: hash2(x * 17, y * 17) - 0.5, jz: hash2(x * 23, y * 23) - 0.5, rot: hash2(x, y) * Math.PI * 2, sc: 0.6 + hash2(x * 3, y * 3) * 0.8 });
        }
      }
    }
  }

  const fillPlanes = (mesh, arr) => {
    for (let i = 0; i < arr.length; i++) {
      _p.set(arr[i].x, 0, arr[i].y);
      _m.compose(_p, FLAT_Q, ONE);
      mesh.setMatrixAt(i, _m);
      mesh.setColorAt(i, arr[i].col);
    }
    mesh.count = arr.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
  fillPlanes(ground, gArr);
  fillPlanes(sand, sArr);
  fillPlanes(water, wArr);

  for (let i = 0; i < tArr.length; i++) {
    const t = tArr[i];
    _p.set(t.x + t.jx, 0.45, t.y + t.jz);
    _m.compose(_p, _q.identity(), ONE);
    trunks.setMatrixAt(i, _m);

    _p.set(t.x + t.jx, 1.35, t.y + t.jz);
    _s.setScalar(t.sc);
    _m.compose(_p, _q.identity(), _s);
    canopies.setMatrixAt(i, _m);
    canopies.setColorAt(i, new THREE.Color(0.18 + hash2(t.x * 7, t.y * 7) * 0.15, 0.4 + hash2(t.x * 11, t.y * 11) * 0.3, 0.12));
  }
  trunks.count = canopies.count = tArr.length;
  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  canopies.instanceColor.needsUpdate = true;

  for (let i = 0; i < rArr.length; i++) {
    const r = rArr[i];
    _p.set(r.x + r.jx, 0.18, r.y + r.jz);
    _q.setFromEuler(new THREE.Euler(0, r.rot, 0));
    _s.setScalar(r.sc);
    _m.compose(_p, _q, _s);
    rocks.setMatrixAt(i, _m);
  }
  rocks.count = rArr.length;
  rocks.instanceMatrix.needsUpdate = true;
}

// --- Fruit (good + poison) ---
const fruitGoodGeo = new THREE.SphereGeometry(0.4, 24, 24);
const fruitGoodMat = new THREE.MeshStandardMaterial({ color: '#ff5c3a', emissive: '#ff2e00', emissiveIntensity: 1.4, roughness: 0.2 });
const fruitPoisonGeo = new THREE.IcosahedronGeometry(0.42, 1);
const fruitPoisonMat = new THREE.MeshStandardMaterial({ color: '#1a0505', emissive: '#7a0000', emissiveIntensity: 1.1, roughness: 0.3, flatShading: true });

const fruits = new Map();

function makeFruit(kind) {
  const good = kind === 'good';
  const m = new THREE.Mesh(good ? fruitGoodGeo : fruitPoisonGeo, good ? fruitGoodMat : fruitPoisonMat);
  m.castShadow = true;
  m.userData.kind = kind;
  return m;
}
function spawnFruitAt(x, y, kind) {
  const key = x + ',' + y;
  if (fruits.has(key)) return;
  const m = makeFruit(kind);
  m.position.set(x, 0.5, y);
  scene.add(m);
  fruits.set(key, { x, y, kind, mesh: m });
}
function removeFruit(key) {
  const f = fruits.get(key);
  if (f) { scene.remove(f.mesh); fruits.delete(key); }
}
function cellFree(x, y) {
  if (snake.some(s => s.x === x && s.y === y)) return false;
  if (fruits.has(x + ',' + y)) return false;
  if (hunters.some(h => h.cell.x === x && h.cell.y === y)) return false;
  return true;
}
function syncFruit(cx, cy) {
  for (const [key, f] of fruits) {
    if (Math.abs(f.x - cx) > FRUIT_DESPAWN || Math.abs(f.y - cy) > FRUIT_DESPAWN) removeFruit(key);
  }
  const count = kind => [...fruits.values()].filter(f => f.kind === kind).length;
  let good = count('good'), poison = count('poison');
  let guard = 0;
  while ((good < FRUIT_GOOD || poison < FRUIT_POISON) && guard++ < 500) {
    const ang = Math.random() * Math.PI * 2;
    const rad = FRUIT_RING_MIN + Math.random() * (FRUIT_RING_MAX - FRUIT_RING_MIN);
    const x = Math.round(cx + Math.cos(ang) * rad);
    const y = Math.round(cy + Math.sin(ang) * rad);
    if (!cellFree(x, y)) continue;
    const kind = good < FRUIT_GOOD ? 'good' : 'poison';
    spawnFruitAt(x, y, kind);
    if (kind === 'good') good++; else poison++;
  }
}

// --- Hunters (minecraft-style people, now hostile) ---
const SKIN = ['#f1c27d', '#e0ac69', '#8d5524', '#c68642', '#ffdbac'];
const SHIRT = ['#e74c3c', '#3498db', '#f1c40f', '#9b59b6', '#1abc9c', '#e67e22'];
const PANTS = ['#34495e', '#2c3e50', '#5d4037', '#455a64'];
const HAIR = ['#3a2a1a', '#1a1a1a', '#5b3a1a'];
function pick(a) { return a[Math.floor(Math.random() * a.length)]; }

function buildVillager() {
  const g = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: pick(SKIN), roughness: 0.6 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: pick(SHIRT), roughness: 0.7 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: pick(PANTS), roughness: 0.7 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#111111' });

  const legGeo = new THREE.BoxGeometry(0.14, 0.22, 0.14);
  const legL = new THREE.Mesh(legGeo, pantsMat); legL.position.set(-0.09, 0.11, 0);
  const legR = new THREE.Mesh(legGeo, pantsMat); legR.position.set(0.09, 0.11, 0);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.26, 0.16), shirtMat); body.position.y = 0.35;
  const armGeo = new THREE.BoxGeometry(0.1, 0.24, 0.1);
  const armL = new THREE.Mesh(armGeo, shirtMat); armL.position.set(-0.22, 0.36, 0);
  const armR = new THREE.Mesh(armGeo, shirtMat); armR.position.set(0.22, 0.36, 0);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), skinMat); head.position.y = 0.62;
  const eyeGeo = new THREE.BoxGeometry(0.05, 0.05, 0.02);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat); eyeL.position.set(-0.05, 0.64, 0.125);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat); eyeR.position.set(0.05, 0.64, 0.125);
  const hair = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.06, 0.26), new THREE.MeshStandardMaterial({ color: pick(HAIR) }));
  hair.position.y = 0.76;
  g.add(legL, legR, body, armL, armR, head, eyeL, eyeR, hair);
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

let hunters = [];
let boss = null;
let nextBossAt = 40;

// --- Yuka-backed hunters: steering + FSM + vision/memory + A* + fuzzy threat ---
const CONTACT_NORMAL = 0.95;
const CONTACT_BOSS = 1.7;
const HUNTER_MAXSPEED = 4.2;
const BOSS_MAXSPEED = 3.2;
const VISION_RANGE = 16;
const MEMORY_SPAN = 2.5;

// Shared "evader" entity representing the snake head to Yuka.
const headAgent = new MovingEntity();
const _headPoint = new YVec();
let _lastHeadX = 0, _lastHeadZ = 0;

// FSM states just record the current mode on the hunter (owner).
class ModeState extends State {
  constructor(id) { super(); this.id = id; }
  execute(owner) { owner.mode = this.id; }
}

// Fuzzy "flee vs engage" decision from size advantage + distance.
const fuzzyMod = (() => {
  const m = new FuzzyModule();
  const rel = new FuzzyVariable();
  rel.add(new LeftShoulderFuzzySet(-20, -20, 0));   // snake weaker
  rel.add(new RightShoulderFuzzySet(0, 20, 20));    // snake stronger
  m.addFLV('relative', rel);
  const dist = new FuzzyVariable();
  dist.add(new LeftShoulderFuzzySet(0, 0, 12));     // near
  dist.add(new RightShoulderFuzzySet(8, 25, 25));   // far
  m.addFLV('distance', dist);
  const out = new FuzzyVariable();
  out.add(new LeftShoulderFuzzySet(0, 0, 0.5));     // engage
  out.add(new RightShoulderFuzzySet(0.5, 1, 1));    // retreat
  m.addFLV('flee', out);
  m.addRule(new FuzzyRule(rel.fuzzySets[1], out.fuzzySets[1]));                       // stronger -> retreat
  m.addRule(new FuzzyRule(new FuzzyAND(rel.fuzzySets[0], dist.fuzzySets[0]), out.fuzzySets[0])); // weaker+near -> engage
  m.addRule(new FuzzyRule(dist.fuzzySets[1], out.fuzzySets[1]));                      // far -> retreat
  return m;
})();

function evalFlee(adv, d) {
  const a = Math.max(-20, Math.min(20, adv));
  const dd = Math.max(0, Math.min(25, d));
  fuzzyMod.fuzzify('relative', a);
  fuzzyMod.fuzzify('distance', dd);
  return fuzzyMod.defuzzify('flee');
}

// Deterministic, A* grid pathfinding (water blocked) over a local window.
function cellPassable(x, y) {
  return groundType(fbm(x * 0.07, y * 0.07, 4)) !== 'water';
}
// Trees/rocks (matching the props syncTerrain draws) block line of sight.
function cellBlocksSight(x, y) {
  const m = fbm(x * 0.07, y * 0.07, 4);
  if (groundType(m) !== 'grass') return false;
  const h = hash2(x * 3 + 11, y * 3 + 7);
  if (h < 0.10 && m > 0.32 && m < 0.7) return true;
  if (h > 0.94) return true;
  return false;
}
function hasLineOfSight(ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const dist = Math.hypot(dx, dz);
  const steps = Math.ceil(dist);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (cellBlocksSight(Math.round(ax + dx * t), Math.round(az + dz * t))) return false;
  }
  return true;
}
function findPath(sx, sy, tx, ty) {
  const R = 14;
  const minX = Math.min(sx, tx) - R, maxX = Math.max(sx, tx) + R;
  const minY = Math.min(sy, ty) - R, maxY = Math.max(sy, ty) + R;
  const key = (x, y) => x + ',' + y;
  const startKey = key(sx, sy);
  const gScore = new Map([[startKey, 0]]);
  const came = new Map();
  const open = [{ x: sx, y: sy, f: Math.hypot(sx - tx, sy - ty) }];
  const closed = new Set();
  const H = (x, y) => Math.hypot(x - tx, y - ty);
  let iter = 0;
  while (open.length && iter++ < 5000) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const cur = open.splice(bi, 1)[0];
    const ck = key(cur.x, cur.y);
    if (cur.x === tx && cur.y === ty) {
      const path = [];
      let k = ck;
      while (k !== startKey && came.has(k)) {
        const parts = k.split(',');
        path.push({ x: +parts[0], z: +parts[1] });
        k = came.get(k);
      }
      return path.reverse();
    }
    if (closed.has(ck)) continue;
    closed.add(ck);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (nx < minX || nx > maxX || ny < minY || ny > maxY) continue;
      if (!cellPassable(nx, ny)) continue;
      const nk = key(nx, ny);
      if (closed.has(nk)) continue;
      const ng = (gScore.get(ck) ?? Infinity) + 1;
      if (ng < (gScore.get(nk) ?? Infinity)) {
        gScore.set(nk, ng);
        came.set(nk, ck);
        open.push({ x: nx, y: ny, f: ng + H(nx, ny) });
      }
    }
  }
  return [];
}

function createHunter(size, isBoss, radiusMin = 12, radiusMax = 20, classId = null) {
  const group = buildVillager();
  const scale = 1.6;
  group.scale.setScalar(scale);

  let cell = { x: 0, y: 0 };
  let tries = 0;
  do {
    const ang = Math.random() * Math.PI * 2;
    const rad = radiusMin + Math.random() * (radiusMax - radiusMin);
    cell = { x: Math.round(snake[0].x + Math.cos(ang) * rad), y: Math.round(snake[0].y + Math.sin(ang) * rad) };
    tries++;
  } while (tries < 100 && !cellFree(cell.x, cell.y));

  scene.add(group);

  const cid = classId || ['runner', 'warden', 'mender', 'trapper'][Math.floor(Math.random() * 4)];
  const cls = CLASSES[cid];

  const vehicle = new Vehicle();
  vehicle.position.set(cell.x, 0, cell.y);
  vehicle.maxSpeed = cls.speed;
  vehicle.maxForce = 22;
  vehicle.updateOrientation = true;

  const wander = new WanderBehavior(2, 4, 4);
  const seek = new SeekBehavior();
  const evade = new EvadeBehavior(headAgent, 16, 1.2);
  const separation = new SeparationBehavior();
  separation.weight = 1.4;
  vehicle.steering.add(wander).add(seek).add(evade).add(separation);

  const vision = new Vision(vehicle);
  vision.range = VISION_RANGE;
  vision.fieldOfView = 2.5;

  const memory = new MemorySystem(vehicle);
  memory.memorySpan = MEMORY_SPAN;
  memory.createRecord(headAgent);

  const machine = new StateMachine();
  machine.owner = null;
  const h = {
    group, vehicle, size, level: 1, isBoss,
    wander, seek, evade, separation, vision, memory, machine,
    mode: 'patrol', cell: { x: cell.x, y: cell.y },
    nextPathAt: 0, path: [], dead: false,
    slotAngle: Math.random() * Math.PI * 2,
    classId: cid, maxHp: cls.hp, hp: cls.hp, dps: cls.dps
  };
  machine.owner = h;
  machine.add('patrol', new ModeState('patrol'));
  machine.add('chase', new ModeState('chase'));
  machine.add('flee', new ModeState('flee'));
  machine.changeTo('chase');

  h.wander.active = false;
  h.seek.active = true;
  h.evade.active = false;

  group.position.set(cell.x, 0, cell.y);
  return h;
}

function spawnHostPlayer(rMin = 4, rMax = 7) {
  const h = createHunter(6, false, rMin, rMax, profile.classId || 'runner');
  h.human = true;
  h.peerId = 'host';
  h.wander.active = false;
  h.seek.active = true;
  h.evade.active = false;
  hunters.push(h);
  humanHunters.set('host', h);
  hostHunter = h;
  return h;
}

function syncHunters(cx, cy) {
  for (let i = hunters.length - 1; i >= 0; i--) {
    const h = hunters[i];
    if (h.human) continue;
    if (Math.abs(h.cell.x - cx) > 40 || Math.abs(h.cell.y - cy) > 40) {
      scene.remove(h.group);
      hunters.splice(i, 1);
    }
  }
  let aiCount = 0;
  for (const h of hunters) if (!h.human) aiCount++;
  while (aiCount < HUNTER_COUNT) {
    const target = snake.length + Math.floor(Math.random() * 6 - 2);
    hunters.push(createHunter(Math.max(3, target), false));
    aiCount++;
  }
}

function updateHunters(gdt) {
  const head = segments[0].position;
  const hx = head.x, hz = head.z;

  headAgent.position.set(hx, 0, hz);
  headAgent.velocity.set(
    gdt > 0 ? (hx - _lastHeadX) / gdt : 0,
    0,
    gdt > 0 ? (hz - _lastHeadZ) / gdt : 0
  );
  _lastHeadX = hx; _lastHeadZ = hz;

  _headPoint.set(hx, 0, hz);
  const hidden = isHidden();
  const all = boss ? hunters.concat([boss]) : hunters.slice();
  const vehicles = all.map(h => h.vehicle);

  for (const h of all) {
    if (h.dead) continue;
    if (h.human) {
      // Human-controlled hunter: movement comes from the remote player's input.
      const inp = remoteInputs.get(h.peerId) || { x: 0, z: 0 };
      h.wander.active = false;
      h.evade.active = false;
      h.seek.active = true;
      const sp = Math.hypot(inp.x, inp.z);
      if (sp > 0.01) {
        h.seek.target.set(h.vehicle.position.x + (inp.x / sp) * 3, 0, h.vehicle.position.z + (inp.z / sp) * 3);
      } else {
        h.seek.target.set(h.vehicle.position.x, 0, h.vehicle.position.z);
      }
      h.vehicle.neighbors = vehicles.filter(v => v !== h.vehicle);
      continue;
    }
    const rec = h.memory.getRecord(headAgent);
    rec.visible = true;
    rec.timeLastSensed = gameTime;
    rec.lastSensedPosition.copy(_headPoint);
    const targetPoint = _headPoint;
    const dist = Math.hypot(targetPoint.x - h.vehicle.position.x, targetPoint.z - h.vehicle.position.z);

    // PvE: hunters always press the attack on the serpent (flank when close).
    if (!h.machine.in('chase')) h.machine.changeTo('chase');
    h.machine.update();
    const mode = h.mode;

    h.wander.active = false;
    h.seek.active = true;
    h.evade.active = false;

    if (mode === 'chase') {
      let gx = targetPoint.x, gz = targetPoint.z;
      if (dist < 12) {
        const ang = h.slotAngle + gameTime * 0.35;
        gx = targetPoint.x + Math.cos(ang) * 1.6;
        gz = targetPoint.z + Math.sin(ang) * 1.6;
      }
      const tx = Math.round(gx);
      const tz = Math.round(gz);
      if (gameTime >= h.nextPathAt) {
        h.path = findPath(Math.round(h.vehicle.position.x), Math.round(h.vehicle.position.z), tx, tz);
        h.nextPathAt = gameTime + 0.35;
      }
      let wp;
      if (h.path.length) wp = h.path[Math.min(3, h.path.length - 1)];
      else wp = { x: tx, z: tz };
      h.seek.target.set(wp.x, 0, wp.z);
    }

    h.vehicle.neighbors = vehicles.filter(v => v !== h.vehicle);
  }

  for (const h of all) {
    if (h.dead) continue;
    h.vehicle.update(gdt);

    const v = h.vehicle;
    h.group.position.set(v.position.x, 0, v.position.z);
    const sp = v.getSpeed();
    if (sp > 0.05) h.group.rotation.y = Math.atan2(v.velocity.x, v.velocity.z);
    h.group.position.y = Math.abs(Math.sin(gameTime * 8 + v.position.x)) * 0.05;

    h.cell.x = Math.round(v.position.x);
    h.cell.y = Math.round(v.position.z);
  }
}

function resolveContact(h) {
  if (h.dead) return;
  if (isHidden()) return;
  if (snake.length > h.size) {
    eatHunter(h);
  } else if (!isActive('shield')) {
    gameOver();
  }
}

function eatHunter(h) {
  h.dead = true;
  score += h.size * (h.isBoss ? 5 : 2);
  pendingGrowth += h.size;
  scoreEl.textContent = 'Score: ' + score;
  spawnBurst(new THREE.Vector3(h.cell.x, 0.8, h.cell.y), h.isBoss ? 0xffd23a : 0x4dff88, h.isBoss ? 120 : 50, 7, 1);
  addShake(h.isBoss ? 0.4 : 0.12);
  soundVillager();

  if (h.isBoss) {
    scene.remove(h.group);
    boss = null;
    nextBossAt = gameTime + 30;
  } else if (h.human) {
    const idx = hunters.indexOf(h);
    scene.remove(h.group);
    if (idx >= 0) hunters.splice(idx, 1);
    humanHunters.delete(h.peerId);
    remoteInputs.delete(h.peerId);
    setTimeout(() => {
      if (activePeers.has(h.peerId) && !humanHunters.has(h.peerId)) createHumanHunter(h.peerId);
    }, 1500);
  } else {
    const idx = hunters.indexOf(h);
    scene.remove(h.group);
    if (idx >= 0) hunters.splice(idx, 1);
    hunters.push(createHunter(Math.max(3, snake.length + Math.floor(Math.random() * 6 - 2)), false));
  }
}

// --- Power-ups ---
const POWERUP_DEFS = {
  speed: { color: 0xffd23a, name: 'Speed', dur: 6 },
  shield: { color: 0x4dd0ff, name: 'Shield', dur: 5 },
  frenzy: { color: 0xff4dc4, name: 'Frenzy', dur: 6 }
};
let powerup = null;
let nextPowerupAt = 12;

function spawnPowerup() {
  const type = pick(Object.keys(POWERUP_DEFS));
  const def = POWERUP_DEFS[type];
  let x = 0, y = 0, tries = 0;
  do {
    const ang = Math.random() * Math.PI * 2;
    const rad = 6 + Math.random() * 8;
    x = Math.round(snake[0].x + Math.cos(ang) * rad);
    y = Math.round(snake[0].y + Math.sin(ang) * rad);
    tries++;
  } while (tries < 100 && !cellFree(x, y));

  const mesh = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.4, 0),
    new THREE.MeshStandardMaterial({ color: def.color, emissive: def.color, emissiveIntensity: 1.6, roughness: 0.2 })
  );
  const light = new THREE.PointLight(def.color, 12, 6, 2);
  mesh.position.set(x, 0.7, y);
  mesh.add(light);
  scene.add(mesh);
  powerup = { type, mesh, cell: { x, y }, expiresAt: gameTime + 8 };
}
function removePowerup() { if (!powerup) return; scene.remove(powerup.mesh); powerup = null; }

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

// --- Glow trail (dimmed) ---
const trailHistory = [];
const trailGeo = new THREE.BufferGeometry();
const trailPositions = new Float32Array(TRAIL_LENGTH * 2 * 3);
const trailUVs = new Float32Array(TRAIL_LENGTH * 2 * 2);
const trailIndices = [];
for (let i = 0; i < TRAIL_LENGTH - 1; i++) {
  const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
  trailIndices.push(a, b, c, b, d, c);
}
trailGeo.setIndex(trailIndices);
trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3).setUsage(THREE.DynamicDrawUsage));
trailGeo.setAttribute('uv', new THREE.BufferAttribute(trailUVs, 2).setUsage(THREE.DynamicDrawUsage));

function makeTrailTexture() {
  const c = document.createElement('canvas');
  c.width = 16; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.12, 'rgba(255,255,255,0.25)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.06)');
  g.addColorStop(1, 'rgba(255,255,255,1)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 16, 128);
  return new THREE.CanvasTexture(c);
}

const trailMat = new THREE.MeshBasicMaterial({
  map: makeTrailTexture(), color: 0x2a7a3f, transparent: true,
  blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
});
const trail = new THREE.Mesh(trailGeo, trailMat);
trail.frustumCulled = false;
scene.add(trail);

function updateTrail() {
  const head = segments[0].position;
  trailHistory.push(new THREE.Vector3(head.x, 0.05, head.z));
  if (trailHistory.length > TRAIL_LENGTH) trailHistory.shift();
  const n = trailHistory.length;
  if (n < 2) return;
  let vi = 0;
  for (let i = 0; i < n; i++) {
    const p = trailHistory[i];
    const v = i / (n - 1);
    const w = TRAIL_WIDTH * Math.pow(1 - v, 1.6);
    const prevP = trailHistory[Math.max(0, i - 1)];
    const nextP = trailHistory[Math.min(n - 1, i + 1)];
    let dx = nextP.x - prevP.x, dz = nextP.z - prevP.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len; dz /= len;
    const px = -dz, pz = dx;
    trailPositions[vi++] = p.x + px * w; trailPositions[vi++] = p.y; trailPositions[vi++] = p.z + pz * w;
    trailPositions[vi++] = p.x - px * w; trailPositions[vi++] = p.y; trailPositions[vi++] = p.z - pz * w;
    trailUVs[i * 4 + 0] = 0; trailUVs[i * 4 + 1] = v;
    trailUVs[i * 4 + 2] = 1; trailUVs[i * 4 + 3] = v;
  }
  trailGeo.attributes.position.needsUpdate = true;
  trailGeo.attributes.uv.needsUpdate = true;
  trailGeo.setDrawRange(0, (n - 1) * 6);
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
const soundVillager = () => {
  blip({ freq: 523, dur: 0.08, type: 'triangle', vol: 0.12 });
  blip({ freq: 659, dur: 0.08, type: 'triangle', vol: 0.12, delay: 0.07 });
  blip({ freq: 784, endFreq: 1046, dur: 0.14, type: 'triangle', vol: 0.14, delay: 0.14 });
};
const soundPoison = () => blip({ freq: 180, endFreq: 40, dur: 0.4, type: 'sawtooth', vol: 0.2 });
const soundPowerup = () => {
  blip({ freq: 660, dur: 0.1, type: 'square', vol: 0.12 });
  blip({ freq: 880, dur: 0.1, type: 'square', vol: 0.12, delay: 0.08 });
  blip({ freq: 1320, dur: 0.16, type: 'square', vol: 0.12, delay: 0.16 });
};
const soundDeath = () => blip({ freq: 320, endFreq: 55, dur: 0.7, type: 'sawtooth', vol: 0.2 });
const soundHide = () => blip({ freq: 200, endFreq: 120, dur: 0.25, type: 'sine', vol: 0.1 });

// --- Game state ---
let snake = [];
let prev = [];
let dir = { x: 1, y: 0 };
let nextDir = { x: 1, y: 0 };
let score = 0;
let pendingGrowth = 0;
let best = Number(localStorage.getItem('snake3dBest') || 0);
let running = false;
let paused = false;
let acc = 0;
let gameTime = 0;
let timeScale = 1;
let shake = 0;
let fovPunch = 0;
let shieldFlash = 0;
let hideUntil = 0;
let hideCdUntil = 0;

const effects = { speed: 0, shield: 0, frenzy: 0 };
const clock = new THREE.Clock();

bestEl.textContent = 'Best: ' + best;

function isActive(name) { return effects[name] > gameTime; }
function isHidden() { return hideUntil > gameTime; }
function currentStepMs() { return STEP_MS / (isActive('speed') ? 2 : 1); }
function scoreMult() { return isActive('frenzy') ? 2 : 1; }
function addShake(amount) { shake = Math.max(shake, amount); }

function rebuildMeshes() {
  segments.forEach(s => scene.remove(s));
  segments = [];
  snake.forEach((cell, i) => {
    const m = i === 0 ? createHeadMesh() : createBodyMesh();
    m.position.copy(new THREE.Vector3(cell.x, SEGMENT_SIZE / 2 + 0.1, cell.y));
    scene.add(m);
    segments.push(m);
  });
}

function reset() {
  snake = [{ x: 0, y: 0 }, { x: -1, y: 0 }, { x: -2, y: 0 }, { x: -3, y: 0 }];
  prev = snake.map(s => ({ ...s }));
  dir = { x: 1, y: 0 };
  nextDir = { x: 1, y: 0 };
  score = 0;
  pendingGrowth = 0;
  acc = 0;
  gameTime = 0;
  timeScale = 1;
  shake = 0;
  fovPunch = 0;
  hideUntil = 0;
  hideCdUntil = 0;
  effects.speed = effects.shield = effects.frenzy = 0;
  scoreEl.textContent = 'Score: 0';
  statusEl.textContent = '';

  hunters.forEach(h => scene.remove(h.group));
  hunters = [];
  if (boss) { scene.remove(boss.group); boss = null; }
  nextBossAt = 40;
  _lastHeadX = snake[0].x;
  _lastHeadZ = snake[0].y;
  headAgent.velocity.set(0, 0, 0);

  for (const key of [...fruits.keys()]) removeFruit(key);
  removePowerup();
  nextPowerupAt = 12;

  trailHistory.length = 0;
  lastTerrainKey = '';
  lastHeadKey = '';

  rebuildMeshes();
  syncTerrain(snake[0].x, snake[0].y);
  syncFruit(snake[0].x, snake[0].y);
  syncHunters(snake[0].x, snake[0].y);
}

let lastTerrainKey = '';
let lastHeadKey = '';

function bossChooseDir() {
  const head = snake[0];
  const dirs = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }]
    .filter(d => !(d.x === -dir.x && d.y === -dir.y));
  // nearest alive hunter
  let target = null, best = Infinity;
  for (const h of hunters) {
    if (h.dead) continue;
    const d = Math.hypot(h.vehicle.position.x - head.x, h.vehicle.position.z - head.y);
    if (d < best) { best = d; target = h; }
  }
  const safe = dirs.filter(d => !snake.some((s, i) => i < snake.length - 1 && s.x === head.x + d.x && s.y === head.y + d.y));
  const pool = safe.length ? safe : dirs;
  if (!target) {
    nextDir = pool[Math.floor(Math.random() * pool.length)] || dir;
    return;
  }
  let bestDir = null, bestScore = Infinity;
  for (const d of pool) {
    const nx = head.x + d.x, ny = head.y + d.y;
    const dist = Math.hypot(nx - target.vehicle.position.x, ny - target.vehicle.position.z);
    if (dist < bestScore) { bestScore = dist; bestDir = d; }
  }
  if (bestDir) nextDir = bestDir;
}

function step() {
  bossChooseDir();
  prev = snake.map(s => ({ ...s }));
  dir = nextDir;

  const head = { x: snake[0].x + dir.x, y: snake[0].y + dir.y };
  const hitSelf = snake.some(s => s.x === head.x && s.y === head.y);
  if (hitSelf) return; // AI avoids self usually; skip a beat if cornered

  snake.unshift(head);
  segments.unshift(createHeadMesh());
  const oldHead = segments[1];
  oldHead.material = bodyMat;
  oldHead.rotation.y = 0;
  stripEyes(oldHead);
  scene.add(segments[0]);

  const headWorld = new THREE.Vector3(head.x, 0.5, head.y);

  const fk = head.x + ',' + head.y;
  if (fruits.has(fk)) {
    const f = fruits.get(fk);
    if (f.kind !== 'poison') {
      pendingGrowth++;
      bossHp = Math.min(bossMaxHp, bossHp + 20);
      bossMaxHp += 6;
      spawnBurst(headWorld, 0xff5c3a, 18, 4, 0.5);
      soundEat();
    }
    removeFruit(fk);
  }

  if (pendingGrowth > 0) {
    pendingGrowth--;
  } else {
    snake.pop();
    const tail = segments.pop();
    scene.remove(tail);
  }
}

// Melee combat between hunters and the serpent.
function resolveCombat(gdt) {
  if (phase !== 'playing' || outcome) return;
  for (const h of hunters) {
    if (h.dead) continue;
    let near = Infinity;
    for (let i = 0; i < segments.length; i++) {
      const s = segments[i].position;
      const d = Math.hypot(s.x - h.vehicle.position.x, s.z - h.vehicle.position.z);
      if (d < near) near = d;
    }
    if (near < BOSS_CONTACT) {
      bossHp -= (h.dps || 26) * gdt;
      h.hp -= BOSS_DPS * gdt;
      spawnBurst(new THREE.Vector3(h.vehicle.position.x, 0.9, h.vehicle.position.z), 0xff5533, 1, 3, 0.25);
      if (h.hp <= 0) { downHunter(h); continue; }
    } else {
      h.hp = Math.min(h.maxHp, h.hp + HUNTER_REGEN * gdt);
    }
    // Mender heals nearby allies
    if (h.classId === 'mender') {
      for (const o of hunters) {
        if (o === h || o.dead) continue;
        if (Math.hypot(o.vehicle.position.x - h.vehicle.position.x, o.vehicle.position.z - h.vehicle.position.z) < 4) {
          o.hp = Math.min(o.maxHp, o.hp + 10 * gdt);
        }
      }
    }
  }
  if (bossHp <= 0) { bossHp = 0; endGame(true); }
}

function downHunter(h) {
  h.dead = true;
  scene.remove(h.group);
  spawnBurst(new THREE.Vector3(h.vehicle.position.x, 0.8, h.vehicle.position.z), 0xff8855, 40, 6, 0.8);
  addShake(0.15);
  const idx = hunters.indexOf(h);
  if (idx >= 0) hunters.splice(idx, 1);
  if (h.human) {
    if (h.peerId === 'host') hostHunter = null;
    else humanHunters.delete(h.peerId);
    const pid = h.peerId;
    setTimeout(() => {
      if (phase !== 'playing') return;
      if (pid === 'host') spawnHostPlayer(10, 16);
      else if (mode === 'host' && activePeers.has(pid) && !humanHunters.has(pid)) createHumanHunter(pid);
    }, 3000);
  } else {
    setTimeout(() => { if (phase === 'playing') hunters.push(createHunter(6, false, 10, 18)); }, 4000);
  }
}

function endGame(win) {
  if (outcome) return;
  outcome = win ? 'win' : 'lose';
  running = false;
  phase = 'over';
  timeScale = 0.4;
  const title = win ? 'The Serpent is Slain!' : 'The Serpent Prevailed';
  const xp = win ? 120 : 40;
  overlayTitle.textContent = title;
  overlayText.textContent = win
    ? `Victory! Your party felled the serpent in Chapter ${chapter}. +${xp} XP.`
    : `The serpent endured. +${xp} XP for the attempt. Chapter ${chapter} awaits.`;
  lobbyEl.style.display = 'none';
  rolePicker.style.display = 'none';
  startBtn.textContent = mode === 'host' ? 'Back to Lobby' : 'Play Again';
  startBtn.style.display = '';
  overlay.classList.remove('hidden');
  awardXp(xp, win);
  if (win) chapter = Math.min(5, chapter + 1);
  if (mode === 'host') { sendResults(xp, win); sendHostState(); }
}

function gameOver() {
  if (!running) return;
  running = false;
  phase = 'over';
  timeScale = 0.22;
  addShake(0.6);
  fovPunch = -5;
  soundDeath();
  spawnBurst(new THREE.Vector3(segments[0].position.x, 0.6, segments[0].position.z), 0x4dff88, 80, 7, 1);
  if (score > best) {
    best = score;
    localStorage.setItem('snake3dBest', best);
    bestEl.textContent = 'Best: ' + best;
  }
  overlayTitle.textContent = 'Game Over';
  overlayText.textContent = `Score: ${score} · Best: ${best}`;
  lobbyEl.style.display = 'none';
  rolePicker.style.display = 'none';
  startBtn.textContent = mode === 'host' ? 'Back to Lobby' : 'Play Again';
  startBtn.style.display = '';
  overlay.classList.remove('hidden');
  if (mode === 'host') sendHostState();
}

function start() {
  if (mode === 'client') return;
  ensureAudio();
  if (mode === 'host') { enterLobby(true); return; }
  enterLobby(false);
  beginMatch(false);
}

function tryHide() {
  if (gameTime < hideCdUntil || isHidden()) return;
  hideUntil = gameTime + HIDE_DURATION;
  hideCdUntil = gameTime + HIDE_DURATION + HIDE_COOLDOWN;
  soundHide();
}

function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.05);
  const now = clock.elapsedTime;

  if (mode === 'client') { clientTick(dt, now); return; }

  timeScale += (1 - timeScale) * (1 - Math.exp(-dt * 3.5));
  const gdt = dt * timeScale;
  gameTime += gdt;

  if (mode !== 'client' && hostHunter && !hostHunter.dead) {
    remoteInputs.set('host', localInputVec());
  }

  if (mode === 'host' && phase === 'lobby' && !paused) {
    // Waiting room: let players move their hunters and test controls, no match logic.
    updateHunters(gdt);
    if (now - lastNetSend > 0.05) { lastNetSend = now; sendHostState(); }
  } else if (running && !paused) {
    acc += gdt * 1000;
    while (acc >= currentStepMs()) {
      acc -= currentStepMs();
      step();
      if (!running) break;
    }

    updateHunters(gdt);
    resolveCombat(gdt);

    // match timer
    if (phase === 'playing' && !outcome) {
      timeLeft -= gdt;
      if (timeLeft <= 0) { timeLeft = 0; endGame(false); }
    }

    const hk = snake[0].x + ',' + snake[0].y;
    if (hk !== lastHeadKey) {
      lastHeadKey = hk;
      syncFruit(snake[0].x, snake[0].y);
    }

    if (mode === 'host' && now - lastNetSend > 0.05) {
      lastNetSend = now;
      sendHostState();
    }
  }

  const tk = snake[0].x + ',' + snake[0].y;
  if (tk !== lastTerrainKey) {
    lastTerrainKey = tk;
    syncTerrain(snake[0].x, snake[0].y);
  }

  const t = running ? Math.min(acc / currentStepMs(), 1) : 1;
  for (let i = 0; i < segments.length; i++) {
    const fromCell = prev[i] ?? snake[i + 1] ?? snake[i];
    const toCell = snake[i];
    segments[i].position.lerpVectors(
      new THREE.Vector3(fromCell.x, SEGMENT_SIZE / 2 + 0.1, fromCell.y),
      new THREE.Vector3(toCell.x, SEGMENT_SIZE / 2 + 0.1, toCell.y),
      t
    );
  }
  segments[0].rotation.y = Math.atan2(dir.x, dir.y);

  const hiding = isHidden();
  segments.forEach(s => { s.material.transparent = hiding; s.material.opacity = hiding ? 0.35 : 1; });
  if (hiding) segments.forEach(s => s.position.y -= 0.35);

  for (const [, f] of fruits) {
    f.mesh.rotation.y += dt * 1.5;
    f.mesh.position.y = 0.5 + Math.sin(now * 4 + f.x) * 0.08;
  }

  if (powerup) {
    powerup.mesh.position.y = 0.7 + Math.sin(now * 3) * 0.12;
    powerup.mesh.rotation.y += dt * 2;
  }

  updateParticles(gdt);
  updateTrail();

  shieldFlash = Math.max(0, shieldFlash - dt);
  headMat.emissiveIntensity = 0.5;
  bloom.strength = 0.9 + shieldFlash * 1.6;

  // Camera follows the local hunter (PvE); fall back to the serpent.
  const focus = (hostHunter && !hostHunter.dead) ? hostHunter.vehicle.position : segments[0].position;
  sun.position.set(focus.x + 15, 25, focus.z + 12);
  sun.target.position.set(focus.x, 0, focus.z);
  sun.target.updateMatrixWorld();

  const camTarget = new THREE.Vector3(focus.x, 0.6, focus.z);
  const desired = camTarget.clone().add(new THREE.Vector3(0, 14, 11));
  camera.position.lerp(desired, 1 - Math.exp(-dt * 6));
  if (shake > 0.001) {
    camera.position.x += (Math.random() - 0.5) * shake;
    camera.position.y += (Math.random() - 0.5) * shake;
    camera.position.z += (Math.random() - 0.5) * shake;
    shake *= Math.exp(-dt * 7);
  }
  fovPunch += (0 - fovPunch) * (1 - Math.exp(-dt * 5));
  camera.fov = BASE_FOV + fovPunch;
  camera.updateProjectionMatrix();
  camera.lookAt(camTarget);

  updateWeather(dt, now);
  updateBossHud();
  statusEl.textContent = phase === 'lobby'
    ? 'LOBBY — Chapter ' + chapter
    : (hostHunter ? (CLASSES[hostHunter.classId]?.name || '') : '');

  composer.render();
}

// --- Host / client networking ---
const CLIENT_KEYS = {
  ArrowUp: 'up', w: 'up', ArrowDown: 'down', s: 'down',
  ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right'
};
function sendClientInput() {
  let x = 0, z = 0;
  if (keysHeld.has('left')) x -= 1;
  if (keysHeld.has('right')) x += 1;
  if (keysHeld.has('up')) z -= 1;
  if (keysHeld.has('down')) z += 1;
  net.send({ t: 'input', dir: { x, z } });
}

function localInputVec() {
  let x = 0, z = 0;
  if (keysHeld.has('left')) x -= 1;
  if (keysHeld.has('right')) x += 1;
  if (keysHeld.has('up')) z -= 1;
  if (keysHeld.has('down')) z += 1;
  return { x, z };
}

function fmtTime(s) {
  s = Math.max(0, Math.ceil(s));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

function updateBossHud() {
  if (!bossHud) return;
  const on = mode === 'client'
    ? (clientPhase === 'playing' || clientPhase === 'lobby')
    : (phase === 'playing' || phase === 'lobby');
  bossHud.style.display = on ? 'block' : 'none';
  const pct = bossMaxHp > 0 ? Math.max(0, bossHp / bossMaxHp) : 0;
  bossFill.style.width = (pct * 100).toFixed(1) + '%';
  timerEl.textContent = fmtTime(timeLeft);
  bossPct.textContent = Math.round(pct * 100) + '%';
}

function awardXp(xp, win) {
  profile.xp = (profile.xp || 0) + xp;
  if (win) profile.wins = (profile.wins || 0) + 1;
  while (profile.xp >= profile.level * 100) { profile.xp -= profile.level * 100; profile.level++; }
  try { localStorage.setItem('serpentProfile', JSON.stringify(profile)); } catch { /* ignore */ }
}

function sendResults(xp, win) {
  net.send({ t: 'result', xp, win });
}

function sendHostState() {
  if (mode !== 'host') return;
  const state = {
    running,
    phase,
    chapter,
    bossHp,
    bossMaxHp,
    timeLeft,
    outcome,
    score,
    players: [...activePeers],
    dir: [dir.x, dir.y],
    segs: snake.map(s => [s.x, s.y]),
    fruits: [...fruits.values()].map(f => [f.x, f.y, f.kind === 'poison' ? 1 : 0]),
    hunters: hunters.filter(h => !h.dead).map(h => [
      Math.round(h.vehicle.position.x * 100) / 100,
      Math.round(h.vehicle.position.z * 100) / 100,
      h.size, h.isBoss ? 1 : 0,
      h.human ? h.peerId : null,
      Math.round((h.hp / h.maxHp) * 100),
      h.classId || 'runner'
    ])
  };
  net.send({ t: 'state', state });
}

function createHumanHunter(peerId) {
  const prof = peerProfiles.get(peerId);
  const cid = (prof && prof.classId) || 'runner';
  const h = createHunter(Math.max(6, snake.length + 2), false, 5, 9, cid);
  h.human = true;
  h.peerId = peerId;
  h.profileName = prof ? prof.name : peerId;
  h.wander.active = false;
  h.seek.active = true;
  h.evade.active = false;
  hunters.push(h);
  humanHunters.set(peerId, h);
  return h;
}

function removeHumanHunter(peerId) {
  const h = humanHunters.get(peerId);
  humanHunters.delete(peerId);
  remoteInputs.delete(peerId);
  if (!h) return;
  scene.remove(h.group);
  const i = hunters.indexOf(h);
  if (i >= 0) hunters.splice(i, 1);
}

function showOverlay(title, text, showLobby, showStart) {
  overlayTitle.textContent = title;
  if (text !== undefined) overlayText.textContent = text;
  lobbyEl.style.display = showLobby ? 'flex' : 'none';
  rolePicker.style.display = 'none';
  startBtn.style.display = showStart ? '' : 'none';
  overlay.classList.remove('hidden');
}

async function computeJoinUrl(room) {
  const q = '?room=' + room;
  const hn = location.hostname;
  if (hn && hn !== 'localhost' && hn !== '127.0.0.1') {
    return location.origin + '/' + q;
  }
  try {
    const info = await (await fetch('/netinfo')).json();
    const pick = info.urls.find(u => u.tail) || info.urls[0];
    if (pick) return `http://${pick.address}:${info.port}/${q}`;
  } catch { /* fall through */ }
  return location.origin + '/' + q;
}

function showJoinQR(room) {
  qrPanel.style.display = 'block';
  qrUrl.textContent = 'Generating…';
  computeJoinUrl(room).then(url => {
    qrUrl.textContent = url;
    QRCode.toCanvas(qrCanvas, url, {
      width: 220, margin: 1,
      color: { dark: '#0a0c10', light: '#ffffff' }
    }, err => { if (err) qrUrl.textContent = 'QR error'; });
  });
}
qrClose.addEventListener('click', () => { qrPanel.style.display = 'none'; });

function showRolePicker() {
  overlayTitle.textContent = 'Room ' + roomCode;
  overlayText.textContent = 'Name yourself, pick a class, then join the hunt';
  lobbyEl.style.display = 'none';
  startBtn.style.display = 'none';
  rolePicker.style.display = 'flex';
  if (nameInput) nameInput.value = profile.name || '';
  if (classSel) classSel.value = profile.classId || 'runner';
  overlay.classList.remove('hidden');
}

function enterClientRole(role) {
  clientRole = role;
  clientView = 'fpv';
  const nm = (nameInput.value || '').trim() || 'Hunter';
  const cid = classSel.value || 'runner';
  profile.name = nm;
  profile.classId = cid;
  try { localStorage.setItem('serpentProfile', JSON.stringify(profile)); } catch { /* ignore */ }
  net.send({ t: 'role', role, name: nm, classId: cid });
  rolePicker.style.display = 'none';
  overlay.classList.add('hidden');
  touchpad.style.display = role === 'hunter' ? 'grid' : 'none';
  viewToggle.style.display = role === 'hunter' ? 'block' : 'none';
  viewToggle.textContent = 'View: FPV';
}

function updateClientFacing() {
  let fx = 0, fz = 0;
  if (keysHeld.has('left')) fx -= 1;
  if (keysHeld.has('right')) fx += 1;
  if (keysHeld.has('up')) fz -= 1;
  if (keysHeld.has('down')) fz += 1;
  if (fx || fz) {
    const l = Math.hypot(fx, fz);
    clientFacing.set(fx / l, 0, fz / l);
  }
}
viewToggle.addEventListener('click', () => {
  clientView = clientView === 'fpv' ? 'orbit' : 'fpv';
  viewToggle.textContent = 'View: ' + (clientView === 'fpv' ? 'FPV' : '3rd');
});

roleHunterBtn.addEventListener('click', () => enterClientRole('hunter'));
roleSpectateBtn.addEventListener('click', () => enterClientRole('spectator'));

// On-screen D-pad for touch devices (sends the same input as WASD/arrows).
document.querySelectorAll('#touchpad .pad').forEach(btn => {
  const d = btn.dataset.dir;
  const press = e => {
    e.preventDefault();
    try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (!keysHeld.has(d)) { keysHeld.add(d); sendClientInput(); }
    btn.classList.add('active');
  };
  const release = e => {
    e.preventDefault();
    if (keysHeld.has(d)) { keysHeld.delete(d); sendClientInput(); }
    btn.classList.remove('active');
  };
  btn.addEventListener('pointerdown', press);
  btn.addEventListener('pointerup', release);
  btn.addEventListener('pointercancel', release);
  btn.addEventListener('pointerleave', release);
});

function startLocal() {
  ensureAudio();
  mode = 'local';
  hostPanel.style.display = 'none';
  touchpad.style.display = 'none';
  viewToggle.style.display = 'none';
  roomLine.textContent = '';
  enterLobby(false);
  beginMatch(false);
}

function startHost() {
  ensureAudio();
  mode = 'host';
  phase = 'lobby';
  running = false;
  roomLine.textContent = 'Connecting…';
  net.connect()
    .then(() => net.send({ t: 'host' }))
    .catch(() => { roomLine.textContent = 'No server — run: npm start'; });
}

function setupBossSnake(len) {
  snake = [];
  for (let i = 0; i < len; i++) snake.push({ x: -i, y: 0 });
  prev = snake.map(s => ({ ...s }));
  dir = { x: 1, y: 0 };
  nextDir = { x: 1, y: 0 };
}

function enterLobby(showHostUI = true) {
  phase = 'lobby';
  running = false;
  paused = false;
  acc = 0;
  score = 0;
  pendingGrowth = 0;
  outcome = null;
  bossMaxHp = BOSS_BASE_HP;
  bossHp = bossMaxHp;
  timeLeft = MATCH_TIME;
  setupBossSnake(8);
  hunters.forEach(h => scene.remove(h.group));
  hunters = [];
  humanHunters.clear();
  hostHunter = null;
  if (boss) { scene.remove(boss.group); boss = null; }
  for (const key of [...fruits.keys()]) removeFruit(key);
  removePowerup();
  trailHistory.length = 0;
  rebuildMeshes();
  syncTerrain(0, 0);
  spawnHostPlayer(4, 7);
  for (const [id, role] of peerRoles) {
    if (role === 'hunter' && !humanHunters.has(id)) createHumanHunter(id);
  }
  overlay.classList.add('hidden');
  bossHud.style.display = 'block';
  if (showHostUI) {
    hostPanel.style.display = 'block';
    hostRoomEl.textContent = roomCode;
    if (hostClass) hostClass.value = profile.classId || 'runner';
    updateHostPanel();
  } else {
    hostPanel.style.display = 'none';
  }
  statusEl.textContent = 'LOBBY — Chapter ' + chapter + ': The Coiled Serpent';
}

function beginMatch(fromHost = true) {
  if (phase !== 'lobby') return;
  phase = 'playing';
  running = true;
  paused = false;
  acc = 0;
  outcome = null;
  bossMaxHp = BOSS_BASE_HP + (chapter - 1) * 350;
  bossHp = bossMaxHp;
  timeLeft = MATCH_TIME;
  setupBossSnake(16 + (chapter - 1) * 4);
  while (hunters.filter(h => !h.human).length < 3) hunters.push(createHunter(6, false, 10, 18));
  syncFruit(0, 0);
  hostPanel.style.display = 'none';
  bossHud.style.display = 'block';
  statusEl.textContent = mode === 'host' ? 'ROOM ' + roomCode : '';
  if (mode === 'host' && fromHost) sendHostState();
}

function updateHostPanel() {
  if (!hostPanel) return;
  const names = [...humanHunters.values()].map(h => h.peerId === 'host' ? 'You' : (h.profileName || h.peerId));
  hostPlayersEl.textContent = 'Players: ' + (1 + activePeers.size) + (names.length ? ' — ' + names.join(', ') : '');
  beginBtn.disabled = humanHunters.size < 1;
}

function startJoin(joinCode) {
  ensureAudio();
  const code = (joinCode || prompt('Enter room code (e.g. ABCD)') || '').trim().toUpperCase();
  if (!code) return;
  mode = 'client';
  clientRole = null;
  hostPanel.style.display = 'none';
  viewToggle.style.display = 'none';
  touchpad.style.display = 'none';
  // clear any local preview world before mirroring the host
  hunters.forEach(h => scene.remove(h.group));
  hunters = [];
  humanHunters.clear();
  activePeers.clear();
  remoteInputs.clear();
  if (boss) { scene.remove(boss.group); boss = null; }
  for (const key of [...fruits.keys()]) removeFruit(key);
  removePowerup();
  segments.forEach(s => scene.remove(s));
  segments = [];
  clientHunterMeshes.forEach(g => scene.remove(g));
  clientHunterMeshes = [];
  if (clientPowerupMesh) { scene.remove(clientPowerupMesh); clientPowerupMesh = null; }
  trailHistory.length = 0;
  lastTerrainKey = '';
  roomLine.textContent = 'Connecting…';
  net.connect()
    .then(() => net.send({ t: 'join', room: code }))
    .catch(() => { roomLine.textContent = 'No server — run: npm start'; });
}

net.on('hosted', m => {
  roomCode = m.room;
  myId = m.id;
  if (playersEl) playersEl.textContent = 'Players: 0';
  showJoinQR(m.room);
  enterLobby();
});
net.on('joined', m => {
  myId = m.id;
  roomCode = m.room;
  reconnecting = false;
  if (clientRole) {
    // reconnect: silently re-send the chosen role
    net.send({ t: 'role', role: clientRole });
    touchpad.style.display = clientRole === 'hunter' ? 'grid' : 'none';
    viewToggle.style.display = clientRole === 'hunter' ? 'block' : 'none';
    overlay.classList.add('hidden');
  } else {
    showRolePicker();
  }
});
net.on('error', m => { roomLine.textContent = m.msg || 'Error'; });
net.on('peer-join', m => {
  if (mode !== 'host') return;
  activePeers.add(m.id);
  if (playersEl) playersEl.textContent = 'Players: ' + activePeers.size;
  updateHostPanel();
});
net.on('peer-leave', m => {
  if (mode !== 'host') return;
  activePeers.delete(m.id);
  peerRoles.delete(m.id);
  removeHumanHunter(m.id);
  if (playersEl) playersEl.textContent = 'Players: ' + activePeers.size;
  updateHostPanel();
});
net.on('role', m => {
  if (mode !== 'host') return;
  activePeers.add(m.id);
  peerRoles.set(m.id, m.role);
  if (m.role === 'hunter') {
    peerProfiles.set(m.id, { name: m.name || m.id, classId: m.classId || 'runner', level: m.level || 1 });
    if (!humanHunters.has(m.id)) createHumanHunter(m.id);
  } else {
    peerProfiles.delete(m.id);
    removeHumanHunter(m.id);
  }
  if (playersEl) playersEl.textContent = 'Players: ' + activePeers.size;
  updateHostPanel();
});
net.on('profile', m => {
  if (!m.profile) return;
  profile = Object.assign(profile, m.profile);
  try { localStorage.setItem('serpentProfile', JSON.stringify(profile)); } catch { /* ignore */ }
});
net.on('input', m => {
  if (mode === 'host') remoteInputs.set(m.id, m.dir || { x: 0, z: 0 });
});
net.on('state', m => { if (mode === 'client') applyClientState(m.state); });
net.on('host-left', () => {
  if (mode === 'client') showOverlay('Host left', 'The host disconnected.', true, false);
});
net.on('_close', () => {
  if (mode === 'client' && roomCode && !reconnecting) tryReconnect();
});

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
      if (!reconnecting) return; // 'joined' arrived
    } catch { /* retry */ }
  }
  reconnecting = false;
  if (mode === 'client') showOverlay('Disconnected', 'Could not reconnect to the host.', true, false);
}

// --- Client-side world mirror (renders snapshots from the host) ---
function applyClientState(st) {
  if (!st) return;
  clientPhase = st.phase || 'playing';
  if (typeof st.bossHp === 'number') { bossHp = st.bossHp; bossMaxHp = st.bossMaxHp; timeLeft = st.timeLeft; outcome = st.outcome; chapter = st.chapter || 1; }
  updateBossHud();
  scoreEl.textContent = 'Score: ' + (st.score ?? 0);
  if (playersEl && st.players) playersEl.textContent = 'Players: ' + st.players.length;
  applyClientSnake(st.segs, st.dir);
  applyClientFruits(st.fruits);
  applyClientHunters(st.hunters);
  if (!clientRole) return; // still on the role picker
  if (st.phase === 'lobby') {
    overlay.classList.add('hidden');
    statusEl.textContent = 'LOBBY — waiting for host to start';
  } else if (st.outcome === 'win') {
    if (overlay.classList.contains('hidden')) showOverlay('The Serpent is Slain!', 'Victory! Your party prevailed.', false, false);
  } else if (st.outcome === 'lose') {
    if (overlay.classList.contains('hidden')) showOverlay('The Serpent Prevailed', 'Time ran out — back to the lobby.', false, false);
  } else {
    overlay.classList.add('hidden');
    statusEl.textContent = clientRole === 'spectator' ? 'SPECTATOR' : 'HUNTER';
  }
}

function applyClientSnake(segs, d) {
  if (!segs || !segs.length) return;
  const n = segs.length;
  const oldLen = segments.length;
  while (segments.length < n) {
    const m = segments.length === 0 ? createHeadMesh() : createBodyMesh();
    scene.add(m);
    segments.push(m);
  }
  while (segments.length > n) scene.remove(segments.pop());
  for (let i = 0; i < n; i++) {
    const m = segments[i];
    const tx = segs[i][0], tz = segs[i][1];
    if (i >= oldLen || m.userData.tx === undefined) m.position.set(tx, SEGMENT_SIZE / 2 + 0.1, tz);
    m.userData.tx = tx;
    m.userData.tz = tz;
  }
  if (d) segments[0].userData.ry = Math.atan2(d[0], d[1]);
}

function applyClientFruits(list) {
  if (!list) return;
  const want = new Set();
  for (const [x, y, k] of list) {
    const key = x + ',' + y;
    want.add(key);
    if (!fruits.has(key)) spawnFruitAt(x, y, k ? 'poison' : 'good');
  }
  for (const key of [...fruits.keys()]) if (!want.has(key)) removeFruit(key);
}

function applyClientHunters(list) {
  if (!list) return;
  const oldLen = clientHunterMeshes.length;
  while (clientHunterMeshes.length < list.length) {
    const g = buildVillager();
    scene.add(g);
    clientHunterMeshes.push(g);
  }
  while (clientHunterMeshes.length > list.length) scene.remove(clientHunterMeshes.pop());
  clientSelfIndex = -1;
  for (let i = 0; i < list.length; i++) {
    const [x, z, size, boss, id] = list[i];
    const g = clientHunterMeshes[i];
    if (i >= oldLen || g.userData.tx === undefined) g.position.set(x, 0, z);
    g.userData.tx = x;
    g.userData.tz = z;
    g.scale.setScalar(boss ? 3 : 1.6);
    if (id && id === myId) clientSelfIndex = i;
  }
}

function applyClientPowerup(p) {
  if (!p) {
    if (clientPowerupMesh) { scene.remove(clientPowerupMesh); clientPowerupMesh = null; }
    return;
  }
  if (!clientPowerupMesh) {
    clientPowerupMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.4, 0),
      new THREE.MeshStandardMaterial({ color: 0xff4dc4, emissive: 0xff4dc4, emissiveIntensity: 1.6, roughness: 0.2 })
    );
    scene.add(clientPowerupMesh);
  }
  clientPowerupMesh.position.set(p[0], 0.7, p[1]);
}

function clientTick(dt, now) {
  if (!segments.length) { composer.render(); return; }

  // Interpolate mirrored meshes toward their latest snapshot targets (20Hz -> 60fps).
  const k = 1 - Math.exp(-dt * 14);
  for (const m of segments) {
    if (m.userData.tx !== undefined) {
      m.position.x += (m.userData.tx - m.position.x) * k;
      m.position.z += (m.userData.tz - m.position.z) * k;
    }
  }
  if (segments[0].userData.ry !== undefined) {
    let diff = segments[0].userData.ry - segments[0].rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    segments[0].rotation.y += diff * k;
  }
  for (const g of clientHunterMeshes) {
    if (g.userData.tx !== undefined) {
      g.position.x += (g.userData.tx - g.position.x) * k;
      g.position.z += (g.userData.tz - g.position.z) * k;
    }
  }

  // Follow this client's own hunter if it has one; otherwise watch the snake.
  let focus;
  if (clientSelfIndex >= 0 && clientHunterMeshes[clientSelfIndex]) {
    focus = clientHunterMeshes[clientSelfIndex].position;
  } else if (segments.length) {
    focus = segments[0].position;
  } else {
    composer.render();
    return;
  }

  const tk = Math.round(focus.x) + ',' + Math.round(focus.z);
  if (tk !== lastTerrainKey) {
    lastTerrainKey = tk;
    syncTerrain(Math.round(focus.x), Math.round(focus.z));
  }
  if (segments.length) updateTrail();

  const selfMesh = clientSelfIndex >= 0 ? clientHunterMeshes[clientSelfIndex] : null;
  const fpv = clientRole === 'hunter' && clientView === 'fpv' && selfMesh;

  if (fpv) {
    // First-person: camera at the hunter's eyes, looking where you're heading.
    updateClientFacing();
    selfMesh.visible = false;
    const eye = new THREE.Vector3(
      selfMesh.position.x + clientFacing.x * 0.15,
      1.15,
      selfMesh.position.z + clientFacing.z * 0.15
    );
    camera.position.lerp(eye, 1 - Math.exp(-dt * 22));
    const look = eye.clone().addScaledVector(clientFacing, 4);
    look.y -= 0.5;
    camera.lookAt(look);
    if (Math.abs(camera.fov - 72) > 0.01) { camera.fov = 72; camera.updateProjectionMatrix(); }
  } else {
    for (const g of clientHunterMeshes) g.visible = true;
    const camTarget = new THREE.Vector3(focus.x, focus.y, focus.z);
    const desired = camTarget.clone().add(new THREE.Vector3(0, 16, 12));
    camera.position.lerp(desired, 1 - Math.exp(-dt * 6));
    camera.lookAt(camTarget);
    if (Math.abs(camera.fov - BASE_FOV) > 0.01) { camera.fov = BASE_FOV; camera.updateProjectionMatrix(); }
  }

  sun.position.set(focus.x + 15, 25, focus.z + 12);
  sun.target.position.set(focus.x, 0, focus.z);
  sun.target.updateMatrixWorld();
  for (const [, f] of fruits) f.mesh.rotation.y += dt * 1.5;
  updateWeather(dt, now);
  updateBossHud();
  composer.render();
}

function onResize() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', onResize);
onResize();

const KEYMAP = {
  ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 }, ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
  w: { x: 0, y: -1 }, s: { x: 0, y: 1 }, a: { x: -1, y: 0 }, d: { x: 1, y: 0 }
};

window.addEventListener('keydown', e => {
  if (e.key === 'p' || e.key === 'P') { if (running) paused = !paused; return; }
  if (e.key === 'r' || e.key === 'R') { start(); return; }
  const ck = CLIENT_KEYS[e.key];
  if (!ck) return;
  e.preventDefault();
  if (!keysHeld.has(ck)) {
    keysHeld.add(ck);
    if (mode === 'client') sendClientInput();
  }
});

window.addEventListener('keyup', e => {
  const ck = CLIENT_KEYS[e.key];
  if (ck && keysHeld.has(ck)) {
    keysHeld.delete(ck);
    if (mode === 'client') sendClientInput();
  }
});

startBtn.addEventListener('click', start);
restartBtn.addEventListener('click', start);
btnLocal.addEventListener('click', startLocal);
btnHost.addEventListener('click', startHost);
btnJoin.addEventListener('click', startJoin);
beginBtn.addEventListener('click', beginMatch);
hostClass.addEventListener('change', () => {
  profile.classId = hostClass.value;
  try { localStorage.setItem('serpentProfile', JSON.stringify(profile)); } catch { /* ignore */ }
  if (hostHunter) {
    const c = CLASSES[profile.classId];
    hostHunter.classId = profile.classId;
    hostHunter.maxHp = c.hp;
    hostHunter.hp = Math.min(hostHunter.hp, c.hp);
    hostHunter.dps = c.dps;
    hostHunter.vehicle.maxSpeed = c.speed;
  }
});

roomLine.textContent = '';
lobbyEl.style.display = 'flex';
startBtn.style.display = 'none';
reset();
tick();

// Scan-to-join: opening ?room=CODE auto-joins that room.
const roomParam = new URLSearchParams(location.search).get('room');
if (roomParam) startJoin(roomParam.toUpperCase());
