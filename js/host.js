'use strict';
// ============================================================
// Host-authoritative simulation. Only the host runs this.
// Clients send intents; the host broadcasts delta snapshots (10/s) and meta (on change).
// Host.headless = true runs the same simulation without network/saving (used by the balance simulator).
// ============================================================
const newProg = () => ({ maxTier: 0, clears: 0, best: 0 });
function newSave(code) {
  return { v: 2, code, chars: {}, bag: { health_potion: 8, mana_potion: 8 }, gold: 150,
    prog: { rook: newProg() }, quests: {}, run: null, created: Date.now(), updated: Date.now() };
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
  if (!sv.quests) sv.quests = {}; // added with quests; additive, no version bump needed
  // hunting grounds 11-50 were added later: a zone already cleared opens the next one (additive, no version bump)
  ZONES.forEach((z, i) => { const p = sv.prog[z.id], nz = ZONES[i + 1]; if (p && p.maxTier > 0 && nz && !sv.prog[nz.id]) sv.prog[nz.id] = newProg(); });
  for (const c of Object.values(sv.chars)) for (const id in c.spells) if (!SPELLS[id]) delete c.spells[id];
  return sv;
}
const unlockedZones = sv => ZONES.filter(z => sv.prog[z.id]).length;
const questOpen = (sv, id) => !!sv.prog[QUESTS[id].open];
// The shop sells gear up to the highest unlocked zone's tier (it shows that tier and the one below), plus runes.
function shopList(sv) {
  const top = Math.min(GEAR_TIERS - 2, unlockedZones(sv) - 1), out = ['health_potion', 'mana_potion'];
  for (const id in RUNES) out.push(id);
  for (const fam in GEAR) for (let t = Math.max(0, top - 1); t <= top; t++) out.push(fam + t);
  return out;
}
const runePrice = (id, sv) => Math.round(RUNES[id].price * runeCost(unlockedZones(sv) - 1));
const itemPrice = (id, sv) => ITEMS[id].rune ? runePrice(id, sv) : ITEMS[id].price;
const WALL_OCC = { wall: true };
const DIRN = (dx, dy) => dx > 0 ? 'e' : dx < 0 ? 'w' : dy < 0 ? 'n' : 's';
const MON_CAP = 70;
const SUMMARY_T = 2.5; // seconds on the victory/defeat screen before everyone is back in the temple
// per-player combat stats for the wave/hunt report: damage dealt, damage taken, healing on self, healing on others
const newStats = () => ({ d: 0, t: 0, hs: 0, ho: 0 });
const DIR8 = (dx, dy) => [Math.sign(dx), Math.sign(dy)];

