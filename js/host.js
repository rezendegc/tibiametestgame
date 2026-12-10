'use strict';
// ============================================================
// Host-authoritative simulation. Only the host runs this.
// Clients send intents; the host broadcasts delta snapshots (10/s) and meta (on change).
// Host.headless = true runs the same simulation without network/saving (used by the balance simulator).
// ============================================================
const newProg = () => ({ maxTier: 0, clears: 0, best: 0 });
function newSave(code) {
  return { v: 2, code, chars: {}, bag: { health_potion: 8, mana_potion: 8 }, gold: 150,
    prog: { rook: newProg() }, run: null, created: Date.now(), updated: Date.now() };
}
function newChar(name) {
  return { name, voc: null, level: 1, exp: 0, totalExp: 0, skills: { sword: 10, axe: 10, club: 10, dist: 10, shield: 10, ml: 0 },
    equip: {}, spells: {}, kills: 0, deaths: 0 };
}
// v1 saves (Rookguard only) -> v2 (zones + generated gear)
function migrateSave(sv) {
  if (!sv.prog) sv.prog = {};
  if (!sv.prog.rook) sv.prog.rook = newProg();
  if ((sv.v || 1) < 2) {
    const fix = id => ITEMS[id] ? id : MIGRATE_ITEMS[id];
    const bag = {};
    for (const id in sv.bag) { const n = fix(id); if (n) bag[n] = (bag[n] || 0) + sv.bag[id]; }
    sv.bag = bag;
    for (const c of Object.values(sv.chars)) for (const s in c.equip) { const n = fix(c.equip[s]); if (n && ITEMS[n].slot === s) c.equip[s] = n; else delete c.equip[s]; }
    // a cleared Rookguard unlocks the Sewers
    if (sv.prog.rook.maxTier > 0 && !sv.prog.sewers) sv.prog.sewers = newProg();
    sv.run = null; sv.v = 2;
  }
  for (const c of Object.values(sv.chars)) for (const id in c.spells) if (!SPELLS[id]) delete c.spells[id];
  return sv;
}
const unlockedZones = sv => ZONES.filter(z => sv.prog[z.id]).length;
// The shop sells gear up to the highest unlocked zone's tier (it shows that tier and the one below).
function shopList(sv) {
  const top = Math.min(5, unlockedZones(sv) - 1), out = ['health_potion', 'mana_potion'];
  for (const fam in GEAR) for (let t = Math.max(0, top - 1); t <= top; t++) out.push(fam + t);
  return out;
}
const DIRN = (dx, dy) => dx > 0 ? 'e' : dx < 0 ? 'w' : dy < 0 ? 'n' : 's';
const MON_CAP = 70;

