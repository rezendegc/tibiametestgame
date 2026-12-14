'use strict';
// ============================================================
// Balance simulator: runs the real host simulation headless with bot players.
// Bots play every class, spend exp/gold sensibly between hunts and push the hardest hunting ground
// they can, falling back to farming after repeated defeats. Used to check progression pacing.
// Open sim.html?players=4&hours=6 ; results land in window.SIM.
// ============================================================
const PREF_WEAPON = { knight: 'sword', paladin: 'bow', sorcerer: 'wand', druid: 'rod' };
const MAGE = v => v === 'sorcerer' || v === 'druid';
const SKILL_W = { knight: { level: 1, sword: 1.1, shield: 0.7 }, paladin: { level: 1, dist: 1.1, ml: 0.35, shield: 0.15 }, sorcerer: { level: 1, ml: 1.3 }, druid: { level: 1, ml: 1.3 } };

const WANT_KIND = { knight: 'sword', paladin: 'dist', sorcerer: 'wand', druid: 'wand' };
function itemValue(it, voc, C) {
  if (!it || !it.slot) return -1;
  if (it.slot === 'weapon') {
    if (it.kind !== WANT_KIND[voc]) return -1;
    const p = (it.atk || (it.dmg ? (it.dmg[0] + it.dmg[1]) / 2 : 0)) / (it.aspd || 1);
    return p * (voc === 'knight' && it.twoHand ? 0.85 : 1);
  }
  if (it.slot === 'shield') { const w = ITEMS[C.equip.weapon]; if (w && w.twoHand) return -1; }
  const mage = MAGE(voc);
  return (it.arm || 0) * 4 + (it.def || 0) * (voc === 'knight' ? 2 : 0.6) + (it.hp || 0) * 0.15 + (it.mp || 0) * (mage ? 0.15 : voc === 'paladin' ? 0.06 : 0.01) +
    (it.hpR || 0) * 4 + (it.ml || 0) * (mage ? 3 : voc === 'paladin' ? 1 : 0) + (typeof it.dmg === 'number' ? it.dmg * 300 : 0) + (it.spd || 0) * 40 + (it.poisonImmune ? 10 : 0);
}

