'use strict';
// Peer-to-peer networking via PeerJS (WebRTC data channels; the public PeerJS broker is only used to find each other).
// TURN relays (Metered) let players connect when a direct connection is blocked by NAT/firewalls.
const TURN_USER = 'e6984c9fac365053cc5a9144', TURN_PASS = '219j6TLp7a0y2xXT';
const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.relay.metered.ca:80' },
  { urls: 'turn:global.relay.metered.ca:80', username: TURN_USER, credential: TURN_PASS },
  { urls: 'turn:global.relay.metered.ca:80?transport=tcp', username: TURN_USER, credential: TURN_PASS },
  { urls: 'turn:global.relay.metered.ca:443', username: TURN_USER, credential: TURN_PASS },
  { urls: 'turns:global.relay.metered.ca:443?transport=tcp', username: TURN_USER, credential: TURN_PASS },
];
const PEER_OPTS = { debug: 1, config: { iceServers: ICE_SERVERS } };
const Net = {
  isHost: false, online: false, peer: null, conns: new Map(), hostConn: null, code: null,

  randomCode() { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 5; i++) s += A[Math.floor(Math.random() * A.length)]; return s; },

  // cb(ok, errorText)
  startHost(code, cb, retries = 2) {
    this.isHost = true; this.code = code;
    if (typeof Peer === 'undefined') { cb(false, 'Could not load the P2P library (offline?). Playing solo.'); return; }
    let done = false;
    const peer = this.peer = new Peer(PEER_PREFIX + code, PEER_OPTS);
    const fail = (why) => { if (done) return; done = true; cb(false, why); };
    const timer = setTimeout(() => fail('Timed out reaching the matchmaking server. Playing solo.'), 12000);
    peer.on('open', () => { if (done) return; done = true; clearTimeout(timer); this.online = true; cb(true); });
    peer.on('error', e => {
      console.warn('peer error', e.type, e);
      if (!done && e.type === 'unavailable-id' && retries > 0) { done = true; clearTimeout(timer); try { peer.destroy(); } catch (_) { } this.startHost(this.randomCode(), cb, retries - 1); return; }
      clearTimeout(timer); fail('P2P error: ' + e.type + '. Playing solo.');
    });
    peer.on('disconnected', () => { setTimeout(() => { try { if (!peer.destroyed) peer.reconnect(); } catch (_) { } }, 2000); });
    peer.on('connection', conn => {
      conn.on('open', () => { this.conns.set(conn.peer, conn); this.seen.set(conn.peer, performance.now()); });
      const gone = () => { if (this.conns.get(conn.peer) === conn) { this.conns.delete(conn.peer); this.seen.delete(conn.peer); Host.onLeave(conn.peer); try { conn.close(); } catch (_) { } } };
      conn.gone = gone;
      // 'bye': the friend closed their tab; 'hb': heartbeat only. Any message counts as a sign of life.
      conn.on('data', d => { this.seen.set(conn.peer, performance.now()); if (d && d.t === 'bye') return gone(); if (d && d.t === 'hb') return; Host.onMsg(conn.peer, d); });
      conn.on('close', gone); conn.on('error', gone);
    });
  },

  join(code, cb) {
    this.isHost = false; this.code = code;
    if (typeof Peer === 'undefined') { cb(false, 'Could not load the P2P library. Check your internet connection.'); return; }
    let done = false;
    const fail = (why) => { if (done) return; done = true; cb(false, why); try { this.peer.destroy(); } catch (_) { } };
    const timer = setTimeout(() => fail('Could not reach room ' + code + '. Is the host online? (Some strict networks block P2P.)'), 15000);
    const peer = this.peer = new Peer(PEER_OPTS);
    peer.on('error', e => { console.warn('peer error', e.type, e); clearTimeout(timer); fail(e.type === 'peer-unavailable' ? 'Room ' + code + ' not found.' : 'P2P error: ' + e.type); });
    peer.on('open', () => {
      const conn = this.hostConn = peer.connect(PEER_PREFIX + code, { reliable: true, serialization: 'json' });
      conn.on('open', () => { if (done) return; done = true; clearTimeout(timer); this.online = true; cb(true); });
      conn.on('data', d => { if (d && d.t === 'bye') return Client.onDisconnect(); if (d && d.t === 'kick') { this.kicked = true; return Client.onDisconnect(); } Client.onMsg(d); });
      conn.on('close', () => Client.onDisconnect());
      // heartbeat every 3s so the host notices a friend who vanished without a goodbye (crash, lost network)
      setInterval(() => { if (conn.open) try { conn.send({ t: 'hb' }); } catch (_) { } }, 3000);
      conn.on('error', () => Client.onDisconnect());
    });
  },

  broadcast(m) { for (const id of this.conns.keys()) this.sendTo(id, m); },
  sendTo(id, m) {
    const c = this.conns.get(id); if (!c || !c.open) return;
    try { c.send(m); this.bytes += JSON.stringify(m).length; } catch (e) { console.warn(e); }
  },
  // upload meter (host): bytes/second sent to all friends, averaged over 2s. Also drops friends silent for 12s (no heartbeat).
  bytes: 0, meterT: 0, rate: 0, seen: new Map(),
  meter(dt) {
    this.meterT += dt; if (this.meterT < 2) return;
    this.rate = this.bytes / this.meterT; this.bytes = 0; this.meterT = 0;
    const now = performance.now();
    for (const [id, c] of this.conns) if (now - (this.seen.get(id) || now) > 12000 && c.gone) c.gone();
  },
  // closing the tab: say goodbye so the other side removes us at once instead of waiting for WebRTC to time out
  goodbye() {
    try { if (this.isHost) this.broadcast({ t: 'bye' }); else if (this.hostConn && this.hostConn.open) this.hostConn.send({ t: 'bye' }); } catch (_) { }
  },
  send(m) {
    if (this.isHost) Host.act('host', m);
    else if (this.hostConn && this.hostConn.open) this.hostConn.send(m);
  },
};

// Host loop driven by a Web Worker timer so it keeps running when the host's tab is in the background.
function startHostLoop() {
  let last = performance.now();
  const step = () => { const now = performance.now(); let dt = (now - last) / 1000; last = now; dt = Math.min(dt, 0.25); Host.tick(dt); };
  try {
    const src = 'setInterval(()=>postMessage(0),50)';
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    w.onmessage = step;
  } catch (e) { setInterval(step, 50); }
}
// both events: some browsers skip one of them when a tab is closed. Sending twice is harmless.
addEventListener('pagehide', () => { if (Net.online) Net.goodbye(); });
addEventListener('beforeunload', () => { if (Net.online) Net.goodbye(); });
