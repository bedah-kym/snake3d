// Networking for Snake Party.
//
// Two transports, same message API:
//  - LAN: a WebSocket to the bundled `npm start` relay (works without internet).
//  - Online: browser-to-browser WebRTC via PeerJS. The host's browser runs the
//    game; friends connect straight to it. A free public PeerJS server only
//    introduces the peers, so no server of our own is needed.
// The transport is chosen on first connect: if the page was served by our relay
// (it answers /netinfo) we use the LAN socket, otherwise peer-to-peer.
import { Peer } from 'peerjs';

const PEER_PREFIX = 'snakeparty3d-';

// Optional override for tests or a self-hosted PeerServer: ?peer=host:port
function peerOptions() {
  const o = { debug: 0 };
  const custom = new URLSearchParams(location.search).get('peer');
  if (custom) {
    const [host, port] = custom.split(':');
    Object.assign(o, { host, port: Number(port || 443), path: '/', secure: location.protocol === 'https:' && !/^(localhost|127\.)/.test(host) });
  }
  return o;
}

async function lanServerPresent() {
  if (new URLSearchParams(location.search).has('p2p')) return false;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 900);
    const r = await fetch('netinfo', { signal: ctrl.signal, cache: 'no-store' });
    clearTimeout(t);
    if (!r.ok) return false;
    const j = await r.json();
    return Array.isArray(j.urls);
  } catch { return false; }
}

class WsTransport {
  constructor(emit) { this.emit = emit; this.ws = null; }
  connect() {
    return new Promise((resolve, reject) => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      this.ws = new WebSocket(`${proto}://${location.host}`);
      this.ws.onopen = () => resolve();
      this.ws.onerror = () => reject(new Error('WebSocket error'));
      this.ws.onclose = () => this.emit('_close', {});
      this.ws.onmessage = (e) => {
        let m;
        try { m = JSON.parse(e.data); } catch { return; }
        this.emit(m.t, m);
      };
    });
  }
  send(obj) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj)); }
}

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

class P2PTransport {
  constructor(emit) {
    this.emit = emit;
    this.peer = null;
    this.conns = new Map(); // host: peerId -> DataConnection
    this.hostConn = null;   // client: connection to the host
  }
  connect() { return Promise.resolve(); } // the peer is created on host/join

  destroy() {
    try { this.peer && this.peer.destroy(); } catch { /* ignore */ }
    this.peer = null;
    this.conns.clear();
    this.hostConn = null;
  }

  host(tries = 0) {
    this.destroy();
    const code = makeCode();
    const peer = new Peer(PEER_PREFIX + code, peerOptions());
    this.peer = peer;
    peer.on('open', () => this.emit('hosted', { room: code, id: 'host' }));
    peer.on('error', (err) => {
      if (err.type === 'unavailable-id' && tries < 5) return this.host(tries + 1);
      this.emit('error', { msg: describe(err) });
    });
    peer.on('disconnected', () => { try { peer.reconnect(); } catch { /* ignore */ } });
    peer.on('connection', (conn) => {
      conn.on('open', () => {
        this.conns.set(conn.peer, conn);
        this.emit('peer-join', { id: conn.peer });
      });
      conn.on('data', (m) => {
        if (!m || typeof m !== 'object') return;
        // Only accept the messages a player is allowed to send.
        if (m.t === 'input') this.emit('input', { id: conn.peer, dir: m.dir, dash: !!m.dash });
        else if (m.t === 'role') this.emit('role', { id: conn.peer, role: m.role === 'player' ? 'player' : 'spectator', name: String(m.name || '').trim().slice(0, 14) || 'Player' });
        else if (m.t === 'skip') this.emit('skip', { id: conn.peer });
      });
      const gone = () => {
        if (!this.conns.has(conn.peer)) return;
        this.conns.delete(conn.peer);
        this.emit('peer-leave', { id: conn.peer });
      };
      conn.on('close', gone);
      conn.on('error', gone);
    });
  }

  join(room) {
    this.destroy();
    const peer = new Peer(peerOptions());
    this.peer = peer;
    let opened = false;
    peer.on('open', (id) => {
      const conn = peer.connect(PEER_PREFIX + room, { serialization: 'json', reliable: true });
      this.hostConn = conn;
      const timer = setTimeout(() => { if (!opened) this.emit('error', { msg: 'Could not reach that party — check the code, or the host’s network may block direct connections.' }); }, 12000);
      conn.on('open', () => { opened = true; clearTimeout(timer); this.emit('joined', { room, id }); });
      conn.on('data', (m) => { if (m && typeof m === 'object' && m.t === 'state') this.emit('state', m); });
      conn.on('close', () => { if (opened) this.emit('_close', {}); });
    });
    peer.on('error', (err) => {
      if (err.type === 'peer-unavailable') this.emit('error', { msg: 'Party not found — check the code.' });
      else this.emit('error', { msg: describe(err) });
      if (opened) this.emit('_close', {});
    });
  }

  send(obj) {
    if (!obj) return;
    if (obj.t === 'host') return this.host();
    if (obj.t === 'join') return this.join(String(obj.room || '').toUpperCase());
    if (obj.t === 'state') {
      for (const c of this.conns.values()) if (c.open) c.send(obj);
      return;
    }
    if (this.hostConn && this.hostConn.open) this.hostConn.send(obj);
  }
}

function describe(err) {
  if (!err) return 'Connection error';
  if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error') return 'Can’t reach the matchmaking server — check your internet.';
  if (err.type === 'browser-incompatible') return 'This browser can’t do online play.';
  return 'Connection error (' + (err.type || 'unknown') + ')';
}

export class Net {
  constructor() {
    this.handlers = new Map();
    this.t = null;
    this.mode = null; // 'lan' | 'p2p'
  }
  async connect() {
    if (!this.t) {
      const emit = (type, msg) => this.emit(type, msg);
      if (await lanServerPresent()) { this.mode = 'lan'; this.t = new WsTransport(emit); }
      else { this.mode = 'p2p'; this.t = new P2PTransport(emit); }
    }
    return this.t.connect();
  }
  send(obj) { if (this.t) this.t.send(obj); }
  on(type, cb) {
    if (!this.handlers.has(type)) this.handlers.set(type, []);
    this.handlers.get(type).push(cb);
  }
  emit(type, msg) {
    const hs = this.handlers.get(type);
    if (hs) for (const cb of hs) cb(msg);
  }
}
