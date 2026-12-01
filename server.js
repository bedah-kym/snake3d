import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, 'dist');
const PORT = Number(process.env.PORT || 8080);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
  '.ico': 'image/x-icon'
};

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);

  if (urlPath === '/netinfo') {
    const urls = [];
    for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
      for (const a of addrs || []) {
        if (a.family !== 'IPv4' || a.internal) continue;
        urls.push({ address: a.address, name, tail: a.address.startsWith('100.') });
      }
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ port: PORT, urls }));
    return;
  }

  if (urlPath === '/') urlPath = '/index.html';
  let filePath = path.join(DIST, urlPath);
  if (!filePath.startsWith(DIST)) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      // SPA fallback
      fs.readFile(path.join(DIST, 'index.html'), (e2, html) => {
        if (e2) { res.writeHead(404); res.end('Not built. Run: npm run build'); return; }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
      });
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
      ...(filePath.endsWith('.html') ? { 'Cache-Control': 'no-store' } : {})
    });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });

let counter = 0;
const rooms = new Map(); // code -> { host: ws, hostId, clients: Map<id, ws> }

// --- Persistent hunter profiles (cross-device by name) ---
const PROFILE_PATH = path.join(__dirname, 'profiles.json');
let profiles = {};
try { profiles = JSON.parse(fs.readFileSync(PROFILE_PATH, 'utf8')) || {}; } catch { profiles = {}; }
let saveTimer = null;
function saveProfiles() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.writeFileSync(PROFILE_PATH, JSON.stringify(profiles, null, 2)); }
    catch (e) { console.error('Failed to save profiles:', e.message); }
  }, 200);
}
function getProfile(name) {
  const key = String(name || '').trim().toLowerCase() || ('anon' + Date.now());
  if (!profiles[key]) profiles[key] = { name: String(name || 'Hunter').slice(0, 16), level: 1, xp: 0, wins: 0, classId: 'runner' };
  return profiles[key];
}
function addXp(prof, xp) {
  prof.xp += xp || 0;
  while (prof.xp >= prof.level * 100) { prof.xp -= prof.level * 100; prof.level++; }
  saveProfiles();
}

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do { code = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join(''); } while (rooms.has(code));
  return code;
}

function send(ws, obj) {
  if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
}

function roomOf(ws) {
  if (ws.role === 'host') return rooms.get(ws.roomCode);
  if (ws.roomCode) return rooms.get(ws.roomCode);
  return null;
}

wss.on('connection', (ws) => {
  ws.id = 'p' + (++counter);
  ws.role = null;
  ws.roomCode = null;

  ws.on('message', (buf) => {
    let msg;
    try { msg = JSON.parse(buf.toString()); } catch { return; }

    if (msg.t === 'host') {
      const code = makeCode();
      rooms.set(code, { host: ws, hostId: ws.id, clients: new Map() });
      ws.role = 'host';
      ws.roomCode = code;
      send(ws, { t: 'hosted', room: code, id: ws.id });
      console.log(`[room ${code}] host ${ws.id} created`);
      return;
    }

    if (msg.t === 'join') {
      const room = rooms.get(msg.room);
      if (!room) { send(ws, { t: 'error', msg: 'Room not found' }); return; }
      if (room.host === ws) { send(ws, { t: 'error', msg: 'You are the host' }); return; }
      ws.role = 'client';
      ws.roomCode = msg.room;
      room.clients.set(ws.id, ws);
      send(ws, { t: 'joined', room: msg.room, id: ws.id });
      send(room.host, { t: 'peer-join', id: ws.id });
      console.log(`[room ${msg.room}] ${ws.id} joined`);
      return;
    }

    if (msg.t === 'input') {
      const room = roomOf(ws);
      if (room && ws.role === 'client') send(room.host, { t: 'input', id: ws.id, dir: msg.dir, dash: !!msg.dash });
      return;
    }

    if (msg.t === 'role') {
      const room = roomOf(ws);
      if (room && ws.role === 'client') {
        const prof = getProfile(msg.name || ws.id);
        if (msg.classId) prof.classId = msg.classId;
        ws.profile = prof;
        send(ws, { t: 'profile', profile: prof });
        send(room.host, { t: 'role', id: ws.id, role: msg.role, name: prof.name, classId: prof.classId || 'runner', level: prof.level });
      }
      return;
    }

    if (msg.t === 'result') {
      const room = roomOf(ws);
      if (room && ws.role === 'host') {
        for (const c of room.clients.values()) {
          if (c.profile) {
            addXp(c.profile, msg.xp || 0);
            if (msg.win) c.profile.wins = (c.profile.wins || 0) + 1;
            saveProfiles();
            send(c, { t: 'profile', profile: c.profile });
          }
        }
      }
      return;
    }

    if (msg.t === 'state') {
      const room = roomOf(ws);
      if (room && ws.role === 'host') {
        for (const c of room.clients.values()) send(c, { t: 'state', state: msg.state });
      }
      return;
    }

    if (msg.t === 'reset') {
      const room = roomOf(ws);
      if (room && ws.role === 'host') {
        for (const c of room.clients.values()) send(c, { t: 'reset' });
      }
      return;
    }
  });

  ws.on('close', () => {
    const room = roomOf(ws);
    if (!room) return;
    if (ws.role === 'host') {
      for (const c of room.clients.values()) send(c, { t: 'host-left' });
      rooms.delete(ws.roomCode);
      console.log(`[room ${ws.roomCode}] host left, room closed`);
    } else {
      room.clients.delete(ws.id);
      send(room.host, { t: 'peer-leave', id: ws.id });
      console.log(`[room ${ws.roomCode}] ${ws.id} left`);
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const urls = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const tail = a.address.startsWith('100.'); // Tailscale CGNAT range 100.64.0.0/10
      urls.push(`  http://${a.address}:${PORT}   [${name}]${tail ? '  <- Tailscale' : ''}`);
    }
  }
  console.log('');
  console.log('  Snake 3D LAN server is up.');
  console.log('  Local:     http://localhost:' + PORT);
  if (urls.length) {
    console.log('  Share one of these with players on your network / tailnet:');
    for (const u of urls) console.log(u);
  } else {
    console.log('  (No external IPv4 found — check your network.)');
  }
  console.log('');
  console.log('  Host clicks "Host Game"; others open a URL above and click "Join Game".');
  console.log('  Tip: if MagicDNS is on you can also use  http://<machine-name>:' + PORT);
  console.log('');
});