const Host = {
  S: null, save: null, saveAcc: 0, snapAcc: 0, metaAcc: 0, metaDirty: true, lastSaveAt: 0, headless: false, hooks: null,

  init(save) {
    this.save = migrateSave(save);
    this.S = { phase: 'lobby', map: 'temple', time: 0, players: new Map(), monsters: [], nextMid: 1, occ: new Map(),
      wave: 0, waveState: 'break', timer: 0, waveMax: 1, queue: [], spawnT: 0, zone: 0, tier: 0, selZone: 0, selTier: 0, counting: false, startT: 0, fx: [], runStats: null,
      fields: [], tele: [], pmarks: [], selQuest: null, quest: null, q: null };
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
    try { this.save.updated = Date.now(); localStorage.setItem(this.saveKey || SAVE_KEY, JSON.stringify(this.save)); this.lastSaveAt = Date.now(); this.markMeta(); }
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
  // host removes a friend from the room: tell them, then close the connection (Net's close handler calls onLeave)
  kick(pid) {
    const P = this.S.players.get(pid); if (!P || pid === 'host') return;
    this.log(P.name + ' was kicked by the host.', '#ff9060');
    Net.sendTo(pid, { t: 'kick' });
    const c = Net.conns.get(pid); setTimeout(() => { if (c && c.gone) c.gone(); else this.onLeave(pid); }, 300);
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
      atkCd: 0, cds: {}, buffs: {}, regT: 1, potCd: 0, ready: false, st: null, poison: null, ally: null, runeCd: 0, shield: null, hot: null, reviveAt: 0,
      ws: newStats(), rs: newStats() };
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
    for (const M of this.S.monsters) if (!M.noOcc) o.set(M.y * W + M.x, M); // cages sit on their prisoner's tile
    for (const f of this.S.fields) if (f.k === 'w') o.set(f.y * W + f.x, WALL_OCC); // magic walls block like creatures do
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
    if (S.phase === 'hunt') {
      if (S.quest) this.updateQuest(dt); else this.updateWave(dt);
      this.updateFields(); this.updateTele(); this.updateObjects();
      for (const M of S.monsters.slice()) if (M.hp > 0) this.updateMonster(M, dt);
    }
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
    P.potCd -= dt; P.runeCd -= dt;
    if (P.dead && P.reviveAt && S.time >= P.reviveAt) this.revive(P, 0.5);
    if (P.dead || !P.char.voc) return;
    P.regT -= dt;
    if (P.regT <= 0) {
      P.regT = 1;
      if (S.phase !== 'hunt') { P.hp = Math.min(P.st.maxHp, P.hp + P.st.maxHp * 0.15); P.mp = Math.min(P.st.maxMp, P.mp + P.st.maxMp * 0.15); P.poison = null; }
      else {
        P.hp = Math.min(P.st.maxHp, P.hp + P.st.hpR); P.mp = Math.min(P.st.maxMp, P.mp + P.st.mpR);
        if (P.hot) { if (P.hot.until <= S.time) P.hot = null; else this.healPlayer(P, P.hot.per, false, S.players.get(P.hot.by)); }
        if (P.poison) {
          if (P.poison.until <= S.time) P.poison = null;
          else { const d = P.poison.dmg; P.hp -= d; this.stat(P, 't', d); this.fx({ k: 'num', x: P.x, y: P.y, v: d, c: '#60e030' }); if (P.hp <= 0) return this.killPlayer(P); }
        }
      }
    }
    if (P.caged) { if (!this.mon(P.caged)) P.caged = null; else return; } // caged: no moving or attacking until freed
    P.stepT -= dt;
    if (P.stepT <= 0 && (P.inDir[0] || P.inDir[1]) && !(this.S.quest && QUESTS[this.S.quest].rooted)) this.tryStep(P, P.inDir[0], P.inDir[1], this.speedOf(P));
    P.atkCd -= dt;
    if (P.target != null) {
      const M = this.mon(P.target);
      if (!M) P.target = null;
      else if (P.atkCd <= 0 && S.phase === 'hunt') {
        const w = P.st.weapon;
        if (cheb(P, M) <= weaponRange(w)) {
          P.atkCd = ATK_SPEED * ((w && w.aspd) || 1);
          if (MONS[M.type].immuneAuto) { this.fx({ k: 'num', x: M.x, y: M.y, v: 'immune', c: '#a0a0b0', up: 1 }); return; }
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
    if (S.selQuest && QUESTS[S.selQuest] && questOpen(sv, S.selQuest)) return this.startQuest(S.selQuest);
    S.quest = null; S.fields = []; S.tele = []; S.pmarks = []; this.resetStats(true);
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
    this.resetStats(false);
    S.waveState = 'fight'; S.timer = S.waveMax = WAVE_TIME[S.wave - 1]; S.spawnT = 0.3;
    S.spawnGap = clamp(S.waveMax * 0.35 / Math.max(1, S.queue.length), 0.2, 0.8);
    this.save.run.wave = S.wave - 1;
    // fallen friends return at the start of every wave
    let rev = 0;
    for (const P of S.players.values()) if (P.dead) { this.revive(P, 0.5); rev++; }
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
        this.report('Wave ' + S.wave + ' report', 'ws');
        if (S.wave >= total) return this.endRun(true);
        const left = Math.max(0, S.timer), z = zoneBase(S.zone), bonus = Math.round(left * z.gold * tierMul(S.tier).gold * 0.6);
        if (bonus > 0) { this.save.gold += bonus; if (S.runStats) S.runStats.gold += bonus; }
        S.waveState = 'break'; S.timer = S.waveMax = 3;
        this.fx({ k: 'ban', s: 'Wave ' + S.wave + ' cleared!', sub: bonus ? 'Speed bonus: +' + bonus + ' gold' : '' });
        this.markMeta();
      } else if (S.wave >= total && S.timer <= -180) { // the last wave has no next wave: give up 3 minutes past its clock
        this.log('The boss wave dragged on too long — the party retreats.', '#ff9060');
        return this.endRun(false);
      } else if (S.timer <= 0 && S.wave < total) {
        best.best = Math.max(best.best, S.wave);
        this.log("Time's up — the next wave is already here!", '#ff9060');
        this.report('Wave ' + S.wave + ' report (time ran out)', 'ws');
        this.nextWave();
      }
    }
    if (S.players.size && !this.alivePlayers().length) this.endRun(false);
  },
  // Sinking Sanctum: ring index of a tile (0 = outermost walkable ring) and whether it has sunk
  ringOf(x, y) { const m = this.map(); return Math.min(x - 1, y - 1, m.W - 2 - x, m.H - 2 - y); },
  sunk(x, y) { const Q = this.S.q; return this.S.quest === 'sanctum' && Q && this.ringOf(x, y) < Q.sink; },
  revive(P, frac) {
    P.dead = false; P.reviveAt = 0; P.poison = null; P.hp = P.st.maxHp * frac; P.mp = P.st.maxMp * frac;
    this.rebuildOcc(); this.place(P);
  },
  // at: spawn near this point instead of a gate. Summoned monsters (default when `at` is given) give 30% exp and no loot.
  spawn(type, at, summoned = !!at) {
    const S = this.S, m = this.map();
    let x, y;
    if (at) { const o = {}; this.rebuildOcc(); if (!this.place(o, at.x, at.y)) return false; S.occ.delete(o.y * m.W + o.x); x = o.x; y = o.y; }
    else {
      const gates = m.gates.filter(([gx, gy]) => this.free(gx, gy));
      if (!gates.length) return false;
      [x, y] = gates[Math.floor(Math.random() * gates.length)];
    }
    const d = MONS[type], tm = tierMul(S.tier), n = this.scaleN();
    const hp = Math.round(d.hp * tm.hp * (d.boss ? BAL.bossHp(n) : 1));
    const M = { id: S.nextMid++, type, x, y, hp, mhp: hp, dir: 's', stepT: 0.4, atkCd: 1, spCd: (d.aoe ? d.aoe.cd * 0.6 : 3), sumCd: d.summon ? d.summon.cd * 0.5 : 0, healCd: 2, rCd: 1,
      threat: {}, target: null, slowUntil: 0, paraUntil: 0, burnT: 0, dm: tm.dmg, summoned,
      mT: d.mech ? d.mech.gap * 0.6 : 0, mi: 0, ph: 0, inv: false, castUntil: 0, fixUntil: 0, marks: null };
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
      this.report('Wave ' + S.wave + ' report', 'ws');
      this.fx({ k: 'ban', s: 'DEFEATED', sub: 'The party fell on wave ' + S.wave + '. You keep all exp & loot.' });
    }
    this.report('Hunt total', 'rs');
    this.log('Run summary: +' + rs.exp + ' exp each, +' + rs.gold + ' gold, ' + rs.items + ' items looted.', '#ffe080');
    sv.run = null;
    S.phase = 'summary'; S.timer = SUMMARY_T;
    this.hook('end', win, S.zone, S.tier, S.wave, rs, S.time - (rs.t0 || 0));
    this.markMeta(); this.doSave();
  },
  // ---------------------------------------------------------- quests (rules in QUESTS, data.js)
  startQuest(id) {
    const S = this.S, sv = this.save, q = QUESTS[id], m = MAPS[q.map], n = Math.max(2, S.players.size); // quests scale as for at least two players (see scaleN)
    S.quest = id; S.zone = q.z; S.tier = 0; S.map = q.map; S.phase = 'hunt';
    S.monsters = []; S.queue = []; S.fields = []; S.tele = []; S.pmarks = []; S.wave = 0; S.waveState = 'fight'; S.timer = S.waveMax = q.limit; this.resetStats(true);
    S.runStats = { exp: 0, gold: 0, items: 0, startWave: 0, kills: 0, t0: S.time };
    S.q = { t: 0, spawnT: 3, charge: 0, boss: false, prog: 0, held: false, alt: 0 };
    S.occ.clear();
    const order = m.pspots ? [...S.players.values()].sort((a, b) => (b.char.voc === "knight") - (a.char.voc === "knight")) : null;
    for (const P of S.players.values()) {
      P.dead = false; P.reviveAt = 0; P.target = null; P.ready = false; P.poison = null; P.shield = null; P.hot = null;
      P.hp = P.st.maxHp; P.mp = P.st.maxMp; P.inDir = [0, 0];
      const ps = order && m.pspots[order.indexOf(P)]; ps ? this.place(P, ps[0], ps[1]) : this.place(P);
      if (id === 'ronin') P.buffs.ward = 0; // no Mana Ward carried in from the temple
    }
    const st = sv.quests[id] || (sv.quests[id] = { done: 0, tries: 0 }); st.tries++;
    const boost = M => { M.mhp = M.hp = Math.round(M.mhp * BAL.bossHp(n)); };
    if (id === 'sentinels') for (const [x, y] of m.mspots) { this.spawn('sentinel', { x, y }, false); boost(S.monsters[S.monsters.length - 1]); }
    if (id === 'annihilation') {
      const demons = Math.max(2, Math.round(6 * BAL.partyCount(n))), flames = Math.max(1, Math.round(2 * BAL.partyCount(n)));
      m.mspots.slice(0, demons + flames).forEach(([x, y], i) => this.spawn(i < demons ? 'chamber_demon' : 'chamber_flame', { x, y }, false));
    }
    if (id === 'vault') S.q.altars = m.altars.slice(0, clamp(S.players.size, 1, 4)); // one altar per real player
    if (id === 'twins') { this.spawn('twin_sun', { x: 7, y: 8 }, false); this.spawn('twin_moon', { x: 17, y: 8 }, false); S.q.fall = {}; }
    if (id === 'sanctum') { this.spawn('sanctum_lord', { x: 12, y: 4 }, false); S.q.sink = 0; S.q.sinkT = 20; S.q.burnT = 1; }
    if (id === 'gauntlet') { S.q.gi = 0; S.q.gT = 2; }
    if (id === 'ritual') { this.spawn('blood_priest', { x: 12, y: 8 }, false); S.q.tot = m.mspots.map(() => 0); S.q.totId = m.mspots.map(() => null); }
    if (id === 'ascension') this.spawn('ascended', { x: 12, y: 5 }, false);
    if (id === 'storm') { S.q.markT = 3; S.q.lineT = 5; }
    this.fx({ k: 'ban', s: q.name, sub: q.rule });
    this.log('Quest rule: ' + q.rule, '#ffb040');
    this.markMeta(); this.doSave();
    this.hook('start', -1, 0);
  },
  updateQuest(dt) {
    const S = this.S, Q = S.q, n = this.scaleN(), pc = BAL.partyCount(n);
    Q.t += dt; S.timer -= dt; Q.spawnT -= dt;
    const trickle = (types, gap, cap) => {
      if (Q.spawnT > 0 || S.monsters.length >= cap) return;
      Q.spawnT = this.spawn(types[Q.alt++ % types.length], null, false) ? gap / pc : 0.3;
    };
    switch (S.quest) {
      case 'ronin': {
        trickle(['ronin'], 2.6, 30);
        if (!Q.boss && Q.t >= 20) { Q.boss = true; this.spawn('ronin_master', null, false); this.fx({ k: 'ban', s: 'The Ronin Master enters!', sub: 'Defeat him to claim the Katana' }); }
        const boss = S.monsters.find(m => m.type === 'ronin_master');
        if (Q.boss && !boss) return this.endQuest(true);
        Q.prog = boss ? Math.round(100 * (1 - boss.hp / boss.mhp)) : 0;
        break;
      }
      case 'sentinels': {
        trickle(['stone_guard'], 5, 24);
        const sens = S.monsters.filter(m => m.type === 'sentinel');
        for (const s of sens) if (s.dormant && s.dormant <= S.time) {
          s.dormant = 0; s.hp = s.mhp; this.fx({ k: 'say', mid: s.id, s: 'The sentinel rebuilds itself!', c: '#a0c8ff' });
        }
        Q.prog = sens.filter(s => s.dormant).length;
        if (sens.length && sens.every(s => s.dormant)) {
          const P = this.alivePlayers()[0];
          for (const s of sens) { s.dormant = 0; this.killMon(s, P); }
          return this.endQuest(true);
        }
        break;
      }
      case 'vault': {
        trickle(['vault_imp', 'vault_fiend', 'vault_fiend'], 2.4, 30);
        const alive = this.alivePlayers();
        Q.held = Q.altars.every(([x, y]) => alive.some(p => p.x === x && p.y === y));
        Q.charge = clamp(Q.charge + (Q.held ? dt / 40 : -dt / 80), 0, 1);
        Q.prog = Math.floor(Q.charge * 100);
        if (Q.charge >= 1) return this.endQuest(true);
        break;
      }
      case 'annihilation':
        Q.prog = S.monsters.length;
        if (!S.monsters.length) return this.endQuest(true);
        break;
      case 'storm': { // survive: marks under everyone, sweeping storm lines, spirits trickling in
        trickle(['storm_spirit'], 3.5, 16);
        const z = zoneBase(13), k = z.atk * 3 * BAL.mechDmg, dmg = [Math.round(k * 0.8), Math.round(k * 1.2)], m = this.map();
        Q.markT -= dt; Q.lineT -= dt;
        if (Q.markT <= 0) { Q.markT = 2.4; for (const P of this.alivePlayers()) this.addTele(null, this.shape('circle', P.x, P.y, { r: 1 }), teleDelay(2, 13), dmg, '#80a0ff', { pct: BAL.mechPct }); }
        if (Q.lineT <= 0) {
          Q.lineT = 5; const tiles = [], horiz = Q.alt++ % 2, c = horiz ? 2 + Math.floor(Math.random() * (m.H - 4)) : 2 + Math.floor(Math.random() * (m.W - 4));
          for (let s = 0; s < (horiz ? m.W : m.H); s++) for (let o = -1; o <= 1; o++) tiles.push(horiz ? [s, c + o] : [c + o, s]);
          this.addTele(null, tiles, teleDelay(2.5, 13), dmg, '#c0e0ff', { pct: BAL.mechPct });
        }
        Q.prog = 'Survive the storm';
        if (S.timer <= 0) return this.endQuest(true);
        break;
      }
      case 'twins': { // both kings must fall within 12s of each other
        const types = ['twin_sun', 'twin_moon'], up = types.map(t => S.monsters.find(o => o.type === t));
        if (!up[0] && !up[1]) return this.endQuest(true);
        types.forEach((t, i) => {
          if (up[i]) { Q.fall[t] = 0; return; }
          if (!Q.fall[t]) { Q.fall[t] = S.time; this.fx({ k: 'say', mid: up[1 - i].id, s: 'Brother! Rise again!', c: '#ffd040' }); this.log(MONS[t].name + ' falls — kill the other within 12 seconds!', '#ffd040'); }
          else if (S.time - Q.fall[t] >= 12) {
            const o = up[1 - i]; if (this.spawn(t, o, false)) { const M = S.monsters[S.monsters.length - 1]; M.hp = Math.round(M.mhp / 2); this.log(MONS[t].name + ' rises again!', '#ff6060'); }
            Q.fall[t] = 0;
          }
        });
        Q.prog = types.map((t, i) => up[i] ? Math.round(100 * up[i].hp / up[i].mhp) + '%' : 'fallen (' + Math.max(0, Math.ceil(12 - (S.time - Q.fall[t]))) + 's)').join(' / ');
        break;
      }
      case 'sanctum': { // the floor sinks ring by ring; sunken floor burns
        trickle(['sanctum_shade'], 7, 10);
        Q.sinkT -= dt; Q.burnT -= dt;
        if (Q.sinkT <= 3 && !Q.warned && Q.sink < 5) { Q.warned = true; const m = this.map(), tiles = []; for (let y = 1; y < m.H - 1; y++) for (let x = 1; x < m.W - 1; x++) if (this.ringOf(x, y) === Q.sink) tiles.push([x, y]); this.addTele(null, tiles, 3, [0, 0], '#40c0a0'); }
        if (Q.sinkT <= 0 && Q.sink < 5) { Q.sink++; Q.sinkT = 20; Q.warned = false; this.log('The floor sinks into the abyss!', '#40c0a0'); this.markMeta(); }
        if (Q.burnT <= 0) { Q.burnT = 1; for (const P of this.alivePlayers()) if (this.sunk(P.x, P.y)) this.hurtPlayer(P, Math.round(P.st.maxHp * 0.12), false, null, true); }
        const L = S.monsters.find(o => o.type === 'sanctum_lord');
        if (!L) return this.endQuest(true);
        Q.prog = 'Lord ' + Math.round(100 * L.hp / L.mhp) + '% · floor ring ' + Q.sink + '/5';
        break;
      }
      case 'gauntlet': { // boss rush with a short breather between echoes
        const cur = S.monsters.find(o => GAUNTLET.includes(o.type));
        if (!cur) {
          if (Q.gi >= GAUNTLET.length) return this.endQuest(true);
          Q.gT -= dt;
          if (Q.gT <= 0) { this.spawn(GAUNTLET[Q.gi], { x: 12, y: 4 }, false); Q.gi++; Q.gT = 6; this.fx({ k: 'ban', s: MONS[GAUNTLET[Q.gi - 1]].name, sub: 'Echo ' + Q.gi + ' of ' + GAUNTLET.length }); }
        }
        Q.prog = 'Echo ' + Q.gi + '/' + GAUNTLET.length + (cur ? ' · ' + Math.round(100 * cur.hp / cur.mhp) + '%' : ' · next in ' + Math.ceil(Math.max(0, Q.gT)) + 's');
        break;
      }
      case 'ritual': { // totems shield and heal the priest; broken totems rise again after 30s
        const m = this.map(), pr = S.monsters.find(o => o.type === 'blood_priest');
        if (!pr) return this.endQuest(true);
        m.mspots.forEach(([x, y], i) => {
          const alive = Q.totId[i] != null && S.monsters.some(o => o.id === Q.totId[i]);
          if (alive) return;
          if (Q.totId[i] != null) { Q.totId[i] = null; Q.tot[i] = S.time + 30; }
          if (Q.tot[i] <= S.time && this.spawn('blood_totem', { x, y }, false)) { Q.totId[i] = S.monsters[S.monsters.length - 1].id; if (Q.tot[i]) this.log('A Blood Totem rises again!', '#ff4040'); }
        });
        const up = Q.totId.filter(i => i != null).length, was = pr.qinv; pr.qinv = up > 0;
        if (was && !pr.qinv) { this.fx({ k: 'say', mid: pr.id, s: 'No! My totems!', c: '#ff4040' }); this.log('All totems are down — the Blood Priest is vulnerable!', '#ffb040'); }
        Q.prog = 'Totems ' + up + '/4 · Priest ' + Math.round(100 * pr.hp / pr.mhp) + '%';
        break;
      }
      case 'ascension': {
        const A = S.monsters.find(o => o.type === 'ascended');
        if (!A) return this.endQuest(true);
        Q.prog = 'The Ascended One ' + Math.round(100 * A.hp / A.mhp) + '%';
        break;
      }
    }
    if (S.timer <= 0) { this.log("Time's up — the quest failed.", '#ff9060'); return this.endQuest(false); }
    if (S.players.size && !this.alivePlayers().length) this.endQuest(false);
  },
  endQuest(win) {
    const S = this.S, sv = this.save, q = QUESTS[S.quest], st = sv.quests[S.quest], rs = S.runStats;
    if (S.phase !== 'hunt') return;
    if (win) {
      st.done++;
      // st.got: rewards already given. Older saves predate it: they got the quest's old reward list (OLD_REWARD) or all of it.
      const got = st.got || (st.done > 1 ? OLD_REWARD[S.quest] || q.reward : []), fresh = q.reward.filter(id => !got.includes(id));
      st.got = q.reward.slice();
      if (fresh.length) {
        for (const id of fresh) { this.bagAdd(id); rs.items++; }
        const names = fresh.map(id => ITEMS[id].name).join(', ');
        this.fx({ k: 'ban', s: 'QUEST COMPLETE!', sub: 'Reward: ' + names });
        this.log(q.name + ' complete! The reward is in the party bag: ' + names + '.', '#ffb040');
      } else {
        const g = Math.round(zoneBase(q.z).gold * 150); sv.gold += g; rs.gold += g;
        this.fx({ k: 'ban', s: 'QUEST COMPLETE!', sub: '+' + g + ' gold (the reward was claimed before)' });
      }
    } else this.fx({ k: 'ban', s: 'QUEST FAILED', sub: 'Train up and try again. You keep the exp.' });
    this.report('Quest total', 'rs');
    this.log('Quest summary: +' + rs.exp + ' exp each, +' + rs.gold + ' gold.', '#ffe080');
    S.phase = 'summary'; S.timer = SUMMARY_T;
    this.hook('quest', S.quest, win, S.time - rs.t0);
    this.markMeta(); this.doSave();
  },
  // ---------------------------------------------------------- rune fields & magic walls
  updateFields() {
    const S = this.S; if (!S.fields.length) return;
    const n0 = S.fields.length;
    S.fields = S.fields.filter(f => f.until > S.time);
    if (S.fields.length !== n0) this.rebuildOcc();
    for (const f of S.fields) {
      if (f.k !== 'f') continue;
      const M = S.monsters.find(m => m.hp > 0 && m.x === f.x && m.y === f.y);
      if (!M || M.burnT > S.time) continue;
      M.burnT = S.time + 1;
      const P = S.players.get(f.owner) || this.alivePlayers()[0];
      if (P) this.hitMon(M, ri(f.dmg[0], f.dmg[1]), P, { phys: false, c: '#ff8020', rune: true });
    }
  },
  toLobby() {
    const S = this.S;
    S.phase = 'lobby'; S.map = 'temple'; S.monsters = []; S.queue = []; S.counting = false; S.fields = []; S.tele = []; S.pmarks = []; S.quest = null; S.q = null;
    S.occ.clear();
    for (const P of S.players.values()) {
      P.dead = false; P.target = null; P.ready = false; P.poison = null; P.hp = P.st.maxHp; P.mp = P.st.maxMp; P.buffs = {}; P.inDir = [0, 0];
      P.shield = null; P.hot = null; P.reviveAt = 0; this.place(P);
    }
    this.markMeta();
  },

  // ---------------------------------------------------------- combat report
  stat(P, k, v) { if (P && P.ws) { P.ws[k] += v; P.rs[k] += v; } },
  resetStats(all) { for (const P of this.S.players.values()) { P.ws = newStats(); if (all) P.rs = newStats(); } },
  report(title, key) {
    const rows = [...this.S.players.values()].filter(p => p.char.voc && p[key]).map(p => [p.name, Math.round(p[key].d), Math.round(p[key].t), Math.round(p[key].hs), Math.round(p[key].ho)]);
    if (rows.length) this.fx({ k: 'rep', s: title, r: rows });
  },

  // ---------------------------------------------------------- telegraphed attacks
  // A warning appears on the floor; `delay` seconds later every player still standing on it is hit.
  // Clients get the tiles once (fx 'tele') and animate the countdown themselves, so this costs no per-tick bandwidth.
  shape(k, cx, cy, a = {}) {
    const out = [], [dx, dy] = a.dir || [0, 1];
    const disc = (r, r0) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) { const q = x * x + y * y; if (q <= (r + 0.5) ** 2 && (r0 == null || q > (r0 + 0.5) ** 2)) out.push([cx + x, cy + y]); } };
    if (k === 'nova' || k === 'circle') disc(a.r);
    else if (k === 'ring') disc(a.r2, a.r1);
    else if (k === 'cross' || k === 'xcross') {
      out.push([cx, cy]);
      const ds = k === 'cross' ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : [[1, 1], [1, -1], [-1, 1], [-1, -1]];
      for (const [ex, ey] of ds) for (let s = 1; s <= a.len; s++) out.push([cx + ex * s, cy + ey * s]);
    } else if (k === 'line') {
      const w = a.w || 0;
      for (let s = 1; s <= a.len; s++) for (let o = -w; o <= w; o++) out.push(dx && dy ? [cx + dx * s + (o > 0 ? o : 0), cy + dy * s + (o < 0 ? -o : 0)] : [cx + dx * s + (dx ? 0 : o), cy + dy * s + (dy ? 0 : o)]);
    } else if (k === 'cone') { // frontal wave: 1, 3, 3, 5, 5... tiles wide
      for (let s = 1; s <= a.len; s++) {
        const sp = Math.floor(s / 2);
        if (dx && dy) { for (let i = 0; i <= s; i++) for (let j = 0; j <= s; j++) if (Math.max(i, j) === s && Math.abs(i - j) <= sp * 2) out.push([cx + dx * i, cy + dy * j]); }
        else for (let o = -sp; o <= sp; o++) out.push([cx + dx * s + (dx ? 0 : o), cy + dy * s + (dy ? 0 : o)]);
      }
    }
    return out;
  },
  addTele(M, tiles, delay, dmg, color, extra) {
    const S = this.S, m = this.map(), set = new Set(), t = [];
    for (const [x, y] of tiles) {
      if (x < 1 || y < 1 || x >= m.W - 1 || y >= m.H - 1) continue;
      const i = y * m.W + x; if (set.has(i) || !m.walk[i]) continue;
      set.add(i); t.push(x, y);
    }
    if (!t.length) return null;
    // boss and quest mechanics also take a share of the victim's max HP (BAL.mechPct), so dodging matters at every level
    const T = Object.assign({ t, set, at: S.time + delay, born: S.time, dmg, mid: M ? M.id : null, c: color, pct: M && MONS[M.type].mech ? BAL.mechPct : 0 }, extra || {});
    S.tele.push(T);
    this.fx({ k: 'tele', tl: t, d: Math.round(delay * 100) / 100, c: color });
    return T;
  },
  updateTele() {
    const S = this.S; if (!S.tele.length) return;
    const W = this.map().W, due = S.tele.filter(T => T.at <= S.time);
    if (!due.length) return;
    S.tele = S.tele.filter(T => T.at > S.time);
    for (const T of due) {
      const M = T.mid != null ? this.mon(T.mid) : null;
      this.fx({ k: 'boom', tl: T.t, c: T.c });
      if (T.dmg[1] > 0) for (const P of this.alivePlayers()) if (T.set.has(P.y * W + P.x)) this.hurtPlayer(P, ri(T.dmg[0], T.dmg[1]) + Math.round(P.st.maxHp * T.pct), false, M, true);
      if (T.leap && M) { // the boss lands where the warning was, then hunts the player it leapt at
        const ox = M.x, oy = M.y; this.rebuildOcc(); S.occ.delete(oy * W + ox);
        if (!this.place(M, T.leap[0], T.leap[1])) { M.x = ox; M.y = oy; S.occ.set(oy * W + ox, M); }
        else {
          M.threat = {}; const F = S.players.get(T.victim);
          if (F && !F.dead) { M.target = F.id; M.threat[F.id] = 1; M.fixUntil = S.time + 4; }
        }
      }
    }
  },
  // Boss script (MONS[type].mech): shield phases at HP thresholds, then the attack sequence in a fixed order.
  bossMech(M, d, dt) {
    const S = this.S, mc = d.mech, z = d.z, dmg = [Math.round(d.mdmg[0] * M.dm), Math.round(d.mdmg[1] * M.dm)];
    const alive = this.alivePlayers(); if (!alive.length) return;
    this.updateSweep(M);
    // repeating marks under every player
    if (M.marks && S.time >= M.marks.next) {
      for (const P of alive) this.addTele(M, this.shape('circle', P.x, P.y, { r: M.marks.r }), teleDelay(M.marks.r + 1, z), dmg, '#ff40a0');
      if (--M.marks.left > 0) M.marks.next = S.time + M.marks.gap; else M.marks = null;
    }
    if (M.inv) { // shield phase: ends when the adds are dead (or after 20s)
      const adds = S.monsters.filter(o => M.adds.includes(o.id));
      if (!adds.length || S.time >= M.invUntil) {
        M.inv = false; M.threat = {}; M.mT = mc.gap;
        let best = null, bd = 1e9; for (const P of alive) { const q = Math.hypot(P.x - M.x, P.y - M.y); if (q < bd) { bd = q; best = P; } }
        if (best) { M.target = best.id; M.threat[best.id] = 1; M.fixUntil = S.time + 2; }
        this.fx({ k: 'say', mid: M.id, s: 'My shield breaks... you, come here!', c: '#ffb040' });
        this.log(d.name + "'s shield is down — it turns on the closest player!", '#ffb040');
        return;
      }
      M.mT -= dt;
      if (M.mT <= 0 && !M.marks) { M.mT = 3; M.marks = { r: 1, left: 1, gap: 1, next: S.time }; }
      return;
    }
    if (mc.phases && M.ph < mc.phases.length && M.hp <= M.mhp * mc.phases[M.ph]) {
      M.ph++; M.inv = true; M.invUntil = S.time + 20; M.mT = 1.5; M.adds = [];
      const n = Math.max(1, Math.round(mc.addN * BAL.partyCount(this.scaleN())));
      for (let i = 0; i < n && S.monsters.length < MON_CAP; i++) if (this.spawn(mc.adds, M)) M.adds.push(S.monsters[S.monsters.length - 1].id);
      this.fx({ k: 'say', mid: M.id, s: 'You cannot touch me!', c: '#ffe080' });
      this.log(d.name + ' is shielded! Kill its servants to break the shield.', '#ffe080');
      return;
    }
    M.mT -= dt;
    if (M.mT > 0 || M.castUntil > S.time) return;
    M.mT = mc.gap;
    this.mechStep(M, d, mc.seq[M.mi++ % mc.seq.length], dmg);
  },
  mechStep(M, d, st, dmg) {
    const S = this.S, z = d.z, tgt = S.players.get(M.target), alive = this.alivePlayers();
    const aim = tgt && !tgt.dead ? tgt : alive[0]; if (!aim) return;
    const dir = DIR8(aim.x - M.x, aim.y - M.y); if (!dir[0] && !dir[1]) dir[1] = 1;
    const col = { nova: '#ff5020', ring: '#ffa020', cone: '#ff3010', line: '#ff3060', cross: '#ffd020', xcross: '#ffd020', leap: '#c040ff' }[st.k] || '#ff4040';
    const tele = (k, a, tiles) => this.addTele(M, this.shape(k, M.x, M.y, Object.assign({ dir }, a)), teleDelay(tiles, z), dmg, col);
    switch (st.k) {
      case 'nova': tele('nova', st, st.r + 0.5); break;
      case 'ring': tele('ring', st, st.r2 - st.r1); break;
      case 'cone': case 'line': M.castUntil = S.time + teleDelay(2, z); M.dir = DIRN(dir[0], dir[1]); tele(st.k, st, 2); break;
      case 'cross': case 'xcross': tele(st.k, st, 1.5); break;
      case 'mark': M.marks = { r: st.r, left: st.n || 1, gap: st.gap || 1.2, next: S.time }; this.fx({ k: 'say', mid: M.id, s: 'Run!', c: '#ff40a0' }); return;
      case 'leap': {
        let far = null, fd = -1; for (const P of alive) { const q = Math.hypot(P.x - M.x, P.y - M.y); if (q > fd) { fd = q; far = P; } }
        this.addTele(M, this.shape('circle', far.x, far.y, { r: st.r }), teleDelay(st.r + 1, z), dmg, '#c040ff', { leap: [far.x, far.y], victim: far.id });
        this.fx({ k: 'say', mid: M.id, s: 'Leap!', c: '#c040ff' }); return;
      }
      case 'combo': for (const s of st.s) this.mechStep(M, d, s, dmg); return;
      case 'blind': // every player's screen goes dark for a few seconds; the next attack waits until they can see again
        this.fx({ k: 'blind', d: st.dur }); this.fx({ k: 'say', mid: M.id, s: 'Darkness!', c: '#a080ff' });
        M.mT = Math.max(M.mT, st.dur + 0.8); return;
      case 'sweep': {
        const n = st.n || 24, step = st.step || 0.3;
        M.sweep = { a: Math.random() * 2 * Math.PI, i: 0, n, step, r: st.r, arms: st.arms || 1, dir: Math.random() < 0.5 ? 1 : -1, next: S.time + 0.4, dmg };
        M.castUntil = S.time + 0.4 + n * step + BAL.sweepLead; M.mT = Math.max(M.mT, n * step + 1.5);
        this.fx({ k: 'say', mid: M.id, s: 'The tide turns!', c: '#40e0ff' }); this.log('A wave circles ' + d.name + ' — step in behind it!', '#40e0ff'); return;
      }
      case 'totem': {
        const m = this.map(), hp = Math.max(1, Math.round(M.mhp * BAL.totemHp));
        let made = 0;
        for (let tries = 0; tries < 80 && made < st.n; tries++) {
          const x = 2 + Math.floor(Math.random() * (m.W - 4)), y = 2 + Math.floor(Math.random() * (m.H - 4));
          if (!this.free(x, y) || cheb({ x, y }, M) < 3) continue;
          this.addObject('doom_totem', x, y, hp, { owner: M.id, boomAt: S.time + st.t, dmg }); made++;
        }
        if (made) { this.fx({ k: 'say', mid: M.id, s: 'Doom approaches!', c: '#ff5030' }); this.log('Doom Totems rise! Destroy them within ' + st.t + 's or they explode over the whole arena.', '#ff5030'); }
        return;
      }
      case 'cage': { // never the player the boss is fighting; needs someone left to break it
        const pool = alive.filter(P => P.id !== M.target && !P.caged);
        if (alive.length < 2 || !pool.length) return;
        const P = pool[Math.floor(Math.random() * pool.length)], doom = st.doom && S.players.size >= 3;
        const C = this.addObject('boss_cage', P.x, P.y, Math.max(1, Math.round(M.mhp * BAL.cageHp)), { owner: M.id, pid: P.id, noOcc: true, doomAt: doom ? S.time + st.doom : 0, freeAt: doom ? 0 : S.time + BAL.cageMax });
        P.caged = C.id; P.inDir = [0, 0];
        this.fx({ k: 'say', mid: M.id, s: doom ? 'Your end is sealed!' : 'Stay put!', c: '#c0c0ff' });
        this.log(P.name + ' is caged! Hit the cage to free them' + (doom ? ' — within ' + st.doom + 's or they die!' : '.'), '#c0c0ff');
        this.tell(P, 'You are caged! Your friends must break the cage.', '#ff9090'); return;
      }
      case 'stack': { // one marked player; everyone standing with them shares the blow
        if (alive.length < 2) return; // nothing to share alone
        const O = alive[Math.floor(Math.random() * alive.length)], dur = st.dur || 6;
        S.pmarks.push({ pid: O.id, kind: 'stack', r: 2, at: S.time + dur, dmg, mid: M.id });
        this.fx({ k: 'pmark', id: O.id, r: 2, d: dur, c: '#40c0ff' });
        if (alive.length > 1) this.log('Stand with ' + O.name + ' to share the blow!', '#40c0ff'); return;
      }
      case 'spread': { // a circle on everyone; overlapping circles hit twice
        const dur = st.dur || 4;
        for (const P of alive) { S.pmarks.push({ pid: P.id, kind: 'spread', r: st.r || 1, at: S.time + dur, dmg, mid: M.id }); this.fx({ k: 'pmark', id: P.id, r: st.r || 1, d: dur, c: '#ff9020' }); }
        if (alive.length > 1) this.log('Spread out! Each circle hits everyone inside it.', '#ff9020'); return;
      }
    }
    if (d.boss) this.fx({ k: 'say', mid: M.id, s: { nova: 'Feel my wrath!', ring: 'Come closer...', cone: 'Burn!', line: 'Strike!', cross: 'Nowhere to hide!', xcross: 'Nowhere to hide!' }[st.k] || '!', c: '#ff6060' });
  },

  // ---------------------------------------------------------- extra boss mechanics
  // Objects (totems, cages) are monsters with MONS[type].object: no AI, no rewards, removed when their boss dies.
  addObject(type, x, y, hp, extra) {
    const S = this.S, M = Object.assign({ id: S.nextMid++, type, x, y, hp, mhp: hp, dir: 's', stepT: 9, atkCd: 9, spCd: 9, sumCd: 9, healCd: 9, rCd: 9,
      threat: {}, target: null, slowUntil: 0, paraUntil: 0, burnT: 0, dm: 1, summoned: true, mT: 0, mi: 0, ph: 0, inv: false, castUntil: 0, fixUntil: 0, marks: null, tick: 0 }, extra || {});
    S.monsters.push(M); if (!M.noOcc) S.occ.set(y * this.map().W + x, M);
    return M;
  },
  // per-tick upkeep of objects and player-following markers (stack / spread)
  updateObjects() {
    const S = this.S;
    for (const M of S.monsters.slice()) {
      const d = MONS[M.type]; if (!d.object) continue;
      const left = Math.ceil((M.boomAt || M.doomAt || 0) - S.time);
      if ((M.boomAt || M.doomAt) && left !== M.tick && left > 0) { M.tick = left; this.fx({ k: 'num', x: M.x, y: M.y, v: left + 's', c: '#ff5040', up: 1 }); }
      if (d.cage) {
        const P = S.players.get(M.pid);
        if (!P || P.dead || P.caged !== M.id) { this.removeObject(M); continue; }
        M.x = P.x; M.y = P.y;
        // nobody left who can break it (everyone else dead or caged), or a plain cage held too long: it crumbles, so a fight can't stall forever
        const helpers = this.alivePlayers().filter(o => o !== P && !o.caged);
        if (!helpers.length || (M.freeAt && S.time >= M.freeAt)) {
          this.log('The cage around ' + P.name + ' crumbles!', '#c0c0ff'); this.fx({ k: 'area', x: P.x, y: P.y, r: 0, c: '#c0c0ff' });
          this.removeObject(M); continue;
        }
        if (M.doomAt && S.time >= M.doomAt) {
          this.log(P.name + ' was not freed in time and is crushed by the cage!', '#ff4040');
          this.fx({ k: 'area', x: P.x, y: P.y, r: 1, c: '#ff2020' }); this.removeObject(M); this.killPlayer(P);
        }
      } else if (M.boomAt && S.time >= M.boomAt) { // doom totem: explodes over the whole arena
        const m = this.map(); this.removeObject(M);
        this.fx({ k: 'area', x: (m.W / 2) | 0, y: (m.H / 2) | 0, r: 12, c: '#ff3010' });
        this.log('A Doom Totem explodes!', '#ff4040');
        for (const P of this.alivePlayers()) this.hurtPlayer(P, Math.round(P.st.maxHp * BAL.totemPct), false, null, true); // one blast hurts, two kill
      }
    }
    if (!S.pmarks || !S.pmarks.length) return;
    const due = S.pmarks.filter(k => k.at <= S.time); if (!due.length) return;
    S.pmarks = S.pmarks.filter(k => k.at > S.time);
    const alive = this.alivePlayers(), box = (x, y, r) => { const t = []; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) t.push(x + dx, y + dy); return t; };
    for (const k of due) {
      const O = S.players.get(k.pid); if (!O || O.dead) continue;
      const src = this.mon(k.mid), group = alive.filter(P => cheb(P, O) <= k.r);
      this.fx({ k: 'boom', tl: box(O.x, O.y, k.r), c: k.kind === 'stack' ? '#40c0ff' : '#ff9020' });
      if (k.kind === 'stack') { // shared blow: the more players under it, the less each takes; alone in a full party is deadly
        for (const P of group) this.hurtPlayer(P, Math.round(P.st.maxHp * BAL.stackPct / Math.max(1, group.length)), false, src, true); // alone 140% of max HP, two 70%, four 35%
        if (group.length < alive.length) this.log('Not everyone shared the blow on ' + O.name + '!', '#ff9060');
      } else for (const P of group) this.hurtPlayer(P, ri(k.dmg[0], k.dmg[1]) + Math.round(P.st.maxHp * BAL.spreadPct), false, src, true); // spread: overlapping circles stack up
    }
  },
  removeObject(M) {
    const S = this.S, i = S.monsters.indexOf(M); if (i < 0) return;
    S.monsters.splice(i, 1); const W = this.map().W; if (S.occ.get(M.y * W + M.x) === M) S.occ.delete(M.y * W + M.x);
    for (const P of S.players.values()) { if (P.target === M.id) P.target = null; if (P.caged === M.id) P.caged = null; }
  },
  // rotating wave: a spoke sweeps around the boss; each tile is warned BLINK seconds ahead and hit once, so step in behind it
  updateSweep(M) {
    const S = this.S, w = M.sweep; if (!w || S.time < w.next) return;
    const tiles = [];
    w.used = w.used || [];
    for (let k = 0; k < w.arms; k++) { // each arm hits a tile once per sweep, so standing in its wake is safe even next to the boss
      const a = w.a + w.dir * w.i * (2 * Math.PI / w.n) + k * (2 * Math.PI / w.arms), used = w.used[k] = w.used[k] || new Set();
      for (let s = 1; s <= w.r; s += 0.5) {
        const x = Math.round(M.x + Math.cos(a) * s), y = Math.round(M.y + Math.sin(a) * s), key = x + y * 1000;
        if (!used.has(key)) { used.add(key); tiles.push([x, y]); }
      }
    }
    if (!tiles.length) { w.i++; w.next += w.step; if (w.i >= w.n) M.sweep = null; return; }
    this.addTele(M, tiles, BAL.sweepLead, w.dmg, '#40e0ff');
    w.i++; w.next += w.step; if (w.i >= w.n) M.sweep = null;
  },
  updateMonster(M, dt) {
    const S = this.S, d = MONS[M.type];
    M.atkCd -= dt; M.stepT -= dt; M.spCd -= dt; M.sumCd -= dt; M.healCd -= dt; M.rCd -= dt;
    if (d.object) return; // totems and cages just stand there (see updateObjects)
    if (d.mech) this.bossMech(M, d, dt);
    const casting = M.castUntil > S.time;
    // --- support: shamans & witches heal the most wounded ally in range
    if (d.heal && M.healCd <= 0) {
      const hurt = S.monsters.filter(o => o.hp > 0 && o.hp < o.mhp * 0.8 && !MONS[o.type].object && cheb(o, M) <= d.heal.r).sort((a, b) => a.hp / a.mhp - b.hp / b.mhp)[0];
      if (hurt) {
        M.healCd = d.heal.cd; const a = Math.min(hurt.mhp - hurt.hp, Math.round(d.heal.amt * tierMul(S.tier).hp));
        hurt.hp += a; this.fx({ k: 'area', x: hurt.x, y: hurt.y, r: 0, c: '#60ff60' }); this.fx({ k: 'num', x: hurt.x, y: hurt.y, v: '+' + a, c: '#60ff60' });
      }
    }
    // --- summoners
    if (d.summon && M.sumCd <= 0 && S.monsters.length < MON_CAP - d.summon.n && !(d.summon.max && S.monsters.filter(o => o.type === d.summon.type).length >= d.summon.max) &&
      !(d.summon.split && (M.summoned || (M.splits || 0) >= 3))) { // slimes: only originals split, 3 times at most
      M.sumCd = d.summon.cd; M.splits = (M.splits || 0) + 1;
      this.fx({ k: 'say', mid: M.id, s: d.summon.split ? 'The slime splits!' : d.boss ? 'Rise, my servants!' : '...', c: d.summon.split ? '#80e060' : '#ff60ff' });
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
    const fixed = tgt && M.fixUntil > S.time; // after a shield phase or a leap the boss sticks to its pick for a moment
    if (!fixed && best && best !== tgt && (!tgt || bt > (M.threat[tgt.id] || 0) * 1.15)) tgt = best;
    if (!tgt) {
      let bd = 1e9;
      for (const p of this.alivePlayers()) { const dd = Math.hypot(p.x - M.x, p.y - M.y); if (dd < bd) { bd = dd; tgt = p; } }
    }
    M.target = tgt ? tgt.id : null;
    if (!tgt) return;
    const dist = cheb(M, tgt);

    // --- telegraphed skills (breath cones, beams, stomps): a floor warning first, the monster stands still while it winds up
    if (d.aoe && M.spCd <= 0 && !casting) {
      const a = d.aoe, sh = a.shape || 'circle', reach = sh === 'circle' ? (a.at === 'self' ? a.r : 4) : a.len;
      if (dist <= reach) {
        M.spCd = a.cd;
        const dir = DIR8(tgt.x - M.x, tgt.y - M.y), dmg = [Math.round(a.dmg[0] * M.dm), Math.round(a.dmg[1] * M.dm)];
        const c = a.at === 'self' || sh !== 'circle' ? M : tgt, esc = sh === 'circle' ? a.r + (c === M ? 0.5 : 1) : 1.5, delay = teleDelay(esc, d.z);
        this.addTele(M, this.shape(sh, c.x, c.y, { r: a.r, len: a.len, dir }), delay, dmg, a.color);
        M.castUntil = S.time + Math.min(delay, 0.9); M.dir = DIRN(dir[0], dir[1]);
      }
    }    // --- attacks: melee when adjacent, ranged attackers shoot on their own clock
    if (casting) return;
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
    if (M.stepT <= 0 && !d.still) {
      const range = d.ranged ? Math.min(3, d.ranged.r) : 1;
      if (dist > range) {
        const spd = this.monSpeed(M), m = this.map();
        const blocked = new Set(S.occ.keys());
        const goal = p => (x, y) => Math.max(Math.abs(x - p.x), Math.abs(y - p.y)) <= range;
        let step = bfsStep(m, blocked, M.x, M.y, goal(tgt));
        if (!step && !(d.ranged && dist <= d.ranged.r)) { // no way through to this target (and it can't shoot it): go for the nearest player it CAN reach
          const others = this.alivePlayers().filter(p => p !== tgt).sort((a, b) => cheb(a, M) - cheb(b, M));
          for (const p of others) {
            const st = bfsStep(m, blocked, M.x, M.y, goal(p));
            if (st) { step = st; M.target = p.id; M.fixUntil = S.time + 3; break; }
          }
        }
        if (!step) { // everyone is walled off by creatures: greedy fallback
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
  monSpeed(M) { const S = this.S; return MONS[M.type].spd * (M.paraUntil > S.time ? 0.3 : M.slowUntil > S.time ? 0.55 : 1); },
  hitMon(M, raw, P, o = {}) {
    const d = MONS[M.type];
    if (M.hp <= 0) return;
    if (M.inv || M.qinv) { this.fx({ k: 'num', x: M.x, y: M.y, v: 'shielded', c: '#ffe080', up: 1 }); return; }
    if (P.buffs.power > this.S.time) raw *= 1.25;
    let dmg = Math.round(raw - (o.phys ? ri(0, d.arm) : ri(0, d.arm) * 0.3));
    const tm = (VOCS[P.char.voc] && VOCS[P.char.voc].threat) || 1; // knights generate 3x threat
    if (dmg <= 0) { this.fx({ k: 'puff', x: M.x, y: M.y }); M.threat[P.id] = (M.threat[P.id] || 0) + tm; return; }
    dmg = Math.min(dmg, M.hp);
    M.hp -= dmg; this.stat(P, 'd', dmg);
    M.threat[P.id] = (M.threat[P.id] || 0) + (dmg + 1) * tm;
    const rs = this.S.runStats;
    if (rs) { rs.dmg = (rs.dmg || 0) + dmg; if (o.rune) rs.runeDmg = (rs.runeDmg || 0) + dmg; }
    this.fx({ k: 'num', x: M.x, y: M.y, v: dmg, c: o.c || '#ff3030' }); // red numbers also draw blood on the client
    if (M.hp > 0) return;
    if (d.immuneAuto && this.S.quest === 'sentinels') { // broken, not dead: see updateQuest
      M.dormant = this.S.time + 10; M.target = null;
      for (const q of this.S.players.values()) if (q.target === M.id) q.target = null;
      this.fx({ k: 'say', mid: M.id, s: '*crack*', c: '#a0c8ff' });
      return;
    }
    this.killMon(M, P);
  },
  killMon(M, killer) {
    const S = this.S, sv = this.save, d = MONS[M.type], tm = tierMul(S.tier);
    S.monsters.splice(S.monsters.indexOf(M), 1);
    const W = this.map().W; if (S.occ.get(M.y * W + M.x) === M) S.occ.delete(M.y * W + M.x);
    for (const P of S.players.values()) if (P.target === M.id) P.target = null;
    if (d.object) { // totems and cages: no corpse, no rewards; a broken cage frees its prisoner
      for (const P of S.players.values()) if (P.caged === M.id) { P.caged = null; this.log(P.name + ' is free!', '#80ff90'); }
      this.fx({ k: 'area', x: M.x, y: M.y, r: 0, c: '#ffffff' }); return;
    }
    if (d.boss) for (const o of S.monsters.slice()) if (o.owner === M.id && MONS[o.type].object) this.removeObject(o);
    this.fx({ k: 'die', x: M.x, y: M.y, ty: M.type });
    const exp = Math.round(d.exp * tm.exp * (M.summoned ? 0.3 : 1) * BAL.partyExp(Math.max(1, S.players.size)));
    // catch-up: members who have earned less total exp than the party's top earner get up to 2x exp (BAL.catchUp).
    // Total exp, not level: exp spent on skills instead of levels must not keep someone "behind" forever.
    // Total exp grows about as level^3, so the cube root turns it back into a level-like ratio for the curve.
    let topX = 0; for (const P of S.players.values()) if (P.char.voc) topX = Math.max(topX, P.char.totalExp);
    for (const P of S.players.values()) { if (!P.char.voc) continue; const e = Math.round(exp * BAL.catchUp(topX > 0 ? Math.cbrt(P.char.totalExp / topX) : 1)); P.char.exp += e; P.char.totalExp += e; }
    if (killer) killer.char.kills++;
    this.fx({ k: 'num', x: M.x, y: M.y, v: '+' + exp + ' exp', c: '#ffffff', up: 1 });
    if (S.runStats) { S.runStats.exp += exp; S.runStats.kills++; }
    if (M.summoned || S.quest) { // quests pay exp and gold only; their reward is the quest item
      if (S.quest && !M.summoned) { const g = Math.round(ri(d.gold[0], d.gold[1]) * tm.gold); sv.gold += g; if (S.runStats) S.runStats.gold += g; }
      return this.markMeta();
    }
    // loot (auto-collected into the shared bag)
    const parts = [], add = (id, n = 1) => { this.bagAdd(id, n); parts.push((n > 1 ? n + ' ' : '') + ITEMS[id].name); if (S.runStats) S.runStats.items += n; };
    const gold = Math.round(ri(d.gold[0], d.gold[1]) * tm.gold);
    if (gold > 0) { sv.gold += gold; parts.push(gold + ' gold'); if (S.runStats) S.runStats.gold += gold; }
    let gotRare = false;
    if (d.junkId && Math.random() < 0.45) add(d.junkId);
    if (Math.random() < 0.035) add(Math.random() < 0.5 ? 'health_potion' : 'mana_potion');
    // runes: 1.5% per kill (bosses 50%), 1-2 (bosses 2-4) of a rune your zone is ready for (BAL.runeDrop)
    if (Math.random() < (d.boss ? 0.5 : BAL.runeDrop)) { const pool = Object.keys(RUNES).filter(r => RUNES[r].lvl <= 8 + S.zone * 6); add(pool[Math.floor(Math.random() * pool.length)], ri(1, 2) * (d.boss ? 2 : 1)); }
    const gearRolls = d.boss ? 2 : (Math.random() < 0.022 * d.relHp * tm.loot ? 1 : 0);
    const fams = Object.keys(GEAR);
    for (let i = 0; i < gearRolls; i++) {
      const t = Math.min(GEAR_TIERS - 1, S.zone + (Math.random() < (d.boss ? 0.5 : 0.12) + 0.03 * S.tier ? 1 : 0));
      let id = fams[Math.floor(Math.random() * fams.length)] + t;
      // rarity roll: rarest first, bosses x3 (RARITY in data.js)
      for (const R of RARITY.slice().reverse()) if (Math.random() < R.ch * (d.boss ? 3 : 1)) { id += '_' + R.key; if (R.key !== 'u') gotRare = true; break; }
      add(id); if (t > S.zone) gotRare = true;
    }
    if (d.boss && d.unique && Math.random() < 0.35 + 0.1 * S.tier) { add(d.unique); gotRare = true; }
    if (d.boss) { add('health_potion', 3); add('mana_potion', 3); }
    this.log('Loot of ' + (d.boss ? d.name : 'a ' + d.name.toLowerCase()) + ': ' + (parts.length ? parts.join(', ') : 'nothing') + '.', gotRare ? '#ffb040' : '#9ad0ff');
    this.markMeta();
  },

  // ---------------------------------------------------------- damage & healing on players
  hurtPlayer(P, raw, melee, src, magic) {
    if (P.dead) return 0;
    if (P.caged && this.mon(P.caged)) return 0; // the cage shields its prisoner: they can't dodge, so nothing hurts them (only a doom cage's countdown kills)
    const C = P.char, st = P.st, pierce = src && MONS[src.type].pierce;
    let d = raw;
    if (melee && st.def) d -= ri(0, Math.floor(st.def * (C.skills.shield + 5) / 30));
    if (!pierce) d -= magic ? ri(0, Math.floor(st.arm / 2)) : ri(Math.floor(st.arm / 2), st.arm);
    if (P.buffs.guard > this.S.time) d *= 0.6;
    d *= (VOCS[C.voc] && VOCS[C.voc].dmgTaken) || 1; // knights shrug off 10% of every hit
    d = Math.round(d);
    if (src) { // monsters remember who they are fighting
      if (src.target == null) src.target = P.id;
    }
    if (d <= 0) { this.fx({ k: 'puff', x: P.x, y: P.y }); return 0; }
    this.stat(P, 't', d);
    if (P.shield) { // Holy Aegis absorbs first
      if (P.shield.until <= this.S.time) P.shield = null;
      else {
        const a = Math.min(P.shield.amt, d); P.shield.amt -= a; d -= a; if (P.shield.amt <= 0) P.shield = null;
        this.fx({ k: 'num', x: P.x, y: P.y, v: a, c: '#fff0a0' });
        if (d <= 0) return 0;
      }
    }
    if (P.buffs.ward > this.S.time && P.mp > 0) {
      const a = Math.min(Math.floor(P.mp), Math.round(d * BAL.wardShare)); P.mp -= a; d -= a; // the ward soaks only part of each hit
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
    P.shield = null; P.hot = null;
    if (S.quest === 'vault') { P.reviveAt = S.time + 15; this.log(P.name + ' has fallen! They return in 15 seconds.', '#ff6060'); }
    else if (S.quest) this.log(P.name + ' has fallen and is out of this quest.', '#ff6060');
    else this.log(P.name + ' has fallen! They return when the next wave starts.', '#ff6060');
  },
  healPlayer(P, amt, cure, by) {
    if (P.dead) return;
    const h = Math.min(Math.round(amt), Math.round(P.st.maxHp - P.hp));
    if (h > 0) { by = by || P; this.stat(by, by === P ? 'hs' : 'ho', h); }
    P.hp = Math.min(P.st.maxHp, P.hp + amt);
    if (cure) P.poison = null;
    this.fx({ k: 'num', x: P.x, y: P.y, v: '+' + Math.max(0, h), c: '#60ff60' });
  },

  // ---------------------------------------------------------- spells & potions
  cast(P, id) {
    const S = this.S, C = P.char, sp = SPELLS[id], lv = C.spells[id];
    if (!sp || !lv || P.dead || !C.voc) return;
    if (Array.isArray(C.bar) && !C.bar.includes(id)) return this.tell(P, sp.name + ' is not in your build. Add it in the Spells tab.', '#ff9090');
    const grp = 'g_' + spellGroup(id); // shared group cooldown (attack / heal / support)
    if (P.cds[id] > 0 || P.cds[grp] > 0) return;
    const cost = spellMana(id, P.st.maxMp, C);
    if (P.mp < cost) return this.tell(P, 'You do not have enough mana.', '#ff9090');
    const offensive = ['target', 'chain', 'aoeTarget', 'aoeSelf', 'taunt'].includes(sp.kind);
    if (offensive && S.phase !== 'hunt') return this.tell(P, 'Save it for the hunt!', '#c0c0c0');
    if (HEAL_KINDS.includes(sp.kind) && this.noHeal()) return this.tell(P, 'Healing is sealed in this trial!', '#ff9090');
    if (sp.buff === 'ward' && this.noHeal()) return this.tell(P, 'Mana Ward is sealed in this trial: it would turn mana into health.', '#ff9090');
    let M = null, A = null;
    if (['target', 'chain', 'aoeTarget'].includes(sp.kind)) {
      M = this.mon(P.target);
      if (!M) return this.tell(P, 'Select a target first (click a monster or press Space).', '#ff9090');
      if (cheb(P, M) > sp.range) return this.tell(P, 'Your target is too far away.', '#ff9090');
    }
    if (ALLY_KINDS.includes(sp.kind)) {
      // the ally picked with right-click; without one, the most wounded friend in range (empower/guardian: yourself if nobody is hurt)
      const a = this.allyOf(P);
      if (a && cheb(a, P) > sp.range) return this.tell(P, a.name + ' is too far away (range ' + sp.range + ').', '#ff9090');
      A = a || this.mostWounded(P, sp.range, sp.kind === 'allyBuff' && sp.buff === 'power');
    }
    P.mp -= cost; P.cds[id] = spellCd(id, lv); P.cds[grp] = SPELL_GROUP_CD[spellGroup(id)];
    const [lo, hi] = spellRange(id, C, lv) || [0, 0];
    const roll = () => ri(lo, hi);
    // healing your own character is weaker (BAL.healMul) than healing friends: druids out-tanked knights by self-healing
    const healRoll = Q => Math.round(roll() * (Q === P ? BAL.healMul : 1));
    this.fx({ k: 'say', id: P.id, s: sp.words, c: '#ffa040' });
    const cellsAround = (cx, cy, r) => S.monsters.filter(m => Math.max(Math.abs(m.x - cx), Math.abs(m.y - cy)) <= r);
    switch (sp.kind) {
      case 'heal': this.healPlayer(P, healRoll(P), true, P); this.fx({ k: 'area', x: P.x, y: P.y, r: 0, c: sp.color }); break;
      case 'healAlly': case 'allyBuff': case 'shieldAlly': case 'hotAlly': {
        if (sp.kind === 'healAlly') this.healPlayer(A, healRoll(A), id === 'soothe', P);
        else if (sp.kind === 'allyBuff') A.buffs[sp.buff] = S.time + sp.dur + (lv - 1) * (sp.durLv || 0);
        else if (sp.kind === 'shieldAlly') { A.shield = { amt: healRoll(A), until: S.time + 8 }; this.fx({ k: 'num', x: A.x, y: A.y, v: 'shield ' + A.shield.amt, c: sp.color, up: 1 }); }
        else A.hot = { per: Math.max(1, Math.round(healRoll(A) / 6)), until: S.time + 6.5, by: P.id };
        this.fx({ k: 'area', x: A.x, y: A.y, r: 0, c: sp.color });
        if (A !== P) this.fx({ k: 'proj', x1: P.x, y1: P.y, x2: A.x, y2: A.y, c: sp.color, s: 5 });
        break;
      }
      case 'massHeal':
        this.fx({ k: 'area', x: P.x, y: P.y, r: sp.r, c: sp.color });
        for (const q of this.alivePlayers()) if (cheb(q, P) <= sp.r) this.healPlayer(q, healRoll(q), sp.cure, P);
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
        this.fx({ k: 'area', x: P.x, y: P.y, r: tauntR(sp, lv), c: sp.color });
        // Battle Cry pulls only ranged monsters, the closest few (more with spell level)
        for (const m of cellsAround(P.x, P.y, tauntR(sp, lv)).filter(m => !sp.rangedOnly || MONS[m.type].ranged).sort((a, b) => cheb(a, P) - cheb(b, P)).slice(0, sp.max ? sp.max + (lv >= 5) + (lv >= 10) : 999)) {
          let top = 0; for (const k in m.threat) top = Math.max(top, m.threat[k]);
          m.threat[P.id] = top * 1.5 + 60 * lv; m.target = P.id;
          m.fixUntil = Math.max(m.fixUntil, S.time + BAL.tauntLock); // locked on the knight; a monster with no path to them still switches (updateMonster)
        }
        break;
      case 'buff':
        P.buffs[sp.buff] = S.time + sp.dur + (lv - 1) * (sp.durLv || 0);
        this.fx({ k: 'area', x: P.x, y: P.y, r: 0, c: sp.color });
        break;
    }
  },
  noHeal() { return this.S.phase === 'hunt' && this.S.quest === 'ronin'; },
  // Party size used to scale monster counts and boss HP. Quests are group trials: a solo player faces at least a duo's trial.
  scaleN() { const n = Math.max(1, this.S.players.size); return this.S.quest && this.S.phase === 'hunt' ? Math.max(2, n) : n; },
  allyOf(P) { const a = this.S.players.get(P.ally); return a && !a.dead && a.char.voc ? a : null; },
  mostWounded(P, range, selfOnly) {
    if (selfOnly) return P;
    let best = P, br = P.hp / P.st.maxHp;
    for (const q of this.alivePlayers()) { const r = q.hp / q.st.maxHp; if (cheb(q, P) <= range && r < br) { br = r; best = q; } }
    return best;
  },
  // x, y: the tile the player aimed at (optional). Fallbacks: the current target's tile, or the tile in front (walls).
  useRune(P, id, x, y) {
    const S = this.S, C = P.char, r = RUNES[id], m = this.map();
    if (!r || P.dead || !C.voc || P.runeCd > 0) return;
    if (S.phase !== 'hunt') return this.tell(P, 'Runes only work on a hunt.', '#c0c0c0');
    if (!runeAllowed(id, C.voc)) return this.tell(P, r.name + ' is for ' + r.vocs.map(v => VOCS[v].name).join('/') + 's only.', '#ff9090');
    if (effML(C) < r.ml || C.level < r.lvl) return this.tell(P, 'You need magic level ' + r.ml + (r.lvl > 1 ? ' and level ' + r.lvl : '') + ' to use ' + r.name + '.', '#ff9090');
    if (r.kind === 'heal' && this.noHeal()) return this.tell(P, 'Healing is sealed in this trial!', '#ff9090');
    if (!this.save.bag[id]) return this.tell(P, 'The party has no ' + r.name + 's left. Buy more in the shop.', '#ff9090');
    if (r.mana && P.mp < r.mana) return this.tell(P, 'You do not have enough mana.', '#ff9090');
    const aimed = Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < m.W && y < m.H && Math.max(Math.abs(x - P.x), Math.abs(y - P.y)) <= RUNE_RANGE;
    const tgt = this.mon(P.target), tgtOk = tgt && tgt.hp > 0 && cheb(tgt, P) <= RUNE_RANGE;
    let M = null, A = null, tx = 0, ty = 0;
    if (r.kind === 'heal') {
      A = this.allyOf(P) || P;
      if (cheb(A, P) > RUNE_RANGE) return this.tell(P, A.name + ' is too far away.', '#ff9090');
    } else if (r.kind === 'target' || r.kind === 'para') {
      M = (aimed && S.monsters.find(o => o.hp > 0 && o.x === x && o.y === y)) || (tgtOk ? tgt : null);
      if (!M) return this.tell(P, 'Aim the rune at a monster (or target one first).', '#ff9090');
    } else {
      if (aimed) { tx = x; ty = y; }
      else if (tgtOk) { tx = tgt.x; ty = tgt.y; }
      else if (r.kind === 'wall') { const d = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }[P.dir]; tx = P.x + d[0]; ty = P.y + d[1]; }
      else return this.tell(P, 'Aim the rune at a tile (or target a monster first).', '#ff9090');
      if (r.kind === 'wall') {
        const i = ty * m.W + tx;
        if (tx < 0 || ty < 0 || tx >= m.W || ty >= m.H || !m.walk[i] || S.occ.has(i) || m.gates.some(([gx, gy]) => gx === tx && gy === ty))
          return this.tell(P, 'There is not enough room for a wall there.', '#ff9090');
      }
    }
    this.bagTake(id); P.runeCd = RUNE_EXHAUST; if (r.mana) P.mp -= r.mana;
    const [lo, hi] = runeRange(id, C, unlockedZones(this.save) - 1) || [0, 0], roll = () => ri(lo, hi);
    switch (r.kind) {
      case 'heal':
        this.healPlayer(A, roll(), false, P); this.fx({ k: 'area', x: A.x, y: A.y, r: 0, c: r.color });
        if (A !== P) this.fx({ k: 'proj', x1: P.x, y1: P.y, x2: A.x, y2: A.y, c: r.color, s: 5 });
        break;
      case 'target':
        this.fx({ k: 'proj', x1: P.x, y1: P.y, x2: M.x, y2: M.y, c: r.color, s: 6 }); this.fx({ k: 'area', x: M.x, y: M.y, r: 0, c: r.color });
        this.hitMon(M, roll(), P, { phys: false, c: r.color, rune: true });
        break;
      case 'para': {
        M.paraUntil = S.time + (MONS[M.type].boss ? 2 : r.dur);
        this.fx({ k: 'proj', x1: P.x, y1: P.y, x2: M.x, y2: M.y, c: r.color, s: 6 }); this.fx({ k: 'area', x: M.x, y: M.y, r: 0, c: r.color });
        M.threat[P.id] = (M.threat[P.id] || 0) + 20;
        break;
      }
      case 'area':
        this.fx({ k: 'proj', x1: P.x, y1: P.y, x2: tx, y2: ty, c: r.color, s: 5 });
        this.fx({ k: 'area', x: tx, y: ty, r: r.r, c: r.color, cross: r.cross ? 1 : 0 });
        for (const o of S.monsters.slice()) {
          const dx = Math.abs(o.x - tx), dy = Math.abs(o.y - ty);
          if (Math.max(dx, dy) > r.r || (r.cross && dx && dy)) continue;
          if (r.slow) o.slowUntil = S.time + r.slow;
          this.hitMon(o, roll(), P, { phys: r.phys, c: r.phys ? '#ff3030' : r.color, rune: true });
        }
        break;
      case 'field':
        this.fx({ k: 'proj', x1: P.x, y1: P.y, x2: tx, y2: ty, c: r.color, s: 5 });
        for (let dy = -r.r; dy <= r.r; dy++) for (let dx = -r.r; dx <= r.r; dx++) {
          const fx = tx + dx, fy = ty + dy, i = fy * m.W + fx;
          if (fx < 0 || fy < 0 || fx >= m.W || fy >= m.H || !m.walk[i] || S.occ.get(i) === WALL_OCC) continue;
          S.fields = S.fields.filter(f => f.x !== fx || f.y !== fy);
          S.fields.push({ x: fx, y: fy, k: 'f', until: S.time + r.dur, dmg: [lo, hi], owner: P.id });
        }
        if (S.fields.length > 90) S.fields.splice(0, S.fields.length - 90);
        break;
      case 'wall':
        S.fields.push({ x: tx, y: ty, k: 'w', until: S.time + r.dur, owner: P.id });
        S.occ.set(ty * m.W + tx, WALL_OCC);
        this.fx({ k: 'area', x: tx, y: ty, r: 0, c: r.color });
        break;
    }
    this.markMeta();
  },
  potion(P, id) {
    const it = ITEMS[id];
    if (!it || !it.use || P.dead || P.potCd > 0 || !P.char.voc) return;
    if (it.use === 'hp' && this.noHeal()) return this.tell(P, 'Healing is sealed in this trial!', '#ff9090');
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
    if (P.caged && this.mon(P.caged) && ['dir', 'cast', 'rune', 'pot'].includes(m.t)) { if (m.t !== 'dir') this.tell(P, 'You are caged! Your friends must break the cage.', '#ff9090'); return; }
    switch (m.t) {
      case 'dir': if (Array.isArray(m.d)) P.inDir = [clamp(m.d[0] | 0, -1, 1), clamp(m.d[1] | 0, -1, 1)]; break;
      case 'target': P.target = this.mon(m.id) ? m.id : null; break;
      case 'cast': this.cast(P, m.s); break;
      case 'rune': this.useRune(P, m.r, m.x, m.y); break;
      case 'ally': { const a = S.players.get(m.id); P.ally = a && a !== P ? a.id : null; if (P.ally) this.tell(P, 'Ally: ' + a.name + '. Your support spells and healing runes always go to them.', '#80ff90'); else this.tell(P, 'Ally cleared: support spells go to the most wounded friend.', '#c0c0c0'); break; }
      case 'quest':
        if (pid === 'host' && lobby && QUESTS[m.q] && questOpen(sv, m.q)) { S.selQuest = S.selQuest === m.q ? null : m.q; this.markMeta(); }
        break;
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
        if (Array.isArray(C.bar) && C.bar.length < BAR_MAX) C.bar.push(m.s); // new spells join a chosen build while it has room
        this.hook('upgrade', P, 'learn', 1);
        this.log(P.name + ' learned ' + sp.name + '!', '#ffe080'); this.markMeta();
        break;
      }
      case 'bar': { // choose and order the spells in your build (any time, even mid-hunt)
        if (!Array.isArray(m.v)) return;
        const ids = [...new Set(m.v.filter(id => typeof id === 'string' && SPELLS[id] && C.spells[id]))].slice(0, BAR_MAX);
        C.bar = ids; this.markMeta(); break;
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
      case 'unequipFor': { // host only: take an item off any saved character (online or offline) into the shared bag
        if (pid !== 'host') return;
        const T = sv.chars[m.c]; if (!T || !T.equip || !T.equip[m.s]) return;
        const id = T.equip[m.s]; this.bagAdd(id); delete T.equip[m.s];
        const TP = [...S.players.values()].find(p => p.char === T); if (TP) this.refresh(TP);
        this.log(P.name + ' put ' + T.name + "'s " + ITEMS[id].name + ' in the shared bag.', '#ffe080'); this.markMeta();
        break;
      }
      case 'unequip': if (C.equip[m.s]) { this.bagAdd(C.equip[m.s]); delete C.equip[m.s]; this.refresh(P); this.markMeta(); } break;
      case 'buy': {
        const it = ITEMS[m.i]; const n = clamp(m.n | 0, 1, 100);
        if (!lobby || !it || !it.price || !shopList(sv).includes(m.i)) return;
        const price = itemPrice(m.i, sv);
        if (sv.gold < price * n) return this.tell(P, 'Not enough gold.', '#ff9090');
        sv.gold -= price * n; this.bagAdd(m.i, n); this.markMeta();
        break;
      }
      case 'sell': {
        const it = ITEMS[m.i]; if (!lobby || !it || !it.value) return;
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
          S.selQuest = null;
          S.selZone = clamp(m.z | 0, 0, unlockedZones(sv) - 1);
          S.selTier = clamp(m.v | 0, 0, sv.prog[ZONES[S.selZone].id].maxTier); this.markMeta();
        }
        break;
      case 'tier': if (pid === 'host' && lobby) { S.selTier = clamp(m.v | 0, 0, sv.prog[ZONES[S.selZone].id].maxTier); this.markMeta(); } break;
      case 'retreat': if (pid === 'host' && S.phase === 'hunt') { this.log('The host called a retreat.', '#ffb040'); S.quest ? this.endQuest(false) : this.endRun(false); } break;
      case 'abandon': if (pid === 'host' && lobby) { sv.run = null; this.markMeta(); } break;
    }
  },

  // ---------------------------------------------------------- network messages
  // Snapshots are deltas: only players/monsters whose row changed since the last send are included.
  // Data channels are reliable & ordered, so deltas can't get lost. A full keyframe goes out on map change,
  // when someone joins, and every 10s as a safety net.
  // Player row: [id, name, voc, level, x, y, hp, maxHp, mp, maxMp, dir, target, dead, speed, ready, weapon, shield, buffs]
  // Monster row: [id, type, x, y, hp, maxHp, dir, speed, invulnerable]
  sendSnap() {
    const S = this.S, r1 = v => Math.round(v * 10) / 10;
    if (!this.prev) this.prev = { p: new Map(), m: new Map(), me: new Map(), h: '', key: -99, map: '' };
    const pv = this.prev;
    const full = this.forceFull || S.map !== pv.map || S.time - pv.key > 10;
    if (full) { pv.p.clear(); pv.m.clear(); pv.me.clear(); pv.h = ''; pv.key = S.time; pv.map = S.map; this.forceFull = false; }
    const out = { t: 's' };
    if (full) out.f = 1;
    const h = { ph: S.phase, mp: S.map, z: S.zone, w: S.wave, wt: WAVE_TPL.length, ws: S.waveState, tm: Math.max(0, Math.ceil(S.timer)), tmx: S.waveMax,
      left: S.queue.length + S.monsters.length, tier: S.tier, st: S.counting ? Math.ceil(S.startT) : 0,
      fl: S.fields.map(f => [f.x, f.y, f.k]), q: 0, qp: 0, qa: 0, qh: 0, sk: 0 }; // header keys are merged on clients, so always send them
    if (S.quest && S.phase === 'hunt') { h.q = S.quest; h.qp = S.q.prog; h.sk = S.q.sink || 0; if (S.q.altars) { h.qa = S.q.altars; h.qh = S.q.held ? 1 : 0; } }
    const hk = JSON.stringify(h); if (hk !== pv.h) { pv.h = hk; out.h = h; }
    const diff = (store, rows, key) => {
      const changed = [], seen = new Set();
      for (const row of rows) { const id = row[0], k = JSON.stringify(row); seen.add(id); if (store.get(id) !== k) { store.set(id, k); changed.push(row); } }
      const gone = []; for (const id of store.keys()) if (!seen.has(id)) { store.delete(id); gone.push(id); }
      if (changed.length) out[key] = changed;
      if (gone.length) out['g' + key] = gone;
    };
    diff(pv.p, [...S.players.values()].map(P => {
      const bf = (P.buffs.haste > S.time ? 'h' : '') + (P.buffs.guard > S.time ? 'g' : '') + (P.buffs.ward > S.time ? 'w' : '') + (P.poison ? 'p' : '') +
        (P.buffs.power > S.time ? 'e' : '') + (P.shield && P.shield.until > S.time ? 'a' : '') + (P.hot && P.hot.until > S.time ? 'r' : '');
      return [P.id, P.name, P.char.voc, P.char.level, P.x, P.y, Math.ceil(P.hp), P.st.maxHp, Math.floor(P.mp), P.st.maxMp, P.dir, P.target,
        P.dead ? 1 : 0, r1(this.speedOf(P)), P.ready ? 1 : 0, P.char.equip.weapon || '', P.char.equip.shield || '', bf];
    }), 'p');
    diff(pv.m, S.monsters.map(M => [M.id, M.type, M.x, M.y, M.hp, M.mhp, M.dir, r1(this.monSpeed(M)), M.inv || M.qinv ? 1 : 0]), 'm');
    if (S.fx.length) out.fx = S.fx.splice(0);
    // cooldowns are only interesting to the player who owns them
    for (const P of S.players.values()) {
      const cd = {}; for (const k in P.cds) cd[k] = r1(P.cds[k]);
      const me = [cd, P.potCd > 0 ? r1(P.potCd) : 0, P.ally, P.runeCd > 0 ? r1(P.runeCd) : 0], k = JSON.stringify(me);
      const msg = pv.me.get(P.id) !== k ? Object.assign({}, out, { me }) : out;
      pv.me.set(P.id, k);
      if (Object.keys(msg).length === 1) continue; // nothing changed for this player
      if (P.id === 'host') Client.applySnap(msg); else Net.sendTo(P.id, msg);
    }
  },
  metaMsg() {
    const sv = this.save, chars = {};
    for (const P of this.S.players.values()) chars[P.name] = P.char; // only characters currently in the room
    return { t: 'm', chars, bag: sv.bag, gold: sv.gold, prog: sv.prog, quests: sv.quests, run: sv.run, sel: this.S.selTier, selZ: this.S.selZone, selQ: this.S.selQuest,
      code: Net.code, online: Net.online, saved: this.lastSaveAt };
  },
};