const Host = {
  S: null, save: null, saveAcc: 0, snapAcc: 0, metaAcc: 0, metaDirty: true, lastSaveAt: 0, headless: false, hooks: null,

  init(save) {
    this.save = migrateSave(save);
    this.S = { phase: 'lobby', map: 'temple', time: 0, players: new Map(), monsters: [], nextMid: 1, occ: new Map(),
      wave: 0, waveState: 'break', timer: 0, waveMax: 1, queue: [], spawnT: 0, zone: 0, tier: 0, selZone: 0, selTier: 0, counting: false, startT: 0, fx: [], runStats: null };
    this.S.selZone = unlockedZones(this.save) - 1;
    if (!this.headless) {
      addEventListener('beforeunload', () => this.doSave());
      document.addEventListener('visibilitychange', () => this.doSave());
    }
  },
  map() { return MAPS[this.S.map]; },
  waves() { return zoneWaves(this.S.zone); },
  fx(o) { if (!this.headless) this.S.fx.push(o); },
  tell(P, s, c = '#ffffff') { this.fx({ k: 'log', s, c, to: P.id }); },
  log(s, c = '#e0e0e0') { this.fx({ k: 'log', s, c }); },
  markMeta() { this.metaDirty = true; },
  bagAdd(id, n = 1) { this.save.bag[id] = (this.save.bag[id] || 0) + n; },
  bagTake(id, n = 1) { const b = this.save.bag; if ((b[id] || 0) < n) return false; b[id] -= n; if (!b[id]) delete b[id]; return true; },
  mon(id) { return id == null ? null : this.S.monsters.find(m => m.id === id) || null; },
  alivePlayers() { return [...this.S.players.values()].filter(p => !p.dead && p.char.voc); },
  hook(name, ...a) { if (this.hooks && this.hooks[name]) this.hooks[name](...a); },

  doSave() {
    if (!this.save || this.headless) return;
    try { this.save.updated = Date.now(); localStorage.setItem(SAVE_KEY, JSON.stringify(this.save)); this.lastSaveAt = Date.now(); this.markMeta(); }
    catch (e) { console.warn('save failed', e); }
  },

  // ---------------------------------------------------------- players
  onMsg(pid, m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') {
      const name = String(m.name || '').replace(/[^\w \-']/g, '').trim().slice(0, 16) || 'Player';
      const S = this.S;
      if (S.players.size >= MAX_PLAYERS) { Net.sendTo(pid, { t: 'reject', reason: 'The room is full (4/4).' }); return; }
      if ([...S.players.values()].some(p => p.name.toLowerCase() === name.toLowerCase())) { Net.sendTo(pid, { t: 'reject', reason: 'Someone with that name is already in the room.' }); return; }
      this.addPlayer(pid, name);
      this.forceFull = true;
      Net.sendTo(pid, { t: 'welcome', id: pid, name });
      Net.sendTo(pid, this.metaMsg());
      return;
    }
    this.act(pid, m);
  },
  onLeave(pid) {
    const P = this.S.players.get(pid); if (!P) return;
    this.S.players.delete(pid);
    for (const M of this.S.monsters) { delete M.threat[pid]; if (M.target === pid) M.target = null; }
    this.log(P.name + ' left the room.', '#c0c0c0');
    this.markMeta();
  },
  addPlayer(pid, name) {
    let C = this.save.chars[name];
    if (!C) { C = newChar(name); this.save.chars[name] = C; }
    const P = { id: pid, name, char: C, x: 0, y: 0, dir: 's', inDir: [0, 0], stepT: 0, target: null, hp: 1, mp: 0, dead: false,
      atkCd: 0, cds: {}, buffs: {}, regT: 1, potCd: 0, ready: false, st: null, poison: null };
    this.refresh(P); P.hp = P.st.maxHp; P.mp = P.st.maxMp;
    this.S.players.set(pid, P);
    this.rebuildOcc(); this.place(P);
    this.log(name + ' joined the room.', '#a0ffa0');
    this.markMeta();
    return P;
  },
  refresh(P) {
    P.st = cstats(P.char);
    P.hp = Math.min(P.hp, P.st.maxHp); P.mp = Math.min(P.mp, P.st.maxMp);
  },
  speedOf(P) { return P.st.speed * (P.buffs.haste > this.S.time ? 1.4 : 1); },

  rebuildOcc() {
    const o = this.S.occ, W = this.map().W; o.clear();
    for (const P of this.S.players.values()) if (!P.dead) o.set(P.y * W + P.x, P);
    for (const M of this.S.monsters) o.set(M.y * W + M.x, M);
  },
  free(x, y) { const m = this.map(); return x >= 0 && y >= 0 && x < m.W && y < m.H && m.walk[y * m.W + x] && !this.S.occ.has(y * m.W + x); },
  place(c, ox, oy) {
    const m = this.map(); const [sx, sy] = ox != null ? [ox, oy] : m.spawn;
    for (let r = 0; r < 12; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      if (this.free(sx + dx, sy + dy)) { c.x = sx + dx; c.y = sy + dy; this.S.occ.set(c.y * m.W + c.x, c); return true; }
    }
    c.x = sx; c.y = sy; return false;
  },
  moveTo(c, nx, ny) {
    const W = this.map().W;
    if (this.S.occ.get(c.y * W + c.x) === c) this.S.occ.delete(c.y * W + c.x);
    c.x = nx; c.y = ny; this.S.occ.set(ny * W + nx, c);
  },
  tryStep(c, dx, dy, spd) {
    const cand = dx && dy ? [[dx, dy], [dx, 0], [0, dy]] : [[dx, dy]];
    for (const [ax, ay] of cand) {
      if (this.free(c.x + ax, c.y + ay)) {
        this.moveTo(c, c.x + ax, c.y + ay);
        c.stepT = (ax && ay ? 1.41 : 1) / spd; c.dir = DIRN(ax, ay); return true;
      }
    }
    if (dx || dy) c.dir = DIRN(dx, dy);
    return false;
  },

  // ---------------------------------------------------------- main loop
  tick(dt) {
    const S = this.S; S.time += dt;
    this.rebuildOcc();
    for (const P of S.players.values()) this.updatePlayer(P, dt);
    if (S.phase === 'hunt') { this.updateWave(dt); for (const M of S.monsters.slice()) if (M.hp > 0) this.updateMonster(M, dt); }
    else if (S.phase === 'lobby') this.updateLobby(dt);
    else if (S.phase === 'summary') { S.timer -= dt; if (S.timer <= 0) this.toLobby(); }
    if (this.headless) return;

    this.saveAcc += dt; if (this.saveAcc >= SAVE_EVERY) { this.saveAcc = 0; this.doSave(); }
    this.snapAcc += dt;
    if (this.snapAcc >= SNAP_EVERY) { this.snapAcc = 0; this.sendSnap(); }
    // character/bag/gold updates: snappy in the temple, batched (1/s) while hunting since every kill changes exp
    this.metaAcc += dt;
    if (this.metaDirty && this.metaAcc >= (S.phase === 'hunt' ? 1 : 0.2)) { this.metaAcc = 0; this.metaDirty = false; const m = this.metaMsg(); Net.broadcast(m); Client.onMeta(m); }
    Net.meter(dt);
  },

  updatePlayer(P, dt) {
    const S = this.S;
    for (const k in P.cds) { P.cds[k] -= dt; if (P.cds[k] <= 0) delete P.cds[k]; }
    P.potCd -= dt;
    if (P.dead || !P.char.voc) return;
    P.regT -= dt;
    if (P.regT <= 0) {
      P.regT = 1;
      if (S.phase !== 'hunt') { P.hp = Math.min(P.st.maxHp, P.hp + P.st.maxHp * 0.15); P.mp = Math.min(P.st.maxMp, P.mp + P.st.maxMp * 0.15); P.poison = null; }
      else {
        P.hp = Math.min(P.st.maxHp, P.hp + P.st.hpR); P.mp = Math.min(P.st.maxMp, P.mp + P.st.mpR);
        if (P.poison) {
          if (P.poison.until <= S.time) P.poison = null;
          else { const d = P.poison.dmg; P.hp -= d; this.fx({ k: 'num', x: P.x, y: P.y, v: d, c: '#60e030' }); if (P.hp <= 0) return this.killPlayer(P); }
        }
      }
    }
    P.stepT -= dt;
    if (P.stepT <= 0 && (P.inDir[0] || P.inDir[1])) this.tryStep(P, P.inDir[0], P.inDir[1], this.speedOf(P));
    P.atkCd -= dt;
    if (P.target != null) {
      const M = this.mon(P.target);
      if (!M) P.target = null;
      else if (P.atkCd <= 0 && S.phase === 'hunt') {
        const w = P.st.weapon;
        if (cheb(P, M) <= weaponRange(w)) {
          P.atkCd = ATK_SPEED;
          const [a, b] = autoDmgRange(P.char);
          const raw = ri(a, b);
          if (w && (w.kind === 'dist' || w.kind === 'wand')) this.fx({ k: 'proj', x1: P.x, y1: P.y, x2: M.x, y2: M.y, c: w.kind === 'wand' ? w.color : '#e0e0d0', s: w.kind === 'wand' ? 5 : 3 });
          if (P.stepT <= 0) P.dir = DIRN(Math.sign(M.x - P.x), Math.sign(M.y - P.y));
          this.hitMon(M, raw, P, { phys: !(w && w.kind === 'wand'), c: w && w.kind === 'wand' ? w.color : '#ff3030' });
        }
      }
    }
  },

  updateLobby(dt) {
    const S = this.S, list = [...S.players.values()];
    const all = list.length > 0 && list.every(p => p.char.voc && p.ready);
    if (all) {
      if (!S.counting) { S.counting = true; S.startT = 3; this.log('Everyone is ready — the hunt begins!', '#ffe080'); }
      S.startT -= dt;
      if (S.startT <= 0) { S.counting = false; this.startHunt(); }
    } else S.counting = false;
  },

  // ---------------------------------------------------------- waves
  // Every wave has a time limit. Clear it early for a speed bonus and a short breather;
  // if the timer runs out the next wave pours in on top of whatever is still alive.
  startHunt() {
    const S = this.S, sv = this.save;
    S.zone = clamp(S.selZone | 0, 0, unlockedZones(sv) - 1);
    const zone = ZONES[S.zone], pr = sv.prog[zone.id];
    S.tier = clamp(S.selTier | 0, 0, pr.maxTier);
    const resume = sv.run && sv.run.zone === zone.id && sv.run.tier === S.tier ? sv.run.wave : 0;
    S.phase = 'hunt'; S.map = zone.id; S.monsters = []; S.queue = []; S.wave = resume; S.waveState = 'break'; S.timer = 5; S.waveMax = 5;
    S.runStats = { exp: 0, gold: 0, items: 0, startWave: resume, kills: 0, t0: S.time };
    S.occ.clear();
    for (const P of S.players.values()) { P.dead = false; P.target = null; P.ready = false; P.poison = null; P.hp = P.st.maxHp; P.mp = P.st.maxMp; P.inDir = [0, 0]; this.place(P); }
    sv.run = { zone: zone.id, tier: S.tier, wave: resume };
    this.fx({ k: 'ban', s: zone.name + (S.tier ? ' — Tier ' + S.tier : ''), sub: resume ? 'Resuming from wave ' + (resume + 1) : 'Survive ' + WAVE_TPL.length + ' waves — they come on a timer!' });
    this.markMeta(); this.doSave();
    this.hook('start', S.zone, S.tier);
  },
  buildQueue(w) {
    const n = Math.max(1, this.S.players.size), q = [], bosses = [];
    for (const [type, cnt] of this.waves()[w - 1]) {
      if (MONS[type].boss) { for (let i = 0; i < cnt; i++) bosses.push(type); continue; }
      const c = Math.max(1, Math.round(cnt * BAL.partyCount(n)));
      for (let i = 0; i < c; i++) q.push(type);
    }
    for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [q[i], q[j]] = [q[j], q[i]]; }
    return bosses.concat(q);
  },
  nextWave() {
    const S = this.S, total = WAVE_TPL.length;
    S.wave++;
    const carry = S.queue; S.queue = this.buildQueue(S.wave).concat(carry);
    S.waveState = 'fight'; S.timer = S.waveMax = WAVE_TIME[S.wave - 1]; S.spawnT = 0.3;
    S.spawnGap = clamp(S.waveMax * 0.35 / Math.max(1, S.queue.length), 0.2, 0.8);
    this.save.run.wave = S.wave - 1;
    // fallen friends return at the start of every wave
    let rev = 0;
    for (const P of S.players.values()) if (P.dead) { P.dead = false; P.poison = null; P.hp = P.st.maxHp * 0.5; P.mp = P.st.maxMp * 0.5; this.rebuildOcc(); this.place(P); rev++; }
    const boss = S.queue.some(t => MONS[t].boss);
    this.fx({ k: 'ban', s: 'Wave ' + S.wave + ' / ' + total, sub: boss ? 'A mighty foe approaches!' : (rev ? 'Fallen friends rejoin the fight' : S.waveMax + 's on the clock') });
    this.markMeta();
  },
  updateWave(dt) {
    const S = this.S, total = WAVE_TPL.length;
    S.timer -= dt;
    if (S.waveState === 'break') {
      if (S.timer <= 0) this.nextWave();
    } else {
      S.spawnT -= dt;
      while (S.spawnT <= 0 && S.queue.length && S.monsters.length < MON_CAP) {
        if (!this.spawn(S.queue[0])) { S.spawnT = 0.2; break; }
        S.queue.shift(); S.spawnT += S.spawnGap;
      }
      const best = this.save.prog[ZONES[S.zone].id];
      if (!S.queue.length && !S.monsters.length) {
        best.best = Math.max(best.best, S.wave); this.save.run.wave = S.wave;
        if (S.wave >= total) return this.endRun(true);
        const left = Math.max(0, S.timer), z = zoneBase(S.zone), bonus = Math.round(left * z.gold * tierMul(S.tier).gold * 0.6);
        if (bonus > 0) { this.save.gold += bonus; if (S.runStats) S.runStats.gold += bonus; }
        S.waveState = 'break'; S.timer = S.waveMax = 3;
        this.fx({ k: 'ban', s: 'Wave ' + S.wave + ' cleared!', sub: bonus ? 'Speed bonus: +' + bonus + ' gold' : '' });
        this.markMeta();
      } else if (S.timer <= 0 && S.wave < total) {
        best.best = Math.max(best.best, S.wave);
        this.log("Time's up — the next wave is already here!", '#ff9060');
        this.nextWave();
      }
    }
    if (S.players.size && !this.alivePlayers().length) this.endRun(false);
  },
  spawn(type, at) {
    const S = this.S, m = this.map();
    let x, y;
    if (at) { const o = {}; this.rebuildOcc(); if (!this.place(o, at.x, at.y)) return false; S.occ.delete(o.y * m.W + o.x); x = o.x; y = o.y; }
    else {
      const gates = m.gates.filter(([gx, gy]) => this.free(gx, gy));
      if (!gates.length) return false;
      [x, y] = gates[Math.floor(Math.random() * gates.length)];
    }
    const d = MONS[type], tm = tierMul(S.tier), n = Math.max(1, S.players.size);
    const hp = Math.round(d.hp * tm.hp * (d.boss ? BAL.bossHp(n) : 1));
    const M = { id: S.nextMid++, type, x, y, hp, mhp: hp, dir: 's', stepT: 0.4, atkCd: 1, spCd: (d.aoe ? d.aoe.cd * 0.6 : 3), sumCd: d.summon ? d.summon.cd * 0.5 : 0, healCd: 2, rCd: 1,
      threat: {}, target: null, slowUntil: 0, dm: tm.dmg, summoned: !!at };
    S.monsters.push(M); S.occ.set(y * m.W + x, M);
    if (d.boss) this.log(d.name + ' has appeared!', '#ff6060');
    return true;
  },
  endRun(win) {
    const S = this.S, sv = this.save, rs = S.runStats || { exp: 0, gold: 0 }, zone = ZONES[S.zone], pr = sv.prog[zone.id];
    if (S.phase !== 'hunt') return;
    if (win) {
      const bonus = Math.round(zoneBase(S.zone).gold * 80 * tierMul(S.tier).gold); sv.gold += bonus; rs.gold += bonus;
      pr.clears++;
      const newTier = S.tier + 1 > pr.maxTier; pr.maxTier = Math.max(pr.maxTier, S.tier + 1);
      const nz = ZONES[S.zone + 1]; let unlocked = '';
      if (nz && !sv.prog[nz.id]) { sv.prog[nz.id] = newProg(); unlocked = nz.name; S.selZone = S.zone + 1; S.selTier = 0; }
      this.fx({ k: 'ban', s: 'VICTORY!', sub: zone.name + ' cleared · +' + bonus + ' gold' + (unlocked ? ' · ' + unlocked + ' unlocked!' : newTier ? ' · Tier ' + (S.tier + 1) + ' unlocked!' : '') });
      if (unlocked) this.log('A new hunting ground is open: ' + unlocked + '! New gear is in the shop.', '#ffe080');
    } else {
      this.fx({ k: 'ban', s: 'DEFEATED', sub: 'The party fell on wave ' + S.wave + '. You keep all exp & loot.' });
    }
    this.log('Run summary: +' + rs.exp + ' exp each, +' + rs.gold + ' gold, ' + rs.items + ' items looted.', '#ffe080');
    sv.run = null;
    S.phase = 'summary'; S.timer = 6;
    this.hook('end', win, S.zone, S.tier, S.wave, rs, S.time - (rs.t0 || 0));
    this.markMeta(); this.doSave();
  },
  toLobby() {
    const S = this.S;
    S.phase = 'lobby'; S.map = 'temple'; S.monsters = []; S.queue = []; S.counting = false;
    S.occ.clear();
    for (const P of S.players.values()) {
      P.dead = false; P.target = null; P.ready = false; P.poison = null; P.hp = P.st.maxHp; P.mp = P.st.maxMp; P.buffs = {}; P.inDir = [0, 0]; this.place(P);
    }
    this.markMeta();
  },

  // ---------------------------------------------------------- monsters
  updateMonster(M, dt) {
    const S = this.S, d = MONS[M.type];
    M.atkCd -= dt; M.stepT -= dt; M.spCd -= dt; M.sumCd -= dt; M.healCd -= dt; M.rCd -= dt;
    // --- support: shamans & witches heal the most wounded ally in range
    if (d.heal && M.healCd <= 0) {
      const hurt = S.monsters.filter(o => o.hp < o.mhp * 0.8 && cheb(o, M) <= d.heal.r).sort((a, b) => a.hp / a.mhp - b.hp / b.mhp)[0];
      if (hurt) {
        M.healCd = d.heal.cd; const a = Math.min(hurt.mhp - hurt.hp, Math.round(d.heal.amt * tierMul(S.tier).hp));
        hurt.hp += a; this.fx({ k: 'area', x: hurt.x, y: hurt.y, r: 0, c: '#60ff60' }); this.fx({ k: 'num', x: hurt.x, y: hurt.y, v: '+' + a, c: '#60ff60' });
      }
    }
    // --- summoners
    if (d.summon && M.sumCd <= 0 && S.monsters.length < MON_CAP - d.summon.n) {
      M.sumCd = d.summon.cd;
      this.fx({ k: 'say', mid: M.id, s: d.boss ? 'Rise, my servants!' : '...', c: '#ff60ff' });
      for (let i = 0; i < d.summon.n; i++) this.spawn(d.summon.type, M);
    }
    // --- targeting: closest player first, then whoever generates the most threat
    let tgt = M.target != null ? S.players.get(M.target) : null;
    if (tgt && (tgt.dead || !tgt.char.voc)) { tgt = null; M.target = null; }
    let best = null, bt = 0;
    for (const pid in M.threat) {
      const p = S.players.get(pid);
      if (!p || p.dead) { delete M.threat[pid]; continue; }
      if (M.threat[pid] > bt) { bt = M.threat[pid]; best = p; }
    }
    if (best && best !== tgt && (!tgt || bt > (M.threat[tgt.id] || 0) * 1.15)) tgt = best;
    if (!tgt) {
      let bd = 1e9;
      for (const p of this.alivePlayers()) { const dd = Math.hypot(p.x - M.x, p.y - M.y); if (dd < bd) { bd = dd; tgt = p; } }
    }
    M.target = tgt ? tgt.id : null;
    if (!tgt) return;
    const dist = cheb(M, tgt);

    // --- area attacks (boss stomps, dragon breath, hydra spit)
    if (d.aoe && M.spCd <= 0) {
      const c = d.aoe.at === 'self' ? M : tgt, reach = d.aoe.at === 'self' ? 0 : 4;
      if (dist <= reach || d.aoe.at === 'self') {
        const hit = this.alivePlayers().filter(p => cheb(p, c) <= d.aoe.r);
        if (hit.length) {
          M.spCd = d.aoe.cd;
          if (d.boss) this.fx({ k: 'say', mid: M.id, s: 'GRAAAH!', c: '#ff4040' });
          if (c !== M) this.fx({ k: 'proj', x1: M.x, y1: M.y, x2: c.x, y2: c.y, c: d.aoe.color, s: 8 });
          this.fx({ k: 'area', x: c.x, y: c.y, r: d.aoe.r, c: d.aoe.color });
          for (const p of hit) this.hurtPlayer(p, ri(d.aoe.dmg[0], d.aoe.dmg[1]) * M.dm, false, M);
        }
      }
    }
    // --- attacks: melee when adjacent, ranged attackers shoot on their own clock
    if (dist <= 1 && M.atkCd <= 0) {
      M.atkCd = 2; M.dir = DIRN(Math.sign(tgt.x - M.x), Math.sign(tgt.y - M.y));
      const dmg = this.hurtPlayer(tgt, ri(d.atk[0], d.atk[1]) * M.dm, true, M);
      if (d.drain && dmg > 0) M.hp = Math.min(M.mhp, M.hp + Math.round(dmg * d.drain));
      if (d.poison && Math.random() < d.poison.ch) this.poisonPlayer(tgt, d.poison, M.dm);
    } else if (d.ranged && dist > 1 && dist <= d.ranged.r && M.rCd <= 0) {
      M.rCd = d.ranged.cd;
      this.fx({ k: 'proj', x1: M.x, y1: M.y, x2: tgt.x, y2: tgt.y, c: d.ranged.color, s: d.ranged.magic ? 5 : 3 });
      this.hurtPlayer(tgt, ri(d.ranged.dmg[0], d.ranged.dmg[1]) * M.dm, false, M, d.ranged.magic);
    }
    // --- movement
    if (M.stepT <= 0) {
      const range = d.ranged ? Math.min(3, d.ranged.r) : 1;
      if (dist > range) {
        const spd = d.spd * (M.slowUntil > S.time ? 0.55 : 1), m = this.map();
        const blocked = new Set(S.occ.keys());
        let step = bfsStep(m, blocked, M.x, M.y, (x, y) => Math.max(Math.abs(x - tgt.x), Math.abs(y - tgt.y)) <= range);
        if (!step) { // path blocked by creatures: greedy fallback
          const dx = Math.sign(tgt.x - M.x), dy = Math.sign(tgt.y - M.y);
          for (const [ax, ay] of [[dx, dy], [dx, 0], [0, dy]]) if ((ax || ay) && this.free(M.x + ax, M.y + ay)) { step = [M.x + ax, M.y + ay]; break; }
        }
        if (step) {
          const ax = step[0] - M.x, ay = step[1] - M.y;
          this.moveTo(M, step[0], step[1]); M.dir = DIRN(ax, ay);
          M.stepT = (ax && ay ? 1.41 : 1) / spd;
        } else M.stepT = 0.3;
      }
    }
  },
  hitMon(M, raw, P, o = {}) {
    const d = MONS[M.type];
    if (M.hp <= 0) return;
    let dmg = Math.round(raw - (o.phys ? ri(0, d.arm) : ri(0, d.arm) * 0.3));
    if (dmg <= 0) { this.fx({ k: 'puff', x: M.x, y: M.y }); M.threat[P.id] = (M.threat[P.id] || 0) + 1; return; }
    dmg = Math.min(dmg, M.hp);
    M.hp -= dmg;
    M.threat[P.id] = (M.threat[P.id] || 0) + dmg + 1;
    if (this.S.runStats) this.S.runStats.dmg = (this.S.runStats.dmg || 0) + dmg;
    this.fx({ k: 'num', x: M.x, y: M.y, v: dmg, c: o.c || '#ff3030' }); // red numbers also draw blood on the client
    if (M.hp <= 0) this.killMon(M, P);
  },
  killMon(M, killer) {
    const S = this.S, sv = this.save, d = MONS[M.type], tm = tierMul(S.tier);
    S.monsters.splice(S.monsters.indexOf(M), 1);
    const W = this.map().W; if (S.occ.get(M.y * W + M.x) === M) S.occ.delete(M.y * W + M.x);
    for (const P of S.players.values()) if (P.target === M.id) P.target = null;
    this.fx({ k: 'die', x: M.x, y: M.y, ty: M.type });
    const exp = Math.round(d.exp * tm.exp * (M.summoned ? 0.3 : 1) * BAL.partyExp(Math.max(1, S.players.size)));
    for (const P of S.players.values()) { if (!P.char.voc) continue; P.char.exp += exp; P.char.totalExp += exp; }
    if (killer) killer.char.kills++;
    this.fx({ k: 'num', x: M.x, y: M.y, v: '+' + exp + ' exp', c: '#ffffff', up: 1 });
    if (S.runStats) { S.runStats.exp += exp; S.runStats.kills++; }
    if (M.summoned) return this.markMeta();
    // loot (auto-collected into the shared bag)
    const parts = [], add = (id, n = 1) => { this.bagAdd(id, n); parts.push((n > 1 ? n + ' ' : '') + ITEMS[id].name); if (S.runStats) S.runStats.items += n; };
    const gold = Math.round(ri(d.gold[0], d.gold[1]) * tm.gold);
    if (gold > 0) { sv.gold += gold; parts.push(gold + ' gold'); if (S.runStats) S.runStats.gold += gold; }
    let gotRare = false;
    if (d.junkId && Math.random() < 0.45) add(d.junkId);
    if (Math.random() < 0.035) add(Math.random() < 0.5 ? 'health_potion' : 'mana_potion');
    const gearRolls = d.boss ? 2 : (Math.random() < 0.022 * d.relHp * tm.loot ? 1 : 0);
    const fams = Object.keys(GEAR);
    for (let i = 0; i < gearRolls; i++) {
      const t = Math.min(GEAR_TIERS - 1, S.zone + (Math.random() < (d.boss ? 0.5 : 0.12) + 0.03 * S.tier ? 1 : 0));
      const id = fams[Math.floor(Math.random() * fams.length)] + t; add(id); if (t > S.zone) gotRare = true;
    }
    if (d.boss && d.unique && Math.random() < 0.35 + 0.1 * S.tier) { add(d.unique); gotRare = true; }
    if (d.boss) { add('health_potion', 3); add('mana_potion', 3); }
    this.log('Loot of ' + (d.boss ? d.name : 'a ' + d.name.toLowerCase()) + ': ' + (parts.length ? parts.join(', ') : 'nothing') + '.', gotRare ? '#ffb040' : '#9ad0ff');
    this.markMeta();
  },

  // ---------------------------------------------------------- damage & healing on players
  hurtPlayer(P, raw, melee, src, magic) {
    if (P.dead) return 0;
    const C = P.char, st = P.st, pierce = src && MONS[src.type].pierce;
    let d = raw;
    if (melee && st.def) d -= ri(0, Math.floor(st.def * (C.skills.shield + 5) / 30));
    if (!pierce) d -= magic ? ri(0, Math.floor(st.arm / 2)) : ri(Math.floor(st.arm / 2), st.arm);
    if (P.buffs.guard > this.S.time) d *= 0.6;
    d = Math.round(d);
    if (src) { // monsters remember who they are fighting
      if (src.target == null) src.target = P.id;
    }
    if (d <= 0) { this.fx({ k: 'puff', x: P.x, y: P.y }); return 0; }
    if (P.buffs.ward > this.S.time && P.mp > 0) {
      const a = Math.min(Math.floor(P.mp), d); P.mp -= a; d -= a;
      this.fx({ k: 'num', x: P.x, y: P.y, v: a, c: '#4060ff' });
      if (d <= 0) return a;
    }
    P.hp -= d;
    if (this.S.runStats) this.S.runStats.taken = (this.S.runStats.taken || 0) + d;
    this.fx({ k: 'num', x: P.x, y: P.y, v: d, c: '#ff3030' });
    if (P.hp <= 0) this.killPlayer(P);
    return d;
  },
  poisonPlayer(P, po, mul) {
    if (P.dead || P.st.pimm) return;
    const dmg = Math.max(1, Math.round(po.dmg * mul));
    if (!P.poison || P.poison.dmg <= dmg) P.poison = { dmg, until: this.S.time + po.t };
    else P.poison.until = Math.max(P.poison.until, this.S.time + po.t);
  },
  killPlayer(P) {
    const S = this.S;
    P.hp = 0; P.dead = true; P.target = null; P.char.deaths++; P.poison = null;
    const W = this.map().W; if (S.occ.get(P.y * W + P.x) === P) S.occ.delete(P.y * W + P.x);
    for (const M of S.monsters) { delete M.threat[P.id]; if (M.target === P.id) M.target = null; }
    this.fx({ k: 'pdie', x: P.x, y: P.y });
    if (S.runStats) S.runStats.deaths = (S.runStats.deaths || 0) + 1;
    this.log(P.name + ' has fallen! They return when the next wave starts.', '#ff6060');
  },
  healPlayer(P, amt, cure) {
    if (P.dead) return;
    const h = Math.min(Math.round(amt), Math.round(P.st.maxHp - P.hp));
    P.hp = Math.min(P.st.maxHp, P.hp + amt);
    if (cure) P.poison = null;
    this.fx({ k: 'num', x: P.x, y: P.y, v: '+' + Math.max(0, h), c: '#60ff60' });
  },

  // ---------------------------------------------------------- spells & potions
  cast(P, id) {
    const S = this.S, C = P.char, sp = SPELLS[id], lv = C.spells[id];
    if (!sp || !lv || P.dead || !C.voc) return;
    if (P.cds[id] > 0) return;
    if (P.mp < sp.mana) return this.tell(P, 'You do not have enough mana.', '#ff9090');
    const offensive = ['target', 'chain', 'aoeTarget', 'aoeSelf', 'taunt'].includes(sp.kind);
    if (offensive && S.phase !== 'hunt') return this.tell(P, 'Save it for the hunt!', '#c0c0c0');
    let M = null;
    if (['target', 'chain', 'aoeTarget'].includes(sp.kind)) {
      M = this.mon(P.target);
      if (!M) return this.tell(P, 'Select a target first (click a monster or press Space).', '#ff9090');
      if (cheb(P, M) > sp.range) return this.tell(P, 'Your target is too far away.', '#ff9090');
    }
    P.mp -= sp.mana; P.cds[id] = spellCd(id, lv);
    const [lo, hi] = spellRange(id, C, lv) || [0, 0];
    const roll = () => ri(lo, hi);
    this.fx({ k: 'say', id: P.id, s: sp.words, c: '#ffa040' });
    const cellsAround = (cx, cy, r) => S.monsters.filter(m => Math.max(Math.abs(m.x - cx), Math.abs(m.y - cy)) <= r);
    switch (sp.kind) {
      case 'heal': this.healPlayer(P, roll(), true); this.fx({ k: 'area', x: P.x, y: P.y, r: 0, c: sp.color }); break;
      case 'healAlly': {
        let best = P, br = P.hp / P.st.maxHp;
        for (const q of this.alivePlayers()) { const r = q.hp / q.st.maxHp; if (cheb(q, P) <= sp.range && r < br) { br = r; best = q; } }
        this.healPlayer(best, roll(), id === 'soothe'); this.fx({ k: 'area', x: best.x, y: best.y, r: 0, c: sp.color });
        if (best !== P) this.fx({ k: 'proj', x1: P.x, y1: P.y, x2: best.x, y2: best.y, c: sp.color, s: 5 });
        break;
      }
      case 'massHeal':
        this.fx({ k: 'area', x: P.x, y: P.y, r: sp.r, c: sp.color });
        for (const q of this.alivePlayers()) if (cheb(q, P) <= sp.r) this.healPlayer(q, roll());
        break;
      case 'target':
        if (sp.range > 1) this.fx({ k: 'proj', x1: P.x, y1: P.y, x2: M.x, y2: M.y, c: sp.color, s: 7 });
        this.fx({ k: 'area', x: M.x, y: M.y, r: 0, c: sp.color });
        this.hitMon(M, roll(), P, { phys: sp.phys, c: sp.phys ? '#ff3030' : sp.color });
        break;
      case 'chain': {
        const jumps = sp.jumps + (lv >= 3 ? 1 : 0) + (lv >= 6 ? 1 : 0);
        const hit = [M]; let last = M;
        for (let j = 0; j < jumps; j++) {
          const nx = S.monsters.filter(m => !hit.includes(m) && cheb(m, last) <= 3).sort((a, b) => cheb(a, last) - cheb(b, last))[0];
          if (!nx) break; hit.push(nx); last = nx;
        }
        let from = P;
        for (const m of hit) { this.fx({ k: 'proj', x1: from.x, y1: from.y, x2: m.x, y2: m.y, c: sp.color, s: 6 }); this.fx({ k: 'area', x: m.x, y: m.y, r: 0, c: sp.color }); from = m; }
        for (const m of hit) if (S.monsters.includes(m)) this.hitMon(m, roll(), P, { phys: false, c: sp.color });
        break;
      }
      case 'aoeSelf': case 'aoeTarget': {
        const c = sp.kind === 'aoeSelf' ? P : M;
        if (sp.kind === 'aoeTarget') this.fx({ k: 'proj', x1: P.x, y1: P.y, x2: M.x, y2: M.y, c: sp.color, s: 4 });
        this.fx({ k: 'area', x: c.x, y: c.y, r: sp.r, c: sp.color });
        for (const m of cellsAround(c.x, c.y, sp.r)) {
          if (sp.slow) m.slowUntil = S.time + sp.slow;
          this.hitMon(m, roll(), P, { phys: sp.phys, c: sp.phys ? '#ff3030' : sp.color });
        }
        break;
      }
      case 'taunt':
        this.fx({ k: 'area', x: P.x, y: P.y, r: sp.r, c: sp.color });
        for (const m of cellsAround(P.x, P.y, sp.r)) {
          let top = 0; for (const k in m.threat) top = Math.max(top, m.threat[k]);
          m.threat[P.id] = top * 1.5 + 60 * lv; m.target = P.id;
        }
        break;
      case 'buff':
        P.buffs[sp.buff] = S.time + sp.dur + (lv - 1) * (sp.durLv || 0);
        this.fx({ k: 'area', x: P.x, y: P.y, r: 0, c: sp.color });
        break;
    }
  },
  potion(P, id) {
    const it = ITEMS[id];
    if (!it || !it.use || P.dead || P.potCd > 0 || !P.char.voc) return;
    if (!this.bagTake(id)) return this.tell(P, 'The party has no ' + it.name + 's left.', '#ff9090');
    P.potCd = 1;
    const L = P.char.level;
    if (it.use === 'hp') this.healPlayer(P, 60 + 5 * L + ri(0, 20));
    else { const a = 50 + 4 * L + ri(0, 20); P.mp = Math.min(P.st.maxMp, P.mp + a); this.fx({ k: 'num', x: P.x, y: P.y, v: '+' + a, c: '#6080ff' }); }
    this.fx({ k: 'area', x: P.x, y: P.y, r: 0, c: it.use === 'hp' ? '#ff6060' : '#6080ff' });
    this.markMeta();
  },

  // ---------------------------------------------------------- intents from players
  act(pid, m) {
    const S = this.S, P = S.players.get(pid);
    if (!P || !m) return;
    const C = P.char, sv = this.save, lobby = S.phase === 'lobby';
    switch (m.t) {
      case 'dir': if (Array.isArray(m.d)) P.inDir = [clamp(m.d[0] | 0, -1, 1), clamp(m.d[1] | 0, -1, 1)]; break;
      case 'target': P.target = this.mon(m.id) ? m.id : null; break;
      case 'cast': this.cast(P, m.s); break;
      case 'pot': this.potion(P, m.i); break;
      case 'class':
        if (!C.voc && VOCS[m.v]) {
          const v = VOCS[m.v]; C.voc = m.v; C.equip = Object.assign({}, v.start); C.spells = { mend: 1 };
          Object.assign(C.skills, v.startSkills);
          this.refresh(P); P.hp = P.st.maxHp; P.mp = P.st.maxMp;
          this.log(P.name + ' is now a ' + v.name + '.', '#a0ffa0'); this.markMeta();
        }
        break;
      case 'spend': {
        if (!lobby) return this.tell(P, 'You can only train in the temple between hunts.', '#ff9090');
        const n = clamp(m.n | 0, 1, 100); let did = 0;
        for (let i = 0; i < n; i++) {
          const cost = m.s === 'level' ? levelCost(C.level) : SKILLS.includes(m.s) ? skillCost(C, m.s) : Infinity;
          if (C.exp < cost) break;
          C.exp -= cost; did++;
          if (m.s === 'level') C.level++; else C.skills[m.s]++;
        }
        if (did) {
          this.refresh(P); P.hp = P.st.maxHp; P.mp = P.st.maxMp;
          if (m.s === 'level') { this.log(P.name + ' advanced to level ' + C.level + '!', '#ffffff'); this.fx({ k: 'say', id: P.id, s: 'Level ' + C.level + '!', c: '#ffffff' }); }
          else this.tell(P, 'You advanced to ' + SKILL_NAMES[m.s] + ' ' + C.skills[m.s] + '.', '#ffffff');
          this.hook('upgrade', P, m.s, did);
          this.markMeta();
        }
        break;
      }
      case 'learn': {
        const sp = SPELLS[m.s];
        if (!lobby || !sp || C.spells[m.s] || !spellAllowed(m.s, C.voc)) return;
        if (C.level < sp.lvl) return this.tell(P, 'You need level ' + sp.lvl + ' to learn ' + sp.name + '.', '#ff9090');
        if (sv.gold < sp.price) return this.tell(P, 'The party needs ' + sp.price + ' gold.', '#ff9090');
        sv.gold -= sp.price; C.spells[m.s] = 1;
        this.hook('upgrade', P, 'learn', 1);
        this.log(P.name + ' learned ' + sp.name + '!', '#ffe080'); this.markMeta();
        break;
      }
      case 'upspell': {
        const lv = C.spells[m.s];
        if (!lobby || !lv || lv >= SPELL_MAX) return;
        const cost = spellUpCost(m.s, lv);
        if (sv.gold < cost) return this.tell(P, 'The party needs ' + cost + ' gold.', '#ff9090');
        sv.gold -= cost; C.spells[m.s] = lv + 1;
        this.hook('upgrade', P, 'upspell', 1);
        this.log(P.name + "'s " + SPELLS[m.s].name + ' is now level ' + (lv + 1) + '.', '#ffe080'); this.markMeta();
        break;
      }
      case 'equip': {
        const it = ITEMS[m.i]; if (!it || !it.slot || !this.bagTake(m.i)) return;
        const slot = it.slot;
        if (C.equip[slot]) this.bagAdd(C.equip[slot]);
        C.equip[slot] = m.i;
        if (slot === 'weapon' && it.twoHand && C.equip.shield) { this.bagAdd(C.equip.shield); delete C.equip.shield; }
        if (slot === 'shield') { const w = ITEMS[C.equip.weapon]; if (w && w.twoHand) { this.bagAdd(C.equip.weapon); delete C.equip.weapon; } }
        this.refresh(P); this.markMeta();
        break;
      }
      case 'unequip': if (C.equip[m.s]) { this.bagAdd(C.equip[m.s]); delete C.equip[m.s]; this.refresh(P); this.markMeta(); } break;
      case 'buy': {
        const it = ITEMS[m.i]; const n = clamp(m.n | 0, 1, 100);
        if (!lobby || !it || !it.price || !shopList(sv).includes(m.i)) return;
        if (sv.gold < it.price * n) return this.tell(P, 'Not enough gold.', '#ff9090');
        sv.gold -= it.price * n; this.bagAdd(m.i, n); this.markMeta();
        break;
      }
      case 'sell': {
        const it = ITEMS[m.i]; if (!lobby || !it) return;
        const n = Math.min(clamp(m.n | 0, 1, 9999), sv.bag[m.i] || 0); if (!n) return;
        this.bagTake(m.i, n); sv.gold += it.value * n; this.markMeta();
        break;
      }
      case 'sellJunk': {
        if (!lobby) return; let g = 0;
        for (const id in sv.bag) if (ITEMS[id] && ITEMS[id].junk) { g += ITEMS[id].value * sv.bag[id]; delete sv.bag[id]; }
        if (g) { sv.gold += g; this.log(P.name + ' sold creature products for ' + g + ' gold.', '#ffe080'); this.markMeta(); }
        break;
      }
      case 'ready': if (lobby && C.voc) P.ready = !!m.v; break;
      case 'chat': {
        const s = String(m.s || '').slice(0, 120).trim(); if (!s) return;
        this.fx({ k: 'chat', id: P.id, n: P.name, s });
        break;
      }
      case 'zone':
        if (pid === 'host' && lobby) {
          S.selZone = clamp(m.z | 0, 0, unlockedZones(sv) - 1);
          S.selTier = clamp(m.v | 0, 0, sv.prog[ZONES[S.selZone].id].maxTier); this.markMeta();
        }
        break;
      case 'tier': if (pid === 'host' && lobby) { S.selTier = clamp(m.v | 0, 0, sv.prog[ZONES[S.selZone].id].maxTier); this.markMeta(); } break;
      case 'retreat': if (pid === 'host' && S.phase === 'hunt') { this.log('The host called a retreat.', '#ffb040'); this.endRun(false); } break;
      case 'abandon': if (pid === 'host' && lobby) { sv.run = null; this.markMeta(); } break;
    }
  },

  // ---------------------------------------------------------- network messages
  // Snapshots are deltas: only players/monsters whose row changed since the last send are included.
  // Data channels are reliable & ordered, so deltas can't get lost. A full keyframe goes out on map change,
  // when someone joins, and every 10s as a safety net.
  // Player row: [id, name, voc, level, x, y, hp, maxHp, mp, maxMp, dir, target, dead, speed, ready, weapon, shield, buffs]
  // Monster row: [id, type, x, y, hp, maxHp, dir, speed]
  sendSnap() {
    const S = this.S, r1 = v => Math.round(v * 10) / 10;
    if (!this.prev) this.prev = { p: new Map(), m: new Map(), me: new Map(), h: '', key: -99, map: '' };
    const pv = this.prev;
    const full = this.forceFull || S.map !== pv.map || S.time - pv.key > 10;
    if (full) { pv.p.clear(); pv.m.clear(); pv.me.clear(); pv.h = ''; pv.key = S.time; pv.map = S.map; this.forceFull = false; }
    const out = { t: 's' };
    if (full) out.f = 1;
    const h = { ph: S.phase, mp: S.map, z: S.zone, w: S.wave, wt: WAVE_TPL.length, ws: S.waveState, tm: Math.max(0, Math.ceil(S.timer)), tmx: S.waveMax,
      left: S.queue.length + S.monsters.length, tier: S.tier, st: S.counting ? Math.ceil(S.startT) : 0 };
    const hk = JSON.stringify(h); if (hk !== pv.h) { pv.h = hk; out.h = h; }
    const diff = (store, rows, key) => {
      const changed = [], seen = new Set();
      for (const row of rows) { const id = row[0], k = JSON.stringify(row); seen.add(id); if (store.get(id) !== k) { store.set(id, k); changed.push(row); } }
      const gone = []; for (const id of store.keys()) if (!seen.has(id)) { store.delete(id); gone.push(id); }
      if (changed.length) out[key] = changed;
      if (gone.length) out['g' + key] = gone;
    };
    diff(pv.p, [...S.players.values()].map(P => {
      const bf = (P.buffs.haste > S.time ? 'h' : '') + (P.buffs.guard > S.time ? 'g' : '') + (P.buffs.ward > S.time ? 'w' : '') + (P.poison ? 'p' : '');
      return [P.id, P.name, P.char.voc, P.char.level, P.x, P.y, Math.ceil(P.hp), P.st.maxHp, Math.floor(P.mp), P.st.maxMp, P.dir, P.target,
        P.dead ? 1 : 0, r1(this.speedOf(P)), P.ready ? 1 : 0, P.char.equip.weapon || '', P.char.equip.shield || '', bf];
    }), 'p');
    diff(pv.m, S.monsters.map(M => [M.id, M.type, M.x, M.y, M.hp, M.mhp, M.dir, r1(MONS[M.type].spd * (M.slowUntil > S.time ? 0.55 : 1))]), 'm');
    if (S.fx.length) out.fx = S.fx.splice(0);
    // cooldowns are only interesting to the player who owns them
    for (const P of S.players.values()) {
      const cd = {}; for (const k in P.cds) cd[k] = r1(P.cds[k]);
      const me = [cd, P.potCd > 0 ? r1(P.potCd) : 0], k = JSON.stringify(me);
      const msg = pv.me.get(P.id) !== k ? Object.assign({}, out, { me }) : out;
      pv.me.set(P.id, k);
      if (Object.keys(msg).length === 1) continue; // nothing changed for this player
      if (P.id === 'host') Client.applySnap(msg); else Net.sendTo(P.id, msg);
    }
  },
  metaMsg() {
    const sv = this.save, chars = {};
    for (const P of this.S.players.values()) chars[P.name] = P.char; // only characters currently in the room
    return { t: 'm', chars, bag: sv.bag, gold: sv.gold, prog: sv.prog, run: sv.run, sel: this.S.selTier, selZ: this.S.selZone, code: Net.code, online: Net.online, saved: this.lastSaveAt };
  },
};
