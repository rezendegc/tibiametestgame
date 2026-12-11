'use strict';
// ============================================================
// Client view state (used by host and clients alike) + canvas renderer
// ============================================================
const V = { myId: null, myName: '', ph: 'lobby', map: 'temple', snap: null, meta: null, ps: new Map(), ms: new Map(), fx: [], says: [], time: 0, priv: { cd: {}, pc: 0, al: null, rc: 0 } };

const Client = {
  onMsg(m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 's') this.applySnap(m);
    else if (m.t === 'm') this.onMeta(m);
    else if (m.t === 'welcome') { V.myId = m.id; V.myName = m.name; Main.enterGame(); }
    else if (m.t === 'reject') { Main.status(m.reason, true); try { Net.peer.destroy(); } catch (_) { } }
  },
  onMeta(m) { V.meta = m; UI.onMeta(); },
  onDisconnect() {
    if (Net.isHost) return; const o = document.getElementById('overlay');
    if (Net.kicked) { o.querySelector('h2').textContent = 'You were kicked from the room'; o.querySelector('p').textContent = 'The host removed you from the game. Your character is safe in the host\'s save.'; }
    o.hidden = false;
  },
  // Applies a delta snapshot from the host (see Host.sendSnap for the row layouts).
  applySnap(s) {
    let mapChanged = false;
    if (s.h) {
      mapChanged = V.snap != null && V.map !== s.h.mp;
      V.snap = Object.assign(V.snap || {}, s.h); V.ph = s.h.ph; V.map = s.h.mp;
    }
    if (!V.snap) return; // never received a keyframe yet
    if (mapChanged) { V.ps.clear(); V.ms.clear(); V.fx = []; }
    const upd = (store, rows, decode) => {
      const seen = new Set();
      for (const row of rows || []) {
        const o = decode(row); seen.add(o.id);
        const v = store.get(o.id);
        if (!v) store.set(o.id, Object.assign(o, { rx: o.x, ry: o.y })); else Object.assign(v, o);
      }
      return seen;
    };
    const pSeen = upd(V.ps, s.p, r => ({ id: r[0], n: r[1], v: r[2], l: r[3], x: r[4], y: r[5], hp: r[6], mhp: r[7], mp: r[8], mmp: r[9], d: r[10], tg: r[11], dd: r[12], sp: r[13], r: r[14], w: r[15], s: r[16], bf: r[17] }));
    const mSeen = upd(V.ms, s.m, r => ({ id: r[0], ty: r[1], x: r[2], y: r[3], hp: r[4], mhp: r[5], d: r[6], sp: r[7], iv: r[8] || 0 }));
    for (const id of s.gp || []) V.ps.delete(id);
    for (const id of s.gm || []) V.ms.delete(id);
    if (s.f) { // keyframe: anything not listed no longer exists
      for (const id of [...V.ps.keys()]) if (!pSeen.has(id)) V.ps.delete(id);
      for (const id of [...V.ms.keys()]) if (!mSeen.has(id)) V.ms.delete(id);
    }
    if (s.me) V.priv = { cd: s.me[0], pc: s.me[1], al: s.me[2], rc: s.me[3] || 0 };
    for (const f of s.fx || []) this.addFx(f);
    UI.onSnap();
  },
  addFx(f) {
    if (f.to && f.to !== V.myId) return;
    if (f.k === 'log') return UI.log(f.s, f.c);
    if (f.k === 'chat') { UI.log('<b>' + esc(f.n) + ':</b> ' + esc(f.s), '#f0e060', true); V.says.push({ id: f.id, s: f.n + ': ' + f.s, c: '#f0e060', t: 0, life: 4 }); return; }
    if (f.k === 'say') { V.says.push({ id: f.id, mid: f.mid, s: f.s, c: f.c, t: 0, life: 2 }); return; }
    if (f.k === 'ban') return UI.banner(f.s, f.sub);
    if (f.k === 'rep') return UI.report(f.s, f.r);
    f.t = 0;
    f.life = { num: 1.1, proj: 0.22, area: 0.5, puff: 0.4, blood: 1.2, die: 6, pdie: 8, boom: 0.45 }[f.k] || (f.k === 'tele' || f.k === 'pmark' || f.k === 'blind' ? f.d : 1);
    if (f.k === 'num') { // stack numbers on the same tile
      const same = V.fx.filter(o => o.k === 'num' && o.x === f.x && o.y === f.y && o.t < 0.3).length; f.off = same * 9;
      if (f.c === '#ff3030') V.fx.push({ k: 'blood', x: f.x, y: f.y, t: 0, life: 1.2 }); // physical hits bleed
    }
    V.fx.push(f);
  },
};
const me = () => V.ps.get(V.myId);
const myChar = () => V.meta && V.meta.chars[V.myName];

