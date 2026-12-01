// Tiny WebSocket client for the bundled LAN relay.
export class Net {
  constructor() {
    this.ws = null;
    this.handlers = new Map();
  }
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
  send(obj) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj));
  }
  on(type, cb) {
    if (!this.handlers.has(type)) this.handlers.set(type, []);
    this.handlers.get(type).push(cb);
  }
  emit(type, msg) {
    const hs = this.handlers.get(type);
    if (hs) for (const cb of hs) cb(msg);
  }
}
