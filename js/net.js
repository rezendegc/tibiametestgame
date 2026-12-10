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
      conn.on('open', () => { this.conns.set(conn.peer, conn); });
      conn.on('data', d => Host.onMsg(conn.peer, d));
      const gone = () => { if (this.conns.get(conn.peer) === conn) { this.conns.delete(conn.peer); Host.onLeave(conn.peer); } };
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
      conn.on('data', d => Client.onMsg(d));
      conn.on('close', () => Client.onDisconnect());
      conn.on('error', () => Client.onDisconnect());
    });
  },

  broadcast(m) { for (const id of this.conns.keys()) this.sendTo(id, m); },
  sendTo(id, m) {
    const c = this.conns.get(id); if (!c || !c.open) return;
    try { c.send(m); this.bytes += JSON.stringify(m).length; } catch (e) { console.warn(e); }
  },
  // upload meter (host): bytes/second sent to all friends, averaged over 2s
  bytes: 0, meterT: 0, rate: 0,
  meter(dt) { this.meterT += dt; if (this.meterT >= 2) { this.rate = this.bytes / this.meterT; this.bytes = 0; this.meterT = 0; } },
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
