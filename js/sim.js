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

function itemValue(it, voc, C) {
  if (!it || !it.slot) return -1;
  if (it.slot === 'weapon') return it.fam === PREF_WEAPON[voc] ? (it.tier + 1) * 100 : -1;
  if (it.slot === 'shield') { const w = ITEMS[C.equip.weapon]; if (w && w.twoHand) return -1; }
  const mage = MAGE(voc);
  return (it.arm || 0) * 4 + (it.def || 0) * (voc === 'knight' ? 2 : 0.6) + (it.hp || 0) * 0.15 + (it.mp || 0) * (mage ? 0.15 : voc === 'paladin' ? 0.06 : 0.01) +
    (it.hpR || 0) * 4 + (typeof it.dmg === 'number' ? it.dmg * 300 : 0) + (it.spd || 0) * 40 + (it.poisonImmune ? 10 : 0);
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
    // gold: round-robin, each bot buys its cheapest useful thing
    for (let guard = 0; guard < 200; guard++) {
      let bought = false;
      for (const P of players) {
        const C = P.char, opts = [];
        for (const id in SPELLS) {
          if (!spellAllowed(id, C.voc)) continue;
          const lv = C.spells[id];
          if (!lv) { if (C.level >= SPELLS[id].lvl) opts.push([SPELLS[id].price, { t: 'learn', s: id }]); }
          else if (lv < SPELL_MAX && !(['swift', 'challenge', 'manaward', 'ironskin'].includes(id) && lv >= 3)) opts.push([spellUpCost(id, lv) * (id === 'swift' ? 3 : 1), { t: 'upspell', s: id }]);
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
    this.chooseHunt(H);
    for (const P of players) H.act(P.id, { t: 'ready', v: true });
  },
  // push the newest zone; after 2 defeats in a row at a spot, farm the best tier below it once
  chooseHunt(H) {
    const sv = H.save, fz = unlockedZones(sv) - 1, f = this.policy, mt = z => sv.prog[ZONES[z].id].maxTier;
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
    const mons = S.monsters; if (!mons.length) { H.act(P.id, { t: 'dir', d: [0, 0] }); return; }
    const d = m => cheb(P, m);
    let T = H.mon(P.target);
    const near = mons.reduce((a, m) => !a || d(m) < d(a) ? m : a, null);
    if (!T || (voc !== 'knight' && d(T) > 6)) T = near;
    if (voc !== 'knight') { const healer = mons.find(m => MONS[m.type].heal && d(m) <= 5); if (healer) T = healer; }
    if (T && T.id !== P.target) H.act(P.id, { t: 'target', id: T.id });
    // movement
    let dir = [0, 0];
    const adj = mons.filter(m => d(m) <= 1).length;
    if (voc === 'knight') { if (T && d(T) > 1) dir = [Math.sign(T.x - P.x), Math.sign(T.y - P.y)]; }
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
    if (dir[0] !== P.inDir[0] || dir[1] !== P.inDir[1]) H.act(P.id, { t: 'dir', d: dir });
    // healing first
    const has = id => C.spells[id] && !(P.cds[id] > 0) && P.mp >= SPELLS[id].mana;
    const hpR = P.hp / P.st.maxHp, allies = H.alivePlayers();
    if (hpR < 0.3 && P.potCd <= 0 && H.save.bag.health_potion) return H.act(P.id, { t: 'pot', i: 'health_potion' });
    if ((hpR < 0.5 || (P.poison && hpR < 0.8)) && has('mend')) return H.act(P.id, { t: 'cast', s: 'mend' });
    const hurt = allies.filter(q => q.hp / q.st.maxHp < 0.6 && cheb(q, P) <= 6);
    if (voc === 'druid') {
      if (hurt.length >= 2 && has('grove')) return H.act(P.id, { t: 'cast', s: 'grove' });
      if (hurt.length && has('soothe')) return H.act(P.id, { t: 'cast', s: 'soothe' });
    }
    if (voc === 'paladin') {
      if (hurt.length >= 2 && has('salvation')) return H.act(P.id, { t: 'cast', s: 'salvation' });
      if (hurt.some(q => q.hp / q.st.maxHp < 0.45) && has('blessed')) return H.act(P.id, { t: 'cast', s: 'blessed' });
    }
    if (P.mp < P.st.maxMp * 0.25 && P.potCd <= 0 && H.save.bag.mana_potion && voc !== 'knight') return H.act(P.id, { t: 'pot', i: 'mana_potion' });
    if (voc === 'knight') {
      if (has('challenge') && mons.some(m => cheb(m, P) <= 3 && m.target && m.target !== P.id)) return H.act(P.id, { t: 'cast', s: 'challenge' });
      if (has('ironskin') && adj >= 3 && !(P.buffs.guard > S.time)) return H.act(P.id, { t: 'cast', s: 'ironskin' });
    }
    if (MAGE(voc) && has('manaward') && !(P.buffs.ward > S.time) && P.mp > P.st.maxMp * 0.5) return H.act(P.id, { t: 'cast', s: 'manaward' });
    // damage: best available spell, keeping mana for a heal
    const reserve = MAGE(voc) || voc === 'paladin' ? 40 : 20;
    const ids = Object.keys(C.spells).filter(id => has(id) && P.mp - SPELLS[id].mana >= reserve).sort((a, b) => SPELLS[b].price - SPELLS[a].price);
    for (const id of ids) {
      const s = SPELLS[id];
      if (s.kind === 'aoeSelf') { if (mons.filter(m => cheb(m, P) <= s.r).length >= 2) return H.act(P.id, { t: 'cast', s: id }); }
      else if (s.kind === 'aoeTarget' || s.kind === 'chain' || s.kind === 'target') {
        if (T && d(T) <= s.range && (s.kind !== 'aoeTarget' || mons.filter(m => cheb(m, T) <= s.r).length >= 2)) return H.act(P.id, { t: 'cast', s: id });
      }
    }
  },
};

const SIM = { runs: [], lobbies: [], done: false, log: [], cur: null };
function runSim(opts) {
  const N = opts.players || 4, hours = opts.hours || 6, dt = 0.1, LOBBY_T = opts.lobbyT || 40;
  Host.headless = true;
  Host.init(newSave('SIM'));
  const vocs = ['knight', 'druid', 'paladin', 'sorcerer'];
  for (let i = 0; i < N; i++) { const P = Host.addPlayer('p' + i, vocs[i] + i); Host.act(P.id, { t: 'class', v: opts.voc || vocs[i] }); }
  let clock = 0, thinkT = 0, lobbyDone = false;
  Host.hooks = {
    start(z, t) { SIM.cur = SIM.cur || { ups: {} }; },
    upgrade(P, what, n) { if (SIM.cur) SIM.cur.ups[P.name] = (SIM.cur.ups[P.name] || 0) + n; },
    end(win, z, t, wave, rs, dur) {
      const P0 = [...Host.S.players.values()];
      const r = { win, z, t, wave, dur: Math.round(dur), exp: rs.exp, gold: rs.gold, kills: rs.kills, deaths: rs.deaths || 0, clock: Math.round(clock), w1: rs.w1,
        lv: P0.map(p => p.char.level), farming: Bot.policy.farming };
      SIM.runs.push(r);
      const k = z + ':' + t; Bot.policy.runs = (Bot.policy.runs || 0) + 1;
      if (win) Bot.policy.fails[k] = 0; else Bot.policy.fails[k] = (Bot.policy.fails[k] || 0) + 1;
      if (Bot.policy.farming) Bot.policy.lastFarm = Bot.policy.runs;
    },
  };
  const step = () => {
    const end = clock + 3600; // simulate an hour of game time per chunk
    while (clock < end && clock < hours * 3600) {
      const S = Host.S;
      if (S.phase === 'lobby' && !lobbyDone) {
        SIM.cur = { ups: {} };
        Bot.lobby(Host); lobbyDone = true; clock += LOBBY_T;
        SIM.lobbies.push({ clock: Math.round(clock), ups: Object.assign({}, SIM.cur.ups), gold: Host.save.gold });
      }
      if (S.phase !== 'lobby') lobbyDone = false;
      Host.tick(dt); clock += dt; thinkT -= dt;
      // wave-1 danger: lowest HP fraction any player reached during wave 1
      if (S.phase === 'hunt' && S.wave === 1 && S.runStats) {
        const low = Math.min(...[...S.players.values()].map(p => p.dead ? 0 : p.hp / p.st.maxHp));
        S.runStats.w1 = Math.min(S.runStats.w1 == null ? 1 : S.runStats.w1, Math.round(low * 100) / 100);
      }
      if (S.phase === 'hunt' && thinkT <= 0) { thinkT = 0.25; for (const P of S.players.values()) Bot.hunt(Host, P); }
    }
    SIM.clock = clock;
    if (clock >= hours * 3600) { SIM.done = true; SIM.summary = summarize(N); }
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
    avgRunMin: +(SIM.runs.reduce((s, r) => s + r.dur, 0) / Math.max(1, SIM.runs.length) / 60).toFixed(1), players: P, gold: Host.save.gold };
}
addEventListener('load', () => {
  const q = new URLSearchParams(location.search);
  if (q.get('auto') !== '0') runSim({ players: +(q.get('players') || 4), hours: +(q.get('hours') || 6), voc: q.get('voc') || null });
});