const R = {
  cv: null, ctx: null, scale: 1, ox: 0, oy: 0,
  init() {
    this.cv = document.getElementById('cv'); this.ctx = this.cv.getContext('2d');
    addEventListener('resize', () => this.resize()); this.resize();
    let last = performance.now();
    const loop = (now) => { const dt = Math.min(0.1, (now - last) / 1000); last = now; V.time += dt; this.update(dt); this.draw(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  },
  resize() {
    const host = this.cv.parentElement, dpr = window.devicePixelRatio || 1;
    this.cv.width = Math.floor(host.clientWidth * dpr); this.cv.height = Math.floor(host.clientHeight * dpr);
    this.cv.style.width = host.clientWidth + 'px'; this.cv.style.height = host.clientHeight + 'px';
  },
  fit() {
    const m = MAPS[V.map]; if (!m) return;
    const dpr = window.devicePixelRatio || 1, cw = this.cv.width, top = 34 * dpr;
    const bottom = (document.getElementById('bottom').offsetHeight + 4) * dpr, ch = Math.max(200, this.cv.height - top - bottom);
    const s = Math.min(cw / (m.W * T), ch / (m.H * T));
    this.scale = s >= 1 ? Math.floor(s * 4) / 4 : s;
    this.ox = Math.round((cw - m.W * T * this.scale) / 2); this.oy = Math.round(top + (ch - m.H * T * this.scale) / 2);
  },
  toWorld(cx, cy) { const dpr = window.devicePixelRatio || 1; return [((cx * dpr) - this.ox) / this.scale, ((cy * dpr) - this.oy) / this.scale]; },
  update(dt) {
    for (const store of [V.ps, V.ms]) for (const c of store.values()) {
      const dx = c.x - c.rx, dy = c.y - c.ry, d = Math.hypot(dx, dy);
      if (d > 3) { c.rx = c.x; c.ry = c.y; c.moving = false; continue; }
      const sp = (c.sp || 3) * 1.15 * dt;
      if (d <= sp) { c.rx = c.x; c.ry = c.y; c.moving = false; } else { c.rx += dx / d * sp; c.ry += dy / d * sp; c.moving = true; }
    }
    for (const f of V.fx) f.t += dt;
    V.fx = V.fx.filter(f => f.t < f.life);
    for (const s of V.says) s.t += dt;
    V.says = V.says.filter(s => s.t < s.life);
  },
  draw() {
    const x = this.ctx, m = MAPS[V.map];
    x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#0b0b0d'; x.fillRect(0, 0, this.cv.width, this.cv.height);
    if (!m || !V.snap) return;
    this.fit(); x.imageSmoothingEnabled = false;
    x.setTransform(this.scale, 0, 0, this.scale, this.ox, this.oy);
    // ---- floor
    for (let yy = 0; yy < m.H; yy++) for (let xx = 0; xx < m.W; xx++) {
      const i = yy * m.W + xx, set = TILES[m.floor[i]];
      x.drawImage(set[m.fv[i] % set.length], xx * T, yy * T);
      if (THEMES[m.theme] && THEMES[m.theme].lava && isPool(m.floor[i])) { x.fillStyle = 'rgba(255,200,60,' + (0.12 + 0.1 * Math.sin(V.time * 3 + xx + yy * 2)) + ')'; x.fillRect(xx * T, yy * T, T, T); }
    }
    // ---- field edge: darken the ring just inside the walls, and mark the gates monsters come through
    if (m.gates.length) {
      x.fillStyle = 'rgba(0,0,0,0.28)';
      x.fillRect(T, T, (m.W - 2) * T, 6); x.fillRect(T, T, 6, (m.H - 2) * T);
      x.fillStyle = 'rgba(0,0,0,0.14)';
      x.fillRect(T, (m.H - 1) * T - 4, (m.W - 2) * T, 4); x.fillRect((m.W - 1) * T - 4, T, 4, (m.H - 2) * T);
      const pulse = 0.35 + 0.25 * Math.sin(V.time * 4);
      for (const [gx, gy] of m.gates) {
        x.fillStyle = 'rgba(200,30,20,' + pulse + ')'; x.fillRect(gx * T + 2, gy * T + 2, T - 4, T - 4);
        x.fillStyle = 'rgba(255,220,120,0.7)';
        const ix = gx === 0 ? 1 : gx === m.W - 1 ? -1 : 0, iy = gy === 0 ? 1 : gy === m.H - 1 ? -1 : 0, mx = gx * T + 16, my = gy * T + 16;
        x.beginPath(); x.moveTo(mx + ix * 8, my + iy * 8);
        x.lineTo(mx - ix * 4 + iy * 7, my - iy * 4 + ix * 7); x.lineTo(mx - ix * 4 - iy * 7, my - iy * 4 - ix * 7); x.fill();
      }
    }
    // ---- quest altars (Horned Vault): red when empty, gold when the whole seal is held
    const sn = V.snap;
    if (sn.sk && sn.q === 'sanctum') { // Sinking Sanctum: sunken rings are a dark abyss
      const m = MAPS[sn.mp]; x.fillStyle = 'rgba(4,16,14,' + (0.72 + 0.08 * Math.sin(V.time * 2)) + ')';
      for (let yy = 1; yy < m.H - 1; yy++) for (let xx = 1; xx < m.W - 1; xx++) if (Math.min(xx - 1, yy - 1, m.W - 2 - xx, m.H - 2 - yy) < sn.sk) x.fillRect(xx * T, yy * T, T, T);
    }
    if (sn.qa) for (const [ax, ay] of sn.qa) {
      const on = [...V.ps.values()].some(p => !p.dd && p.x === ax && p.y === ay), k = 0.6 + 0.3 * Math.sin(V.time * 5);
      x.strokeStyle = sn.qh ? 'rgba(255,220,80,' + k + ')' : on ? 'rgba(120,255,120,' + k + ')' : 'rgba(255,40,40,' + k + ')'; x.lineWidth = 3;
      x.beginPath(); x.arc(ax * T + 16, ay * T + 16, 13, 0, 7); x.stroke();
      x.beginPath(); for (let j = 0; j < 5; j++) { const a = -Math.PI / 2 + j * Math.PI * 4 / 5; x[j ? 'lineTo' : 'moveTo'](ax * T + 16 + Math.cos(a) * 11, ay * T + 16 + Math.sin(a) * 11); } x.closePath(); x.stroke();
    }
    // ---- fire fields (rune)
    for (const [fx2, fy2, k] of sn.fl || []) if (k === 'f') this.fire(fx2 * T, fy2 * T);
    // ---- ground effects (blood, corpses)
    for (const f of V.fx) {
      if (f.k === 'blood') { x.globalAlpha = 1 - f.t / f.life; x.fillStyle = '#a01010'; x.fillRect(f.x * T + 10, f.y * T + 16, 8, 5); x.fillRect(f.x * T + 16, f.y * T + 12, 5, 4); x.globalAlpha = 1; }
      if (f.k === 'die') {
        const s = MSPR[f.ty]; if (!s) continue;
        x.globalAlpha = Math.min(1, (f.life - f.t) / 1.5);
        x.fillStyle = '#7a0a0a'; x.beginPath(); x.ellipse(f.x * T + 14, f.y * T + 22, 12, 6, 0, 0, 7); x.fill();
        x.save(); x.translate(f.x * T + 16, f.y * T + 16); x.rotate(Math.PI / 2); const w = s.img.width;
        x.drawImage(s.dead, -w / 2 - 6, -w / 2 + 4, w, w); x.restore(); x.globalAlpha = 1;
      }
      if (f.k === 'pdie') {
        x.globalAlpha = Math.min(1, (f.life - f.t) / 2);
        x.fillStyle = '#d0d0d0'; x.fillRect(f.x * T + 12, f.y * T + 6, 6, 20); x.fillRect(f.x * T + 6, f.y * T + 11, 18, 5);
        x.strokeStyle = '#202020'; x.strokeRect(f.x * T + 12, f.y * T + 6, 6, 20); x.globalAlpha = 1;
      }
    }
    // ---- telegraphs: a warning area fills up from the middle; when it is full the attack lands (boom)
    for (const f of V.fx) {
      if (f.k !== 'tele' && f.k !== 'boom') continue;
      const p = f.t / f.life;
      for (let i = 0; i < f.tl.length; i += 2) {
        const px = f.tl[i] * T, py = f.tl[i + 1] * T;
        if (f.k === 'tele') {
          x.fillStyle = 'rgba(255,40,30,' + (0.16 + 0.1 * Math.sin(V.time * 14)) + ')'; x.fillRect(px + 1, py + 1, T - 2, T - 2);
          const s = (T - 6) * p; x.fillStyle = f.c; x.globalAlpha = 0.55; x.fillRect(px + 16 - s / 2, py + 16 - s / 2, s, s); x.globalAlpha = 1;
          x.strokeStyle = f.c; x.lineWidth = 1.5; x.strokeRect(px + 1.5, py + 1.5, T - 3, T - 3);
        } else { x.globalAlpha = 0.8 * (1 - p); x.fillStyle = '#fff4d0'; x.fillRect(px, py, T, T); x.fillStyle = f.c; x.fillRect(px + 4, py + 4, T - 8, T - 8); x.globalAlpha = 1; }
      }
    }
    // ---- markers that follow a player (stack: share it, spread: keep away), filling up until they land
    for (const f of V.fx) {
      if (f.k !== 'pmark') continue;
      const c = V.ps.get(f.id); if (!c || c.dd) continue;
      const p = f.t / f.life, s = (2 * f.r + 1) * T, px = (c.rx - f.r) * T, py = (c.ry - f.r) * T;
      x.fillStyle = f.c; x.globalAlpha = 0.18 + 0.08 * Math.sin(V.time * 12); x.fillRect(px, py, s, s);
      x.globalAlpha = 0.45; const k = s * p; x.fillRect(px + (s - k) / 2, py + (s - k) / 2, k, k); x.globalAlpha = 1;
      x.strokeStyle = f.c; x.lineWidth = 2; x.setLineDash([6, 4]); x.strokeRect(px + 1, py + 1, s - 2, s - 2); x.setLineDash([]);
    }
    // ---- target marker (drawn on the floor of the target)
    const P = me();
    if (P && P.tg != null) { const t = V.ms.get(P.tg); if (t) { x.strokeStyle = '#ff2020'; x.lineWidth = 2; x.strokeRect(t.rx * T - 7, t.ry * T - 7, 31, 31); } }
    // selected ally (right-click): green dashed box, only you see it
    const al = V.priv.al != null ? V.ps.get(V.priv.al) : null;
    if (al && !al.dd) { x.strokeStyle = '#40ff60'; x.lineWidth = 2; x.setLineDash([5, 3]); x.strokeRect(al.rx * T - 7, al.ry * T - 7, 31, 31); x.setLineDash([]); }
    // rune aim: highlight the hovered tile
    if (UI.aim && UI.mouseTile) {
      const [hx, hy] = UI.mouseTile, ru = RUNES[UI.aim], r = ru.r || 0;
      x.fillStyle = 'rgba(255,255,255,0.18)'; x.strokeStyle = ru.color; x.lineWidth = 1.5;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (ru.cross && dx && dy) continue;
        x.fillRect((hx + dx) * T, (hy + dy) * T, T, T); x.strokeRect((hx + dx) * T + 1, (hy + dy) * T + 1, T - 2, T - 2);
      }
    }
    // ---- rows: objects then creatures (classic up-left elevation of 8px)
    const rows = Array.from({ length: m.H + 2 }, () => []);
    for (const c of V.ps.values()) rows[clamp(Math.round(c.ry), 0, m.H + 1)].push(['p', c]);
    for (const c of V.ms.values()) rows[clamp(Math.round(c.ry), 0, m.H + 1)].push(['m', c]);
    for (let yy = 0; yy < m.H; yy++) {
      for (let xx = 0; xx < m.W; xx++) {
        const o = m.obj[yy * m.W + xx]; if (!o) continue;
        const t = o === 'wall' ? TILES['wall_' + m.theme] : TILES[o];
        if (t) x.drawImage(t.img, xx * T + t.ox, yy * T + t.oy);
      }
      for (const [tx, ty] of m.torches) if (ty === yy) this.torch(tx * T + 8, ty * T - 2);
      for (const [wx2, wy2, k] of sn.fl || []) if (k === 'w' && wy2 === yy) this.mwall(wx2 * T, wy2 * T);
      rows[yy].sort((a, b) => a[1].rx - b[1].rx);
      for (const [k, c] of rows[yy]) k === 'p' ? this.drawPlayer(c) : this.drawMon(c);
    }
    // ---- effects on top
    for (const f of V.fx) {
      const p = f.t / f.life;
      if (f.k === 'proj') {
        const fx = f.x1 + (f.x2 - f.x1) * p, fy = f.y1 + (f.y2 - f.y1) * p, s = f.s || 4;
        x.fillStyle = '#000'; x.fillRect(fx * T + 8 - s / 2 - 1, fy * T + 8 - s / 2 - 1, s + 2, s + 2);
        x.fillStyle = f.c; x.fillRect(fx * T + 8 - s / 2, fy * T + 8 - s / 2, s, s);
      } else if (f.k === 'area') {
        x.globalAlpha = 0.55 * (1 - p);
        for (let dy = -f.r; dy <= f.r; dy++) for (let dx = -f.r; dx <= f.r; dx++) {
          if (f.cross && dx && dy) continue;
          const cx = (f.x + dx) * T, cy = (f.y + dy) * T;
          x.fillStyle = f.c; x.fillRect(cx + 2, cy + 2, 28, 28);
          x.fillStyle = '#ffffff';
          for (let k = 0; k < 4; k++) { const a = (k * 1.7 + dx * 3 + dy * 5 + p * 6); x.fillRect(cx + 14 + Math.cos(a) * 10 * p, cy + 14 + Math.sin(a) * 10 * p, 3, 3); }
        }
        x.globalAlpha = 1;
      } else if (f.k === 'puff') {
        x.globalAlpha = 1 - p; x.fillStyle = '#a0c8ff';
        for (let k = 0; k < 5; k++) { const a = k * 1.256; x.fillRect(f.x * T + 6 + Math.cos(a) * 8 * (0.5 + p), f.y * T + 6 + Math.sin(a) * 8 * (0.5 + p), 3, 3); }
        x.globalAlpha = 1;
      }
    }
    // ---- names, bars, floating text
    x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    for (const c of V.ms.values()) this.nameBar(c.rx * T + 8, c.ry * T - 8 - this.big(c), MONS[c.ty].name, c.hp / c.mhp, false);
    for (const c of V.ps.values()) if (!c.dd && c.v) this.nameBar(c.rx * T + 8, c.ry * T - 8, c.n, c.hp / c.mhp, c.id === V.myId, c.mp / Math.max(1, c.mmp));
    for (const f of V.fx) if (f.k === 'num') {
      const p = f.t / f.life;
      x.globalAlpha = p > 0.7 ? (1 - p) / 0.3 : 1;
      this.text(String(f.v), f.x * T + 16, f.y * T + 4 - p * 22 - (f.off || 0), f.c, f.up ? 9 : 11);
      x.globalAlpha = 1;
    }
    for (const s of V.says) {
      const c = s.mid != null ? V.ms.get(s.mid) : V.ps.get(s.id); if (!c) continue;
      this.text(s.s, c.rx * T + 8, c.ry * T - 26 - (s.mid != null ? this.big(c) : 0), s.c, 10);
    }
    // ---- blinded by a boss: everything goes dark except a faint circle around yourself
    const bl = V.fx.find(f => f.k === 'blind');
    if (bl) {
      const mp = me(), a = Math.min(1, (bl.life - bl.t) / 0.4, bl.t / 0.25) * 0.97;
      x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = 'rgba(0,0,0,' + a + ')';
      x.beginPath(); x.rect(0, 0, x.canvas.width, x.canvas.height);
      if (mp && !mp.dd) { x.restore(); x.save(); x.fillStyle = 'rgba(0,0,0,' + a + ')'; x.beginPath(); x.rect(-4000, -4000, 9000, 9000); x.arc(mp.rx * T + 8, mp.ry * T + 8, 26, 0, 7); }
      x.fill('evenodd'); x.restore();
    }  },
  cage(c) { // iron bars drawn over the caged player (drawn up-left like everything standing)
    const x = this.ctx, px = c.rx * T - 9, py = c.ry * T - 12;
    x.fillStyle = 'rgba(120,140,190,0.25)'; x.fillRect(px, py, 30, 34);
    x.fillStyle = '#5a6070'; x.fillRect(px - 1, py - 2, 32, 4); x.fillRect(px - 1, py + 32, 32, 4);
    x.fillStyle = '#c8d0e0'; for (let i = 0; i < 5; i++) x.fillRect(px + 1 + i * 7, py, 2, 34);
    x.fillStyle = '#ffffff'; x.globalAlpha = 0.5 + 0.3 * Math.sin(V.time * 6); x.fillRect(px + 1, py, 2, 34); x.globalAlpha = 1;
  },
  fire(px, py) {
    const x = this.ctx, t = V.time;
    x.fillStyle = 'rgba(255,90,10,0.35)'; x.fillRect(px + 1, py + 1, T - 2, T - 2);
    for (let k = 0; k < 5; k++) {
      const fx = px + 4 + k * 6, h = 8 + 6 * Math.abs(Math.sin(t * 9 + k * 1.7 + px * 0.13 + py * 0.07));
      x.fillStyle = '#ff5010'; x.fillRect(fx, py + 28 - h, 5, h);
      x.fillStyle = '#ffd040'; x.fillRect(fx + 1, py + 30 - h * 0.6, 3, h * 0.6);
    }
  },
  mwall(px, py) { // magic wall: a glowing block, drawn up-left like other objects
    const x = this.ctx, k = 0.55 + 0.2 * Math.sin(V.time * 6 + px);
    x.fillStyle = 'rgba(40,70,160,0.75)'; x.fillRect(px, py, T, T);
    x.fillStyle = 'rgba(140,190,255,' + k + ')'; x.fillRect(px - 8, py - 8, T, T);
    x.strokeStyle = '#e0f0ff'; x.lineWidth = 1.5; x.strokeRect(px - 7, py - 7, T - 2, T - 2);
    x.fillStyle = '#ffffff';
    for (let j = 0; j < 4; j++) { const a = V.time * 3 + j * 1.6; x.fillRect(px + 6 + Math.cos(a) * 8, py + 6 + Math.sin(a) * 8, 2, 2); }
  },
  torch(px, py) {
    const x = this.ctx, f = Math.sin(V.time * 14 + px) * 1.5;
    x.fillStyle = '#5a3a1a'; x.fillRect(px + 6, py + 6, 4, 10);
    x.fillStyle = 'rgba(255,170,60,0.15)'; x.beginPath(); x.arc(px + 8, py + 4, 16 + f, 0, 7); x.fill();
    x.fillStyle = '#ff8020'; x.fillRect(px + 4, py - 2 + f / 2, 8, 8); x.fillStyle = '#ffe060'; x.fillRect(px + 6, py + 1, 4, 5);
  },
  drawPlayer(c) {
    if (!c.v) return;
    const spr = playerSprite(c.v, c.w, c.s), x = this.ctx;
    const bob = c.moving ? (Math.floor(V.time * 8) % 2) : 0;
    const px = c.rx * T - 9, py = c.ry * T - 9 - bob;
    x.save();
    if (c.dd) x.globalAlpha = 0.35;
    if (c.d === 'w') { x.translate(px + 34, py); x.scale(-1, 1); x.drawImage(c.dd ? spr.dead : spr.img, 0, 0); }
    else x.drawImage(c.dd ? spr.dead : spr.img, px, py);
    x.restore();
    const bf = c.bf || '';
    if (bf.includes('h')) { x.fillStyle = 'rgba(255,255,255,0.5)'; x.fillRect(c.rx * T - 12, c.ry * T + 10 + bob, 4, 2); x.fillRect(c.rx * T - 14, c.ry * T + 16, 5, 2); }
    if (bf.includes('p')) { x.fillStyle = 'rgba(120,255,60,0.85)'; const k = Math.floor(V.time * 3) % 3; x.fillRect(c.rx * T - 4 + k * 6, c.ry * T - 2 - k * 3, 3, 3); x.fillRect(c.rx * T + 14 - k * 4, c.ry * T + 4 - k * 2, 2, 2); }
    const ring = (col, r) => { x.strokeStyle = col; x.lineWidth = 1.5; x.beginPath(); x.arc(c.rx * T + 8, c.ry * T + 8, r, 0, 7); x.stroke(); };
    if (bf.includes('g')) ring('rgba(200,210,230,0.8)', 17);
    if (bf.includes('w')) ring('rgba(80,120,255,0.8)', 17);
    if (bf.includes('a')) ring('rgba(255,230,120,0.9)', 19);
    if (bf.includes('e')) ring('rgba(200,120,255,0.8)', 15);
    if (bf.includes('r')) { x.fillStyle = 'rgba(160,255,90,0.85)'; const k = (V.time * 2) % 1; x.fillRect(c.rx * T - 2, c.ry * T + 14 - k * 18, 2, 2); x.fillRect(c.rx * T + 16, c.ry * T + 18 - k * 18, 2, 2); }
  },
  drawMon(c) {
    if (MONS[c.ty] && MONS[c.ty].cage) return this.cage(c);
    const s = MSPR[c.ty]; if (!s) return;
    const x = this.ctx, bob = c.moving ? (Math.floor(V.time * 7) % 2) : 0;
    const big = s.ext;
    const px = c.rx * T - 9 - big, py = c.ry * T - 9 - big - bob, img = c.hp <= 0 ? s.dead : s.img; // hp 0 = a broken sentinel
    if (c.d === 'w') { x.save(); x.translate(px + s.img.width, py); x.scale(-1, 1); x.drawImage(img, 0, 0); x.restore(); }
    else x.drawImage(img, px, py);
    if (c.iv) { // shielded boss: golden bubble
      const cx = c.rx * T + 8 - big / 2, cy = c.ry * T + 8 - big / 2, r = 20 + big / 2 + Math.sin(V.time * 5) * 2;
      x.strokeStyle = 'rgba(255,220,90,0.9)'; x.lineWidth = 2.5; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.stroke();
      x.fillStyle = 'rgba(255,230,120,0.18)'; x.fill();
    }
  },
  pickPlayer(cx, cy) {
    const [wx, wy] = this.toWorld(cx, cy); let best = null, bd = 22;
    for (const c of V.ps.values()) { if (c.dd || !c.v) continue; const d = Math.hypot(wx - (c.rx * T + 8), wy - (c.ry * T + 8)); if (d < bd) { bd = d; best = c; } }
    return best;
  },
  tileAt(cx, cy) { const [wx, wy] = this.toWorld(cx, cy); return [Math.floor(wx / T), Math.floor(wy / T)]; },
  big(c) { const s = MSPR[c.ty]; return s ? s.ext : 0; },
  hpCol(r) { return r > 0.75 ? '#00c000' : r > 0.5 ? '#60c000' : r > 0.25 ? '#c0c000' : r > 0.1 ? '#c03000' : '#c00000'; },
  nameBar(cx, top, name, r, mine, mr) {
    const x = this.ctx, col = this.hpCol(r);
    this.text(name, cx, top - 6, col, 9);
    x.fillStyle = '#000'; x.fillRect(cx - 14, top - 4, 28, 4);
    x.fillStyle = col; x.fillRect(cx - 13, top - 3, Math.max(0, 26 * r), 2);
    if (mine && mr != null) { x.fillStyle = '#000'; x.fillRect(cx - 14, top - 1, 28, 3); x.fillStyle = '#3a60ff'; x.fillRect(cx - 13, top, Math.max(0, 26 * mr), 1); }
  },
  text(s, cx, y, col, size) {
    const x = this.ctx;
    x.font = 'bold ' + size + 'px Verdana, sans-serif'; x.textAlign = 'center';
    x.lineWidth = 2.5; x.strokeStyle = '#000'; x.lineJoin = 'round'; x.strokeText(s, cx, y);
    x.fillStyle = col; x.fillText(s, cx, y);
  },
  pick(cx, cy) { // monster under the mouse (sprites are drawn up-left by 8px)
    const [wx, wy] = this.toWorld(cx, cy); let best = null, bd = 22;
    for (const c of V.ms.values()) { const big = this.big(c); const d = Math.hypot(wx - (c.rx * T + 8 - big / 2), wy - (c.ry * T + 8 - big / 2)); if (d < bd + big) { bd = d; best = c; } }
    return best;
  },
};