const Bot = {
  policy: { fails: {} },
  lobby(H) {
    const S = H.S, sv = H.save, players = [...S.players.values()];
    const first = players[0];
    H.act(first.id, { t: 'sellJunk' });
    // equip upgrades from the bag
    for (const P of players) {
      const C = P.char;
      for (let pass = 0; pass < 2; pass++) for (const id of Object.keys(sv.bag)) {
        const it = ITEMS[id]; if (!it.slot) continue;
        const cur = ITEMS[C.equip[it.slot]];
        if (itemValue(it, C.voc, C) > itemValue(cur, C.voc, C) + 0.01) { H.act(P.id, { t: 'equip', i: id }); this.up(P, 'gear'); }
      }
    }
    // sell leftover gear (bots don't hoard)
    for (const id of Object.keys(sv.bag)) if (ITEMS[id].slot) H.act(first.id, { t: 'sell', i: id, n: 9999 });
    // potions
    const z = unlockedZones(sv) - 1, want = 6 + 3 * z;
    for (const [id, who] of [['health_potion', () => true], ['mana_potion', v => v !== 'knight']]) {
      const need = players.filter(p => who(p.char.voc)).length * want - (sv.bag[id] || 0);
      const n = Math.min(need, Math.floor(sv.gold * 0.3 / ITEMS[id].price));
      if (n > 0) H.act(first.id, { t: 'buy', i: id, n });
    }
    // runes: up to ~12% of gold, a stack of the best attack rune and a healing rune per bot
    if (!SIM.opts.noRunes) for (const P of players) {
      const C = P.char, ok = id => runeAllowed(id, C.voc) && effML(C) >= RUNES[id].ml && C.level >= RUNES[id].lvl;
      const atk = Object.keys(RUNES).filter(id => ok(id) && (RUNES[id].kind === 'target' || RUNES[id].kind === 'area')).pop();
      const heal = ['r_uh', 'r_ih'].find(ok);
      for (const id of [atk, heal]) {
        if (!id) continue;
        const pr = runePrice(id, sv), n = Math.min(60 - (sv.bag[id] || 0), Math.floor(sv.gold * (SIM.opts.runeBudget || 0.05) / pr));
        if (n > 0) H.act(P.id, { t: 'buy', i: id, n });
      }
    }
    // gold: round-robin, each bot buys its cheapest useful thing
    for (let guard = 0; guard < 200; guard++) {
      let bought = false;
      for (const P of players) {
        const C = P.char, opts = [];
        for (const id in SPELLS) {
          if (!spellAllowed(id, C.voc)) continue;
          const lv = C.spells[id];
          if (!lv) { if (C.level >= SPELLS[id].lvl) opts.push([SPELLS[id].price, { t: 'learn', s: id }]); }
          else if (lv < SPELL_MAX && !((['swift', 'warcry', 'manaward', 'ironskin', 'unyielding', 'guardian', 'empower'].includes(id) && lv >= 3 || id === 'challenge' && lv >= 10))) opts.push([spellUpCost(id, lv) * (id === 'swift' ? 3 : 1), { t: 'upspell', s: id }]);
        }
        for (const id of shopList(sv)) {
          const it = ITEMS[id]; if (!it.slot) continue;
          if (itemValue(it, C.voc, C) > itemValue(ITEMS[C.equip[it.slot]], C.voc, C) + 0.01) opts.push([it.price, { t: 'buy', i: id, eq: 1 }]);
        }
        opts.sort((a, b) => a[0] - b[0]);
        const o = opts[0];
        if (!o || sv.gold < o[0] * (o[1].s === 'swift' ? 3 : 1) && sv.gold < o[0]) continue;
        if (sv.gold < o[0]) continue;
        H.act(P.id, o[1]);
        if (o[1].eq) { H.act(P.id, { t: 'equip', i: o[1].i }); this.up(P, 'gear'); }
        bought = true;
      }
      if (!bought) break;
    }
    // exp
    for (const P of players) {
      const C = P.char, W = SKILL_W[C.voc];
      for (let guard = 0; guard < 500; guard++) {
        let best = null, bs = 1e18;
        for (const k in W) { const c = k === 'level' ? levelCost(C.level) : skillCost(C, k); if (c / W[k] < bs) { bs = c / W[k]; best = [k, c]; } }
        if (!best || C.exp < best[1]) break;
        H.act(P.id, { t: 'spend', s: best[0], n: 1 });
      }
    }
    // allies: healers and the sorcerer support the knight; the knight guards whoever is weakest
    const knight = players.find(p => p.char.voc === 'knight');
    for (const P of players) H.act(P.id, { t: 'ally', id: knight && P !== knight ? knight.id : (players.find(p => p !== P) || {}).id });
    this.chooseHunt(H);
    for (const P of players) H.act(P.id, { t: 'ready', v: true });
  },
  // push the newest zone; after 2 defeats in a row at a spot, farm the best tier below it once.
  // With quests on: try each open, unfinished quest every 5th lobby.
  chooseHunt(H) {
    const sv = H.save, fz = unlockedZones(sv) - 1, f = this.policy, mt = z => sv.prog[ZONES[z].id].maxTier;
    H.S.selQuest = null;
    if (SIM.opts.quests) {
      f.lob = (f.lob || 0) + 1;
      for (const id of QUEST_IDS) {
        if (!questOpen(sv, id)) continue;
        const r = SIM.quests[id] || (SIM.quests[id] = { openMin: Math.round(SIM.clock / 60), tries: 0, doneMin: null, lv: null });
        if (r.doneMin == null && f.lob - (r.last || -99) >= 5) { r.last = f.lob; H.S.selQuest = id; return; }
      }
    }
    // frontier: the newest zone (on the last zone, its newest tier)
    let z = fz, t = fz === ZONES.length - 1 ? mt(fz) : 0;
    if ((f.fails[z + ':' + t] || 0) >= 2 && f.lastFarm !== f.runs) {
      if (t > 0) t--; else if (z > 0) { z--; t = Math.max(0, mt(z) - 1); }
      f.farming = true;
    } else f.farming = false;
    H.S.selZone = z; H.S.selTier = t;
  },
  up(P, what) { const r = SIM.cur; if (r) { r.ups[P.name] = (r.ups[P.name] || 0) + 1; } },

  hunt(H, P) {
    const S = H.S, C = P.char, voc = C.voc;
    if (P.dead) return;
    const players = [...S.players.values()], altar = S.quest === 'vault' && S.q.altars[players.indexOf(P)];
    const walk = (gx, gy) => { // BFS around obstacles, greedy if the path is blocked by creatures
      const st = bfsStep(H.map(), new Set(S.occ.keys()), P.x, P.y, (x, y) => x === gx && y === gy);
      return st ? [st[0] - P.x, st[1] - P.y] : [Math.sign(gx - P.x), Math.sign(gy - P.y)];
    };
    const mons = S.monsters.filter(m => m.hp > 0);
    if (!mons.length && !S.tele.length && !(S.q && S.q.sink)) { const dir = altar && (P.x !== altar[0] || P.y !== altar[1]) ? walk(altar[0], altar[1]) : [0, 0]; H.act(P.id, { t: 'dir', d: dir }); return; }
    const d = m => cheb(P, m);
    let T = H.mon(P.target); if (T && T.hp <= 0) T = null;
    const near = mons.reduce((a, m) => !a || d(m) < d(a) ? m : a, null);
    if (!T || (voc !== 'knight' && d(T) > 6)) T = near;
    if (voc !== 'knight') { const healer = mons.find(m => MONS[m.type].heal && d(m) <= 5); if (healer) T = healer; }
    if (S.quest === 'sentinels') { // wear them down evenly: always hit the healthiest standing sentinel
      const sen = mons.filter(m => m.type === 'sentinel').sort((a, b) => b.hp / b.mhp - a.hp / a.mhp)[0];
      if (sen) T = sen;
    }
    if (S.quest === 'ritual') { const tot = mons.filter(m => m.type === 'blood_totem').sort((a, b) => d(a) - d(b))[0]; if (tot) T = tot; }
    if (S.quest === 'twins') { const k = mons.filter(m => m.type === 'twin_sun' || m.type === 'twin_moon').sort((a, b) => b.hp / b.mhp - a.hp / a.mhp)[0]; if (k) T = k; }
    // boss objects come first: break cages (not your own) and doom totems; the knight keeps the boss busy if anyone else can help
    const objs = mons.filter(m => MONS[m.type].object && m.pid !== P.id).sort((a, b) => (MONS[b.type].cage ? 1 : 0) - (MONS[a.type].cage ? 1 : 0) || d(a) - d(b));
    if (objs.length && !(voc === 'knight' && players.filter(q => !q.dead && !q.caged).length > 2)) T = objs[0];
    if (T && T.id !== P.target) H.act(P.id, { t: 'target', id: T.id });
    // movement
    let dir = [0, 0];
    const adj = mons.filter(m => d(m) <= 1).length;
    if (altar) { if (P.x !== altar[0] || P.y !== altar[1]) dir = walk(altar[0], altar[1]); }
    else if (voc === 'knight') { if (T && d(T) > 1) dir = [Math.sign(T.x - P.x), Math.sign(T.y - P.y)]; }
    else {
      const range = weaponRange(P.st.weapon);
      if (adj && P.hp < P.st.maxHp * 0.75) {
        let best = null, bs = -1;
        for (const [dx, dy] of DIRS8) {
          if (!H.free(P.x + dx, P.y + dy)) continue;
          const sc = Math.min(...mons.map(m => Math.max(Math.abs(m.x - P.x - dx), Math.abs(m.y - P.y - dy))));
          if (sc > bs) { bs = sc; best = [dx, dy]; }
        }
        if (best && bs > 1) dir = best;
      } else if (T && d(T) > Math.min(range, 4)) dir = [Math.sign(T.x - P.x), Math.sign(T.y - P.y)];
    }
    // stack: everyone joins the marked player; spread: step away from anyone within 2 tiles
    const pm = S.pmarks || [];
    const stk = pm.find(k => k.kind === 'stack'), O = stk && S.players.get(stk.pid);
    if (O && O !== P && !O.dead && cheb(P, O) > 1) dir = walk(O.x, O.y);
    else if (O === P) { const near = players.filter(q => q !== P && !q.dead && !q.caged).sort((a, b) => cheb(a, P) - cheb(b, P))[0]; dir = near && cheb(near, P) > 1 ? walk(near.x, near.y) : [0, 0]; } // the marked player heads for the closest friend
    else if (pm.some(k => k.kind === 'spread')) {
      const others = players.filter(q => q !== P && !q.dead);
      if (others.some(q => cheb(q, P) <= 2)) {
        let best = null, bs = -1;
        for (const [dx, dy] of DIRS8) { if (!H.free(P.x + dx, P.y + dy)) continue; const sc = Math.min(...others.map(q => Math.max(Math.abs(q.x - P.x - dx), Math.abs(q.y - P.y - dy)))); if (sc > bs) { bs = sc; best = [dx, dy]; } }
        if (best) dir = best;
      }
    }
    // dodge telegraphs: step off warned tiles (bots react after ~0.3s, like a person would), never step onto one
    if (!SIM.opts.noDodge && (S.tele.length || (S.q && S.q.sink))) {
      const m = H.map(), danger = new Set();
      for (const t of S.tele) if (S.time - t.born >= (SIM.opts.react || 0.3)) for (const i of t.set) danger.add(i);
      if (S.q && S.q.sink) for (let i = 0; i < m.W * m.H; i++) if (H.sunk(i % m.W, (i / m.W) | 0)) danger.add(i);
      const here = P.y * m.W + P.x;
      if (danger.has(here)) {
        const st = bfsStep(m, new Set(S.occ.keys()), P.x, P.y, (x, y) => !danger.has(y * m.W + x));
        if (st) dir = [st[0] - P.x, st[1] - P.y];
      } else if ((dir[0] || dir[1]) && danger.has((P.y + dir[1]) * m.W + P.x + dir[0])) dir = [0, 0];
    }
    if (dir[0] !== P.inDir[0] || dir[1] !== P.inDir[1]) H.act(P.id, { t: 'dir', d: dir });
    // healing first
    const noHeal = H.noHeal();
    const has = id => C.spells[id] && !(P.cds[id] > 0) && !(P.cds['g_' + spellGroup(id)] > 0) && P.mp >= spellMana(id, P.st.maxMp, C) && !(noHeal && HEAL_KINDS.includes(SPELLS[id].kind));
    const hpR = P.hp / P.st.maxHp, allies = H.alivePlayers(), bag = H.save.bag;
    // runes run on their own cooldown, alongside spells
    if (P.runeCd <= 0 && !SIM.opts.noRunes) {
      const ok = id => bag[id] && runeAllowed(id, voc) && effML(C) >= RUNES[id].ml && C.level >= RUNES[id].lvl;
      const heal = ['r_uh', 'r_ih'].find(ok), atk = Object.keys(RUNES).filter(id => ok(id) && (RUNES[id].kind === 'target' || RUNES[id].kind === 'area')).pop();
      if (heal && hpR < 0.4 && !noHeal) { const a = P.ally; P.ally = null; H.act(P.id, { t: 'rune', r: heal }); P.ally = a; }
      else if (atk && T && d(T) <= RUNE_RANGE) {
        const r = RUNES[atk];
        if (r.kind === 'target' || mons.filter(m => cheb(m, T) <= r.r).length >= 2) H.act(P.id, { t: 'rune', r: atk, x: T.x, y: T.y });
      }
    }
    if (hpR < 0.3 && P.potCd <= 0 && bag.health_potion && !noHeal) return H.act(P.id, { t: 'pot', i: 'health_potion' });
    if ((hpR < 0.5 || (P.poison && hpR < 0.8)) && has('mend')) return H.act(P.id, { t: 'cast', s: 'mend' });
    const hurt = allies.filter(q => q.hp / q.st.maxHp < 0.6 && cheb(q, P) <= 6);
    const ally = H.allyOf(P), allyR = ally ? ally.hp / ally.st.maxHp : 1;
    if (voc === 'druid') {
      if (hurt.length >= 2 && has('sanctuary')) return H.act(P.id, { t: 'cast', s: 'sanctuary' });
      if (hurt.length >= 2 && has('lifebloom')) return H.act(P.id, { t: 'cast', s: 'lifebloom' });
      if (hurt.length >= 2 && has('grove')) return H.act(P.id, { t: 'cast', s: 'grove' });
      if (ally && allyR < 0.85 && !ally.hot && cheb(ally, P) <= 7 && has('regrowth')) return H.act(P.id, { t: 'cast', s: 'regrowth' });
      if (hurt.length && has('soothe')) { const a = P.ally; P.ally = null; H.act(P.id, { t: 'cast', s: 'soothe' }); P.ally = a; return; }
    }
    if (voc === 'paladin') {
      if (hurt.length >= 2 && has('radiance')) return H.act(P.id, { t: 'cast', s: 'radiance' });
      if (hurt.length >= 2 && has('salvation')) return H.act(P.id, { t: 'cast', s: 'salvation' });
      if (ally && allyR < 0.7 && !ally.shield && cheb(ally, P) <= 6 && has('aegis')) return H.act(P.id, { t: 'cast', s: 'aegis' });
      if (hurt.some(q => q.hp / q.st.maxHp < 0.45) && has('blessed')) { const a = P.ally; P.ally = null; H.act(P.id, { t: 'cast', s: 'blessed' }); P.ally = a; return; }
    }
    if (voc === 'sorcerer' && ally && cheb(ally, P) <= 6 && !(ally.buffs.power > S.time) && adj === 0 && has('empower')) return H.act(P.id, { t: 'cast', s: 'empower' });
    if (voc === 'knight' && has('guardian')) {
      const w = allies.filter(q => q !== P && cheb(q, P) <= 4 && q.hp / q.st.maxHp < 0.5)[0];
      if (w) { const a = P.ally; P.ally = w.id; H.act(P.id, { t: 'cast', s: 'guardian' }); P.ally = a; return; }
    }
    if (P.mp < P.st.maxMp * 0.25 && P.potCd <= 0 && H.save.bag.mana_potion && voc !== 'knight') return H.act(P.id, { t: 'pot', i: 'mana_potion' });
    if (voc === 'knight') {
      if (has('warcry') && mons.filter(m => MONS[m.type].ranged && cheb(m, P) <= 7 && m.target && m.target !== P.id).length >= 2) return H.act(P.id, { t: 'cast', s: 'warcry' });
      if (has('challenge') && mons.some(m => cheb(m, P) <= tauntR(SPELLS.challenge, C.spells.challenge) && m.target && m.target !== P.id)) return H.act(P.id, { t: 'cast', s: 'challenge' });
      if (has('ironskin') && adj >= 3 && !(P.buffs.guard > S.time)) return H.act(P.id, { t: 'cast', s: 'ironskin' });
      if (has('unyielding') && adj >= 3 && !(P.buffs.guard > S.time)) return H.act(P.id, { t: 'cast', s: 'unyielding' });
    }
    if (MAGE(voc) && has('manaward') && !(P.buffs.ward > S.time) && P.mp > P.st.maxMp * 0.5) return H.act(P.id, { t: 'cast', s: 'manaward' });
    // damage: best available spell, keeping mana for a heal
    const reserve = MAGE(voc) || voc === 'paladin' ? 40 : 20;
    const hits = id => { const s = SPELLS[id]; return s.kind === 'aoeSelf' ? mons.filter(m => cheb(m, P) <= s.r).length : s.kind === 'aoeTarget' ? (T ? mons.filter(m => cheb(m, T) <= s.r).length : 0) : s.kind === 'chain' ? Math.min(mons.length, (s.jumps || 0) + 1) : 1; };
    const pw = id => { const r = spellRange(id, C, C.spells[id]); return r ? (r[0] + r[1]) * hits(id) : 0; }; // most total damage first (a maxed old spell can beat a fresh new one)
    const ids = Object.keys(C.spells).filter(id => has(id) && P.mp - SPELLS[id].mana >= reserve).sort((a, b) => pw(b) - pw(a) || SPELLS[b].price - SPELLS[a].price);
    for (const id of ids) {
      const s = SPELLS[id];
      if (s.kind === 'aoeSelf') { if (mons.filter(m => cheb(m, P) <= s.r).length >= 2) return H.act(P.id, { t: 'cast', s: id }); }
      else if (s.kind === 'aoeTarget' || s.kind === 'chain' || s.kind === 'target') {
        if (T && d(T) <= s.range && (s.kind !== 'aoeTarget' || mons.filter(m => cheb(m, T) <= s.r).length >= 2)) return H.act(P.id, { t: 'cast', s: id });
      }
    }
  },
};

const SIM = { runs: [], lobbies: [], done: false, log: [], cur: null, quests: {}, opts: {} };
function runSim(opts) {
  SIM.opts = opts;
  const N = opts.players || 4, hours = opts.hours || 6, dt = 0.1, LOBBY_T = opts.lobbyT || 40;
  Host.headless = true;
  // resume=1 continues from the save the last run left in localStorage (long progressions run in chunks)
  const R = opts.resume && localStorage.sim_state ? JSON.parse(localStorage.sim_state) : null;
  Host.init(R ? R.save : newSave('SIM'));
  if (R) { SIM.quests = R.quests; Bot.policy = R.policy; SIM.clock0 = R.clock; }
  const vocs = opts.vocs || ['knight', 'druid', 'paladin', 'sorcerer']; // ?vocs=druid,sorcerer picks the party
  for (let i = 0; i < N; i++) { const P = Host.addPlayer('p' + i, vocs[i] + i); Host.act(P.id, { t: 'class', v: opts.voc || vocs[i] }); }
  let clock = R ? R.clock : 0, thinkT = 0, lobbyDone = false; const clockEnd = clock + hours * 3600;
  Host.hooks = {
    start(z, t) { SIM.cur = SIM.cur || { ups: {} }; },
    upgrade(P, what, n) { if (SIM.cur) SIM.cur.ups[P.name] = (SIM.cur.ups[P.name] || 0) + n; },
    quest(id, win, dur) {
      const r = SIM.quests[id]; r.tries++;
      if (win && r.doneMin == null) { r.doneMin = Math.round(clock / 60); r.lv = [...Host.S.players.values()].map(p => p.char.level); }
      (r.log = r.log || []).push((win ? 'W' : 'L') + Math.round(dur));
    },
    end(win, z, t, wave, rs, dur) {
      const P0 = [...Host.S.players.values()];
      const r = { win, z, t, wave, dur: Math.round(dur), exp: rs.exp, gold: rs.gold, kills: rs.kills, deaths: rs.deaths || 0, clock: Math.round(clock), w1: rs.w1,
        lv: P0.map(p => p.char.level), farming: Bot.policy.farming, rune: rs.dmg ? Math.round(100 * (rs.runeDmg || 0) / rs.dmg) : 0 };
      SIM.runs.push(r);
      const k = z + ':' + t; Bot.policy.runs = (Bot.policy.runs || 0) + 1;
      if (win) Bot.policy.fails[k] = 0; else Bot.policy.fails[k] = (Bot.policy.fails[k] || 0) + 1;
      if (Bot.policy.farming) Bot.policy.lastFarm = Bot.policy.runs;
    },
  };
  const step = () => {
    const end = clock + 3600; // simulate an hour of game time per chunk
    while (clock < end && (clock < clockEnd || Host.S.phase !== 'lobby')) {
      const S = Host.S;
      if (S.phase === 'lobby' && !lobbyDone) {
        SIM.cur = { ups: {} };
        Bot.lobby(Host); lobbyDone = true; clock += LOBBY_T;
        SIM.lobbies.push({ clock: Math.round(clock), ups: Object.assign({}, SIM.cur.ups), gold: Host.save.gold });
      }
      if (S.phase !== 'lobby') lobbyDone = false;
      SIM.clock = clock;
      Host.tick(dt); clock += dt; thinkT -= dt;
      // wave-1 danger: lowest HP fraction any player reached during wave 1
      if (S.phase === 'hunt' && S.wave === 1 && S.runStats) {
        const low = Math.min(...[...S.players.values()].map(p => p.dead ? 0 : p.hp / p.st.maxHp));
        S.runStats.w1 = Math.min(S.runStats.w1 == null ? 1 : S.runStats.w1, Math.round(low * 100) / 100);
      }
      if (S.phase === 'hunt' && thinkT <= 0) { thinkT = 0.25; for (const P of S.players.values()) Bot.hunt(Host, P); }
    }
    SIM.clock = clock;
    if (clock >= clockEnd && Host.S.phase === 'lobby') {
      SIM.done = true; SIM.summary = summarize(N);
      if (opts.keep) localStorage.sim_state = JSON.stringify({ save: Host.save, quests: SIM.quests, policy: Bot.policy, clock });
    }
    else setTimeout(step, 0);
  };
  step();
}
function summarize(N) {
  const zoneFirst = {};
  SIM.runs.forEach(r => { if (r.win && r.t === 0 && zoneFirst[r.z] == null) zoneFirst[r.z] = Math.round(r.clock / 60); });
  const names = [...Host.S.players.values()].map(p => p.name);
  const noUp = {}; let maxDry = {};
  for (const n of names) { let dry = 0, md = 0, cnt = 0; for (const l of SIM.lobbies) { if (!l.ups[n]) { dry++; cnt++; md = Math.max(md, dry); } else dry = 0; } noUp[n] = cnt; maxDry[n] = md; }
  const P = [...Host.S.players.values()].map(p => ({ n: p.name, lv: p.char.level, sk: p.char.skills, eq: p.char.equip, sp: p.char.spells }));
  return { runs: SIM.runs.length, wins: SIM.runs.filter(r => r.win).length, firstClearMin: zoneFirst, lobbies: SIM.lobbies.length, lobbiesWithoutUpgrade: noUp, maxDryStreak: maxDry,
    avgRunMin: +(SIM.runs.reduce((s, r) => s + r.dur, 0) / Math.max(1, SIM.runs.length) / 60).toFixed(1), players: P, gold: Host.save.gold,
    runeDmgPct: Math.round(SIM.runs.reduce((s, r) => s + r.rune, 0) / Math.max(1, SIM.runs.length)),
    quests: Object.fromEntries(Object.entries(SIM.quests).map(([k, v]) => [k, { openMin: v.openMin, tries: v.tries, doneMin: v.doneMin, lv: v.lv, log: (v.log || []).join(' ') }])) };
}
addEventListener('load', () => {
  const q = new URLSearchParams(location.search);
  if (q.get('auto') !== '0') runSim({ players: +(q.get('players') || 4), hours: +(q.get('hours') || 6), voc: q.get('voc') || null, vocs: q.get('vocs') ? q.get('vocs').split(',') : null,
    quests: q.get('quests') === '1', noRunes: q.get('runes') === '0', noDodge: q.get('dodge') === '0', react: +(q.get('react') || 0.3), runeBudget: +(q.get('runeBudget') || 0.05), resume: q.get('resume') === '1', keep: q.get('keep') === '1' });
});
