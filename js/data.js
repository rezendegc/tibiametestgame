'use strict';
// ===================== Core constants =====================
const T = 32;                       // tile size in pixels
const SAVE_KEY = 'rookguard_save_v1';  // slot 1 (never rename: older saves live here)
const SAVE_SLOTS = 5, SLOT_KEY = 'rookguard_slot';
// Save slots: slot 1 is the original key, slot n is SAVE_KEY + '_s' + n.
function saveKeyFor(n) { return n > 1 ? SAVE_KEY + '_s' + n : SAVE_KEY; }
const NAME_KEY = 'rookguard_name';
const MAX_PLAYERS = 4;
const ATK_SPEED = 1.6;              // seconds between auto attacks
const PEER_PREFIX = 'rookguard-hunts-';
const SAVE_EVERY = 10;              // seconds
const SNAP_EVERY = 0.1;             // seconds between world updates sent to friends (10/s)

const ri = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function rng(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ============================================================
// BALANCE KNOBS — every number the simulator tunes lives here.
// Design and tuning history: docs/BALANCE.md. Income grows ~3x per zone while training costs grow
// polynomially, so power keeps pace with monsters and staying in old zones gives diminishing levels.
// ============================================================
const BAL = {
  lvl: [20, 6, 2],                            // exp for level L -> L+1 = a + b * L^c
  skill: [8, 2.2, 2],                         // melee/distance/shielding (start at 10): a + b * (v-9)^c
  ml: [15, 6, 2],                             // magic level (start at 0-2): a + b * (v+1)^c
  zone: { hp: 2.3, atk: 1.75, exp: 3.0, gold: 2.6 },   // per-zone growth of monster stats (zones 1-9)
  // Zones 10+ (see zoneStep): HP grows like player power (lvl x weapon-tier growth, x hpJump once at zone 10), exp and gold
  // by a flat step (x jump at zone 10), damage eases toward atk (weight e^-(z-9)/zoneTaper). Tuned for level ~2000 at zone 49.
  zoneLate: { lvl: 1.024, atk: 1.045, exp: 1.09, gold: 1.1, jump: 1.8, hpJump: 1.3 }, zoneTaper: 1.5,
  gearLate: 1.05,                             // gear stat growth per tier from tier 11 on (eased the same way)
  base: { hp: 38, atk: 10, exp: 4, gold: 2 },           // zone 0 "1.0" monster
  partyCount: n => 0.25 + 0.1875 * n,         // monster count multiplier: 1 player 44%, 4 players 100%
  bossHp: n => 0.4 + 0.15 * n,
  partyExp: n => Math.pow(4 / n, 0.35),       // small parties fight fewer monsters, so each kill is worth a bit more
  tier: t => ({ hp: 1 + 0.6 * t, dmg: 1 + 0.35 * t, exp: 1 + 0.5 * t, gold: 1 + 0.5 * t, loot: 1 + 0.2 * t }),
  gearPrice: 2.7,                             // shop price multiplier per gear tier
  runePrice: 1.9,                             // rune price multiplier per unlocked hunting ground (gold income grows 2.6x)
  runePow: 0.3,                               // rune power +30% per unlocked hunting ground (spells grow with spell levels instead)
  speedBase: 2.6, speedLv: 0.008, speedCapLvl: 200,   // player speed: 2.6 tiles/s at level 1, +0.008 per level, capped at level 201 (4.2)
  monSpeedZone: 0.025, monSpeedCap: 16,       // monsters get +2.5% speed per zone, up to zone 16 (+40%)
  teleReact: 0.45, teleTile: 0.34,            // telegraph windup = (react + tile * tiles to escape) * zone factor (see teleDelay)
  // exp multiplier from r = cbrt(your total exp earned / party's top total exp), about your level / top level: 2x far behind, 1.4x at 60%, 1.1x from 80% up to the top level itself,
  // so anyone below the leader keeps gaining on them and catches up eventually; 1x once level with the leader
  catchUp: r => r >= 1 ? 1 : Math.min(2, Math.max(1.1, 1 + 2.5 * (1 - r) * (1 - r))),
  // extra boss mechanics: totem blast and stack/spread as a share of max HP, totem/cage HP as a share of the boss's, sweep warning time
  cageMax: 20, // seconds a plain (not doom) boss cage holds at most; any cage breaks when nobody else is left to free the prisoner
  tauntLock: 3, // seconds a taunted monster stays on the knight (broken if it has no path to them, see Host.updateMonster)
  manaPerLv: 0.02, manaPerLvMage: 0.10, manaLv: 120, manaExp: 0.45, // spell mana: +2% per spell level (sorcerers and druids +10%); x (level / 120)^0.45 past level 120 (mages; paladins at half the mana growth)
  totemPct: 0.6, stackPct: 1.4, spreadPct: 0.25, totemHp: 0.008, cageHp: 0.035, sweepLead: 0.9,
  runeDrop: 0.015, // chance per normal kill to drop 1-2 runes (was 4% / 2-5: too many)
  mobSkillDmg: 1.6, mechDmg: 1.0, mechPct: 0.33, healMul: 0.75, spellAtkMul: 1.5, wardShare: 0.5,                           // telegraphed mob skills hit harder than the old instant AoE because they can be dodged
};
// Windup of a telegraphed attack: just enough to walk `tiles` tiles out of it at level-appropriate speed.
// Later zones shave up to 15% off (players are faster there).
function teleDelay(tiles, z) { return (BAL.teleReact + BAL.teleTile * tiles) * (1 - 0.15 * Math.min(1, (z || 0) / 10)); }
const tierMul = t => BAL.tier(t);

const SKILLS = ['sword', 'axe', 'club', 'dist', 'shield', 'ml'];
const SKILL_NAMES = { sword: 'Sword Fighting', axe: 'Axe Fighting', club: 'Club Fighting', dist: 'Distance Fighting', shield: 'Shielding', ml: 'Magic Level' };

// Tooltip text for the Character panel: what each level / skill point does for this character.
function skillHelp(C, key) {
  const v = VOCS[C.voc] || VOCS.knight, m = v.mult[key], cost = m ? ' Training cost for a ' + v.name + ': x' + m + (m === 1 ? ' (cheapest).' : m >= 3 ? ' (very expensive).' : '.') : '';
  const kn = C.voc === 'knight', mage = C.voc === 'sorcerer' || C.voc === 'druid';
  switch (key) {
    case 'level': return 'Each level: +' + v.hpLv + ' HP, +' + v.mpLv + ' mana, faster regeneration and +0.008 movement speed (until level 201). ' +
      'Adds a little to every attack (+0.4 per level to weapon hits) and every spell (+0.3 per level to spell power). New spells unlock at higher levels. Healing runes lean on level (+0.6 per level).';
    case 'sword': case 'axe': case 'club': return 'Damage with ' + key + ' weapons only: auto attacks (weapon attack x (skill + 8) / 16) and ' + (kn ? 'your attack spells (+0.8 spell power per point).' : 'melee attack spells.') +
      ' Does nothing while you wield another weapon type.' + (kn ? ' Your main damage stat: train the one that matches your weapon.' : '') + cost;
    case 'dist': return 'Damage with bows and spears: auto attacks and ' + (C.voc === 'paladin' ? 'your distance spells (+0.8 spell power per point) and holy spells (+0.4 per point). Your main damage stat.' : 'distance spells.') + cost;
    case 'shield': return 'Blocks part of every melee hit while you have a shield equipped (block up to shield defense x (skill + 5) / 30). Useless without a shield.' + (kn ? ' Your main defensive stat.' : '') + cost;
    case 'ml': return 'Magic spells and attack runes (+1.6 power per point), healing spells (+1.6) and healing runes (+1), wand and rod damage (+5% per point) and +0.15 mana regen per second per point. Runes also need a minimum magic level.' +
      (mage ? ' Your main stat.' : kn ? ' For a knight it only helps runes, Mend and mana regen: rarely worth it beyond rune requirements.' : '') + cost;
  }
  return '';
}

// ===================== Vocations =====================
const VOCS = {
  knight: {
    name: 'Knight', color: '#d0d4dc',
    desc: 'Frontline melee fighter. Most HP, takes 10% less damage, cheap melee & shielding training, can taunt monsters off friends. Generates 3x threat.', dmgTaken: 0.9, threat: 3,
    hpLv: 15, mpLv: 5, hpRegen: 2, mpRegen: 1,
    mult: { sword: 1, axe: 1, club: 1, dist: 2.5, shield: 1, ml: 4 },
    start: { weapon: 'sword0', shield: 'shield0', body: 'armor0', head: 'helmet0' }, startSkills: {}
  },
  paladin: {
    name: 'Paladin', color: '#e8d27a',
    desc: 'Ranged fighter with spears & bows. Balanced HP/mana, holy shots and a support heal.',
    hpLv: 10, mpLv: 15, hpRegen: 1.5, mpRegen: 2,
    mult: { sword: 1.6, axe: 1.6, club: 1.6, dist: 1, shield: 1.3, ml: 2 },
    start: { weapon: 'bow0', body: 'armor0', legs: 'legs0' }, startSkills: { ml: 1 }
  },
  sorcerer: {
    name: 'Sorcerer', color: '#8fa8ff',
    desc: 'Glass cannon. Huge mana pool, devastating fire & energy area spells, wands.',
    hpLv: 5, mpLv: 30, hpRegen: 1, mpRegen: 3,
    mult: { sword: 3, axe: 3, club: 3, dist: 3, shield: 2.2, ml: 1 },
    start: { weapon: 'wand0', body: 'robe0', feet: 'boots0' }, startSkills: { ml: 2 }
  },
  druid: {
    name: 'Druid', color: '#7fe0a0',
    desc: 'Healer & nature caster. Heals the whole party, ice and earth spells, rods.',
    hpLv: 5, mpLv: 30, hpRegen: 1, mpRegen: 3,
    mult: { sword: 3, axe: 3, club: 3, dist: 3, shield: 2.2, ml: 1 },
    start: { weapon: 'rod0', body: 'robe0', feet: 'boots0' }, startSkills: { ml: 2 }
  }
};

const SLOTS = ['head', 'neck', 'body', 'weapon', 'shield', 'legs', 'ring', 'feet'];
const SLOT_NAMES = { head: 'Head', neck: 'Amulet', body: 'Armor', weapon: 'Weapon', shield: 'Shield', legs: 'Legs', ring: 'Ring', feet: 'Boots' };

// ===================== Items =====================
// Gear is generated in 11 tiers (0-10). Tier t is sold in the shop once zone t is unlocked; the last tier only drops.
// Tiers 0-6 are hand-written below; tiers 7-10 are extrapolated from the last two (see the loop after GEAR).
const TIER_METAL = [['#d8dce4', '#8a92a0'], ['#f0f4fa', '#a8b4c8'], ['#9ca0b0', '#50545e'], ['#a8c8ff', '#4060b0'], ['#a8f0b0', '#2a8a4a'], ['#ffb090', '#b03020'], ['#fff0a0', '#c89020'],
  ['#e0f8ff', '#6090c0'], ['#9a9ab0', '#2a2a40'], ['#ff7050', '#701008'], ['#d0a0ff', '#4a1080']];
const TIER_ARMOR = [['#a0703a', '#6b4423'], ['#8a6a4a', '#c0c0c0'], ['#c8ccd4', '#80848c'], ['#e0e4ec', '#9098a8'], ['#6080d0', '#2a3a80'], ['#d04030', '#601a10'], ['#f0c840', '#8a6010'],
  ['#c0e8ff', '#5080b0'], ['#505068', '#1a1a28'], ['#b02010', '#300804'], ['#8040c0', '#200840']];
const TIER_CLOTH = [['#6a5a90', '#3a2a60'], ['#4050c0', '#202870'], ['#2a7a8a', '#104050'], ['#8030a0', '#401060'], ['#30a060', '#105030'], ['#e06020', '#702010'], ['#202030', '#c0a0ff'],
  ['#a0d8ff', '#2060a0'], ['#303040', '#a0a0c0'], ['#801010', '#ff8040'], ['#100820', '#e080ff']];
const GEAR = {
  sword:  { slot: 'weapon', kind: 'sword', icon: 'sword', price: 80, atk: [11, 16, 22, 30, 40, 52, 66],
            names: ['Short Sword', 'Sabre', 'Broadsword', 'Knight Blade', 'Serpent Blade', 'Fire Sword', 'Runeblade'] },
  axe:    { slot: 'weapon', kind: 'axe', icon: 'axe', price: 80, atk: [11, 16, 22, 30, 40, 52, 66],
            names: ['Hand Axe', 'Hatchet', 'Battle Axe', 'Barbarian Axe', 'Crescent Axe', 'Dragon Axe', 'Titan Axe'] },
  club:   { slot: 'weapon', kind: 'club', icon: 'club', price: 80, atk: [11, 16, 22, 30, 40, 52, 66],
            names: ['Mace', 'Morning Star', 'War Hammer', 'Skull Crusher', 'Thunder Hammer', 'Magma Maul', 'Titan Hammer'] },
  bow:    { slot: 'weapon', kind: 'dist', icon: 'bow', price: 80, atk: [13, 18, 25, 34, 45, 58, 73], range: [4, 6, 6, 6, 6, 7, 7],
            names: ['Spear', 'Short Bow', 'Crossbow', 'Composite Bow', 'Elven Bow', 'Dragon Bow', 'Starfall Bow'] },
  wand:   { slot: 'weapon', kind: 'wand', icon: 'wand', price: 90, dmg: [10, 17, 26, 38, 52, 70, 92], colors: ['#c080ff', '#ff8040', '#80a0ff', '#ff5020', '#ffff60', '#ff3030', '#e0a0ff'],
            names: ['Spark Wand', 'Ember Wand', 'Storm Wand', 'Inferno Wand', 'Starstorm Wand', 'Dragonbreath Wand', 'Void Wand'] },
  rod:    { slot: 'weapon', kind: 'wand', icon: 'wand', price: 90, dmg: [10, 17, 26, 38, 52, 70, 92], colors: ['#80d8ff', '#80e060', '#a0f0ff', '#60c040', '#c0ffff', '#40ff90', '#a0ffd0'],
            names: ['Frost Rod', 'Moss Rod', 'Glacier Rod', 'Thorn Rod', 'Tempest Rod', 'Ancient Root Rod', 'Rod of Eternity'] },
  helmet: { slot: 'head', icon: 'helmet', price: 35, arm: [1, 2, 3, 4, 5, 6, 8],
            names: ['Leather Helmet', 'Chain Helmet', 'Iron Helmet', 'Steel Helmet', 'Crusader Helmet', 'Dragon Helm', 'Titan Helm'] },
  armor:  { slot: 'body', icon: 'armor', price: 60, arm: [3, 4, 6, 8, 10, 12, 15],
            names: ['Leather Armor', 'Studded Armor', 'Chain Armor', 'Plate Armor', 'Knight Armor', 'Dragon Scale Mail', 'Titan Plate'] },
  legs:   { slot: 'legs', icon: 'legs', price: 35, arm: [1, 2, 3, 4, 5, 6, 8],
            names: ['Leather Legs', 'Studded Legs', 'Chain Legs', 'Plate Legs', 'Knight Legs', 'Dragon Legs', 'Titan Legs'] },
  boots:  { slot: 'feet', icon: 'boots', price: 35, arm: [1, 1, 2, 3, 4, 5, 6],
            names: ['Leather Boots', 'Sturdy Boots', 'Iron Boots', 'Steel Boots', 'Guardian Boots', 'Dragon Boots', 'Titan Boots'] },
  shield: { slot: 'shield', icon: 'shield', price: 45, def: [8, 12, 16, 21, 26, 31, 37],
            names: ['Wooden Shield', 'Studded Shield', 'Brass Shield', 'Battle Shield', 'Tower Shield', 'Dragon Shield', 'Titan Shield'] },
  robe:   { slot: 'body', icon: 'armor', price: 70, arm: [1, 2, 3, 4, 5, 6, 7], mp: [10, 25, 50, 90, 150, 240, 380], cloth: true,
            names: ['Apprentice Robe', 'Mage Robe', 'Mystic Robe', 'Arcane Robe', 'Archmage Robe', 'Phoenix Robe', 'Void Robe'] },
  book:   { slot: 'shield', icon: 'book', price: 90, def: [3, 5, 7, 9, 11, 13, 15], mp: [15, 35, 70, 120, 200, 320, 500], cloth: true,
            names: ['Spellbook', 'Tome of Sparks', 'Grimoire', 'Codex of Storms', 'Book of Ages', 'Dragon Codex', 'Void Tome'] },
  amulet: { slot: 'neck', icon: 'amulet', price: 120, hp: [15, 35, 70, 130, 220, 350, 550], arm: [0, 1, 1, 2, 2, 3, 4],
            names: ['Bronze Amulet', 'Silver Amulet', 'Garnet Amulet', 'Sapphire Amulet', 'Emerald Amulet', 'Ruby Amulet', 'Starlight Amulet'] },
  ring:   { slot: 'ring', icon: 'ring', price: 150, hpR: [1, 2, 4, 7, 11, 16, 24],
            names: ['Copper Ring', 'Life Ring', 'Ring of Healing', 'Vital Ring', 'Ring of Renewal', 'Phoenix Ring', 'Eternal Ring'] },
};
// One gear tier per hunting ground (50). Tiers 7-10 extrapolate the hand-written growth; from tier 11 the growth
// eases toward BAL.gearLate per tier (same easing as the zones), and prices follow the zones' gold income.
const GEAR_TIERS = 50;
const TIER_PREFIX = ['Frostforged', 'Shadow', 'Infernal', 'Void', 'Mythril', 'Adamant', 'Starsteel', 'Duskwood', 'Bloodstone', 'Moonsilver', 'Sunforged', 'Stormcaller',
  'Obsidian', 'Wyrmbone', 'Phoenix', 'Eclipse', 'Titanite', 'Spectral', 'Glacial', 'Thunderous', 'Venomous', 'Celestial', 'Abyssal', 'Runic', 'Dragonlord',
  'Nightmare', 'Seraphic', 'Demonic', 'Primal', 'Arcane', 'Ethereal', 'Cosmic', 'Chaos', 'Astral', 'Infinite', 'Ascended', 'Divine', 'Eternal', 'Godforged',
  'Worldsplitter', 'Mythic', 'Legendary', 'Timeless'];
const GEAR_NOUN = { sword: 'Blade', axe: 'Axe', club: 'Hammer', bow: 'Bow', wand: 'Wand', rod: 'Rod', helmet: 'Helm', armor: 'Plate', legs: 'Legs', boots: 'Boots',
  shield: 'Shield', robe: 'Robe', book: 'Tome', amulet: 'Amulet', ring: 'Ring' };
const hsl = (h, s, l) => 'hsl(' + Math.round(h) % 360 + ',' + s + '%,' + l + '%)';
const goldRatio = t => { let r = 1; for (let z = 1; z <= t; z++) r *= zoneStep(z, 'gold'); return r; };
for (let t = TIER_METAL.length; t < GEAR_TIERS; t++) { // generated tier colours: a hue wheel, darker and richer at the top end
  const h = t * 47, l = 62 - (t % 3) * 6;
  TIER_METAL.push([hsl(h, 55, l + 15), hsl(h, 45, l - 22)]); TIER_ARMOR.push([hsl(h + 20, 45, l), hsl(h + 20, 50, l - 30)]); TIER_CLOTH.push([hsl(h + 180, 50, l - 5), hsl(h + 200, 55, l - 32)]);
}
for (const fam in GEAR) {
  const g = GEAR[fam];
  for (const k of ['atk', 'dmg', 'arm', 'def', 'mp', 'hp', 'hpR', 'range']) {
    const a = g[k]; if (!a) continue;
    while (a.length < GEAR_TIERS) {
      const n = a.length;
      if (k === 'range') { a.push(7); continue; }
      const r0 = Math.max(1.15, a[n - 1] / Math.max(1, a[n - 2]));
      const r = n <= 10 ? r0 : BAL.gearLate + (Math.max(1.15, a[10] / Math.max(1, a[9])) - BAL.gearLate) * Math.exp(-(n - 10) / BAL.zoneTaper);
      a.push(Math.max(a[n - 1] + 1, Math.round(a[n - 1] * r)));
    }
  }
  if (g.colors) { g.colors.push('#a0f0ff', '#a080c0', '#ff4010', '#d060ff'); for (let t = g.colors.length; t < GEAR_TIERS; t++) g.colors.push(hsl(t * 47 + (fam === 'rod' ? 120 : 0), 90, 65)); }
  while (g.names.length < GEAR_TIERS) g.names.push(TIER_PREFIX[g.names.length - 7] + ' ' + GEAR_NOUN[fam]);
}
const gearPrice = (base, t) => Math.round(base * (t <= 10 ? Math.pow(BAL.gearPrice, t) : Math.pow(BAL.gearPrice, 10) * Math.pow(goldRatio(t) / goldRatio(10), 1.04)));
const ITEMS = {};
// Item rarity for dropped gear: stats of the shop item 'ahead' tiers further on, chance per gear drop (bosses x3), sell value x val.
const RARITY = [
  { key: 'u', name: 'Uncommon', ahead: 0.5, ch: 0.18, val: 1.5, color: '#60d060' },
  { key: 'r', name: 'Rare', ahead: 1, ch: 0.07, val: 2.5, color: '#4090ff' },
  { key: 'e', name: 'Epic', ahead: 2, ch: 0.02, val: 5, color: '#b060ff' },
  { key: 'l', name: 'Legendary', ahead: 3, ch: 0.005, val: 10, color: '#ff9020' },
];
for (const fam in GEAR) {
  const g = GEAR[fam];
  for (let t = 0; t < GEAR_TIERS; t++) {
    const it = { name: g.names[t], fam, tier: t, slot: g.slot, price: t < GEAR_TIERS - 1 ? gearPrice(g.price, t) : 0 };
    it.value = Math.round(gearPrice(g.price, t) * 0.3);
    if (g.kind) it.kind = g.kind;
    if (g.atk) it.atk = g.atk[t];
    if (g.dmg) { it.dmg = [Math.round(g.dmg[t] * 0.75), Math.round(g.dmg[t] * 1.25)]; it.range = 5; it.color = g.colors[t]; }
    if (g.range) { it.range = g.range[t]; if (t > 0) it.twoHand = true; }
    if (g.arm) it.arm = g.arm[t];
    if (g.def) it.def = g.def[t];
    if (g.mp) it.mp = g.mp[t];
    if (g.hp) it.hp = g.hp[t];
    if (g.hpR) { it.hpR = g.hpR[t]; it.mpR = g.hpR[t]; }
    const m = TIER_METAL[t], a = g.cloth ? TIER_CLOTH[t] : TIER_ARMOR[t];
    let icon;
    if (fam === 'wand' || fam === 'rod') icon = [g.icon, { h: t > 3 ? '#3a2a4a' : '#5a3a2a', G: g.colors[t], g: '#ffffff' }];
    else if (fam === 'bow') icon = [t === 0 ? 'spear' : 'bow', { w: m[0], W: m[1], h: t >= 5 ? '#7a2010' : '#8b5a2b', H: '#3e2512', t: '#e8e0c8', g: '#c9a040', G: '#7a5a20' }];
    else if (g.slot === 'weapon') icon = [g.icon, { w: m[0], W: m[1], g: '#c9a040', G: '#7a5a20', h: '#6b4423', H: '#3e2512' }];
    else if (fam === 'shield') icon = ['shield', { s: a[1], S: a[0], c: m[0] }];
    else if (fam === 'book') icon = ['book', { b: a[0], B: a[1], p: '#f0e8d0', g: '#e0c060' }];
    else if (fam === 'amulet') icon = ['amulet', { c: '#c0a070', g: m[1], G: ['#e09040', '#d0d8e0', '#e03050', '#4060ff', '#30d060', '#ff3030', '#fff080'][t] || hsl(t * 47, 85, 60) }];
    else if (fam === 'ring') icon = ['ring', { r: '#d0b040', G: ['#c08040', '#40e060', '#60ff60', '#ff6080', '#40ffc0', '#ff8020', '#ffffff'][t] || hsl(t * 47 + 90, 85, 60), g: '#ffffff' }];
    else icon = [g.icon, { a: a[0], A: a[1] }];
    it.icon = icon;
    ITEMS[fam + t] = it;
  }
}
// Dropped copies can roll a rarity with better stats than the shop version (ids like robe12_l).
// Drops are rare and split between 4 players, so a rarity item should last: its stats match the shop item
// R.ahead tiers further on (uncommon half a hunting ground, rare 1, epic 2, legendary 3), interpolated between tiers
// and extrapolated past the last tier. Every family gets a small fixed twist (famTwist, -2%..+4%) for variety;
// whole-number stats round up so every rarity is at least +1 over the shop item (regen: +0.1, one decimal).
const famTwist = fam => { let h = 7; for (const c of fam) h = (h * 31 + c.charCodeAt(0)) % 997; return 0.98 + (h % 7) / 100; };
function gearAhead(fam, t, ahead, get) {
  const at = i => i < GEAR_TIERS ? get(ITEMS[fam + i]) : get(ITEMS[fam + (GEAR_TIERS - 1)]) * Math.pow(get(ITEMS[fam + (GEAR_TIERS - 1)]) / Math.max(1, get(ITEMS[fam + (GEAR_TIERS - 2)])), i - GEAR_TIERS + 1);
  const x = t + ahead, lo = Math.floor(x), f = x - lo, a = at(lo), b = at(lo + 1);
  return f && a > 0 && b > 0 ? a * Math.pow(b / a, f) : a; // geometric between tiers
}
for (const fam in GEAR) {
  const tw = famTwist(fam);
  for (let t = 0; t < GEAR_TIERS; t++) {
    const it = ITEMS[fam + t];
    for (const R of RARITY) {
      const v = Object.assign({}, it, { name: R.name + ' ' + it.name, rarity: R.key, base: fam + t, price: 0, value: Math.round(it.value * R.val) });
      // regen stats under 100 keep one decimal (e.g. +2.4 mana regen); everything else is whole numbers
      const up = (x, get, dec) => dec && x < 100 ? Math.max(Math.round(x * 10 + 1) / 10, Math.round(gearAhead(fam, t, R.ahead, get) * tw * 10) / 10)
        : Math.max(x + 1, Math.ceil(gearAhead(fam, t, R.ahead, get) * tw));
      for (const k of ['atk', 'arm', 'def', 'hp', 'mp', 'hpR', 'mpR']) if (it[k]) v[k] = up(it[k], o => o[k] || 0, k === 'hpR' || k === 'mpR');
      if (it.dmg) v.dmg = it.dmg.map((x, i) => up(x, o => o.dmg[i]));
      ITEMS[fam + t + '_' + R.key] = v;
    }
  }
}
// Rare+ spellbooks add magic level: a share of the magic level a caster typically has at that tier (TIER_LV ~ level
// at the first clear of each hunting ground in the simulator; mages' magic level runs about equal to their level).
const TIER_LV = [6, 11, 14, 27, 43, 70, 104, 175, 331, 567, 632];
const tierLevel = t => t < TIER_LV.length - 1 ? TIER_LV[Math.floor(t)] + (TIER_LV[Math.ceil(t)] - TIER_LV[Math.floor(t)]) * (t % 1) : 632 + (t - 10) * 42;
const BOOK_ML = { r: 0.03, e: 0.05, l: 0.08 };
for (let t = 0; t < GEAR_TIERS; t++) for (const R of RARITY) if (BOOK_ML[R.key]) ITEMS['book' + t + '_' + R.key].ml = Math.max(1, Math.round(tierLevel(t) * BOOK_ML[R.key]));
// unique boss drops
Object.assign(ITEMS, {
  gorehorn_helm:  { name: "Gorehorn's Helm", slot: 'head', arm: 4, hp: 50, value: 400, rare: true, icon: ['helmet', { a: '#b04030', A: '#601a10' }] },
  vermin_ring:    { name: "Rat King's Ring", slot: 'ring', spd: 0.4, hpR: 4, mpR: 4, value: 1200, rare: true, icon: ['ring', { r: '#a08040', G: '#a0a0a0', g: '#fff' }] },
  warlord_amulet: { name: "Warlord's Amulet", slot: 'neck', hp: 180, dmg: 0.1, value: 3500, rare: true, icon: ['amulet', { c: '#606060', g: '#401010', G: '#ff2020' }] },
  hydra_scale:    { name: 'Hydra Scale Armor', slot: 'body', arm: 11, hp: 250, poisonImmune: true, value: 9000, rare: true, icon: ['armor', { a: '#40a060', A: '#104020' }] },
  pharaoh_ankh:   { name: "Pharaoh's Ankh", slot: 'neck', mp: 500, hp: 200, dmg: 0.12, value: 25000, rare: true, icon: ['amulet', { c: '#e0c060', g: '#806010', G: '#40e0ff' }] },
  ashwing_crown:  { name: "Ashwing's Crown", slot: 'head', arm: 9, hp: 500, mp: 500, dmg: 0.15, value: 70000, rare: true, icon: ['helmet', { a: '#ffd040', A: '#a03010' }] },
  swift_boots:    { name: 'Swift Boots', slot: 'feet', arm: 2, spd: 0.4, value: 600, rare: true, icon: ['boots', { a: '#60c0e0', A: '#205070' }] },
  rimefang_mantle:{ name: "Rimefang's Mantle", slot: 'body', arm: 21, hp: 900, mp: 600, value: 200000, rare: true, icon: ['armor', { a: '#e0f8ff', A: '#4080c0' }] },
  nightfall_ring: { name: 'Nightfall Ring', slot: 'ring', spd: 0.3, hpR: 45, mpR: 45, dmg: 0.1, value: 500000, rare: true, icon: ['ring', { r: '#303040', G: '#c080ff', g: '#fff' }] },
  hellheart:      { name: 'Hellheart Amulet', slot: 'neck', hp: 2200, mp: 1200, dmg: 0.2, value: 1300000, rare: true, icon: ['amulet', { c: '#401010', g: '#200404', G: '#ff3000' }] },
  hunger_eye:     { name: 'Eye of the Hunger', slot: 'ring', hpR: 110, mpR: 110, dmg: 0.25, spd: 0.3, value: 3500000, rare: true, icon: ['ring', { r: '#200840', G: '#ff60ff', g: '#fff' }] },
  // ---- quest rewards (one-time, see QUESTS)
  katana:         { name: 'Katana', slot: 'weapon', kind: 'sword', atk: 20, aspd: 0.75, value: 900, rare: true, quest: true, icon: ['sword', { w: '#f4f8ff', W: '#9098b0', g: '#202020', G: '#c02020', h: '#202020', H: '#101010' }] },
  magic_plate:    { name: 'Magic Plate Armor', slot: 'body', arm: 13, hp: 120, value: 6000, rare: true, quest: true, icon: ['armor', { a: '#ffe070', A: '#a87010' }] },
  demon_helmet:   { name: 'Demon Helmet', slot: 'head', arm: 9, hp: 200, value: 15000, rare: true, quest: true, icon: ['helmet', { a: '#902018', A: '#300806' }] },
  annihilator:    { name: 'Annihilator', slot: 'weapon', kind: 'axe', atk: 78, twoHand: true, value: 40000, rare: true, quest: true, icon: ['axe', { w: '#ffd0a0', W: '#a03010', h: '#301008', H: '#100404' }] },
  annihilation_blade: { name: 'Annihilation Blade', slot: 'weapon', kind: 'sword', atk: 78, twoHand: true, value: 40000, rare: true, quest: true, icon: ['sword', { w: '#ffd0a0', W: '#a03010', g: '#301008', G: '#ff3010', h: '#301008', H: '#100404' }] },
  annihilation_maul:  { name: 'Annihilation Maul', slot: 'weapon', kind: 'club', atk: 78, twoHand: true, value: 40000, rare: true, quest: true, icon: ['club', { w: '#ffd0a0', W: '#a03010', h: '#301008', H: '#100404' }] },
  doom_bow:       { name: 'Doomstring Bow', slot: 'weapon', kind: 'dist', atk: 80, range: 7, twoHand: true, value: 40000, rare: true, quest: true, icon: ['bow', { h: '#701010', H: '#200404', t: '#ff8040' }] },
  hellfire_wand:  { name: 'Hellfire Wand', slot: 'weapon', kind: 'wand', dmg: [75, 125], range: 5, color: '#ff3010', value: 40000, rare: true, quest: true, icon: ['wand', { h: '#2a0a0a', G: '#ff3010', g: '#ffe080' }] },
  hellfire_rod:   { name: 'Rod of the Abyss', slot: 'weapon', kind: 'wand', dmg: [75, 125], range: 5, color: '#60ffb0', value: 40000, rare: true, quest: true, icon: ['wand', { h: '#0a2a1a', G: '#40ff90', g: '#e0fff0' }] },
  health_potion:  { name: 'Health Potion', use: 'hp', value: 12, price: 40, icon: ['potion', { c: '#8a6a4a', g: '#d0d8e0', L: '#d02020', l: '#ff8080' }] },
  mana_potion:    { name: 'Mana Potion', use: 'mp', value: 12, price: 40, icon: ['potion', { c: '#8a6a4a', g: '#d0d8e0', L: '#2040d0', l: '#80a0ff' }] },
});
// old save item ids -> new ids
const MIGRATE_ITEMS = { dagger: 'sword0', short_sword: 'sword0', sabre: 'sword1', longsword: 'sword2', runeblade: 'sword3', hand_axe: 'axe0', hatchet: 'axe1',
  battle_axe: 'axe2', gorehorn_axe: 'axe3', club: 'club0', mace: 'club0', morning_star: 'club1', spear: 'bow0', short_bow: 'bow1', crossbow: 'bow2',
  spark_wand: 'wand0', frost_rod: 'rod0', ember_wand: 'wand1', moss_rod: 'rod1', leather_helmet: 'helmet0', chain_helmet: 'helmet1', iron_helmet: 'helmet2',
  horned_helm: 'gorehorn_helm', leather_armor: 'armor0', studded_armor: 'armor1', chain_armor: 'armor2', scale_armor: 'armor3', mage_robe: 'robe1',
  leather_legs: 'legs0', studded_legs: 'legs1', chain_legs: 'legs2', leather_boots: 'boots0', wooden_shield: 'shield0', studded_shield: 'shield1',
  brass_shield: 'shield2', tome: 'book0', bronze_amulet: 'amulet0', garnet_amulet: 'amulet2', life_ring: 'ring1', swift_ring: 'ring2' };

// ===================== Runes =====================
// Consumables bought with party gold and kept in the shared bag. Any class can use a rune once it has the magic
// level (and level) for it; a few are class-only. Using any rune puts the user on a shared rune cooldown
// (RUNE_EXHAUST), so runes add burst and utility on top of spells instead of replacing them. Rune power uses the
// same formula as spells (spellPow) but never levels up; instead the temple's runes get stronger (BAL.runePow) and
// pricier (BAL.runePrice, runePrice in host.js) with every hunting ground you open. Runes can't be sold back.
//   kind: target (monster) | area (tiles around a point) | field (burning tiles) | wall (blocks a tile) | heal (ally or self) | para (slows a monster)
const RUNE_EXHAUST = 2;
const RUNE_RANGE = 7;
const RUNES = {
  r_hmm:   { name: 'Heavy Missile Rune', ml: 1, lvl: 1, kind: 'target', pow: 'magic', mul: [0.9, 1.5], color: '#ffa040', price: 6, sym: 'arrow', desc: 'Hits one monster.' },
  r_ih:    { name: 'Intense Healing Rune', ml: 1, lvl: 1, kind: 'heal', pow: 'rheal', base: [20, 35], mul: [1.2, 1.8], color: '#60ff60', price: 8, sym: 'cross', desc: 'Heals your selected ally (right-click them) or yourself.' },
  r_ff:    { name: 'Fire Field Rune', ml: 1, lvl: 1, kind: 'field', r: 0, dur: 8, pow: 'magic', mul: [0.3, 0.5], color: '#ff7020', price: 5, sym: 'flame', desc: 'One burning tile for 8s; burns monsters on it every second.' },
  r_gfb:   { name: 'Great Fireball Rune', ml: 4, lvl: 8, kind: 'area', r: 1, pow: 'magic', mul: [0.7, 1.2], color: '#ff5010', price: 12, sym: 'ball', desc: 'Fire blast on a 3×3 area.' },
  r_fb:    { name: 'Fire Bomb Rune', ml: 5, lvl: 10, kind: 'field', r: 1, dur: 8, pow: 'magic', mul: [0.3, 0.5], color: '#ff7020', price: 15, sym: 'flame', desc: '3×3 burning tiles for 8s.' },
  r_explo: { name: 'Explosion Rune', ml: 6, lvl: 12, kind: 'area', r: 1, cross: true, phys: true, pow: 'magic', mul: [1.0, 1.6], color: '#ff2020', price: 14, sym: 'star', desc: 'Physical blast in a + shape (armor reduces it).' },
  r_holy:  { name: 'Holy Missile Rune', ml: 6, lvl: 15, vocs: ['paladin'], kind: 'target', pow: 'holy', mul: [1.3, 2.1], color: '#fff080', price: 18, sym: 'arrow', desc: 'Paladins only. A strong holy bolt.' },
  r_uh:    { name: 'Ultimate Healing Rune', ml: 8, lvl: 18, kind: 'heal', pow: 'rheal', base: [60, 90], mul: [2.8, 4.0], color: '#40ff80', price: 25, sym: 'cross', desc: 'A big heal on your selected ally or yourself.' },
  r_mw:    { name: 'Magic Wall Rune', ml: 9, lvl: 20, kind: 'wall', dur: 10, color: '#a0c0ff', price: 40, sym: 'wall', desc: 'Raises an unpassable wall on one tile for 10s. Not on gates.' },
  r_frost: { name: 'Frost Storm Rune', ml: 12, lvl: 28, kind: 'area', r: 2, pow: 'magic', mul: [0.6, 1.0], slow: 3, color: '#a0e0ff', price: 30, sym: 'ball', desc: 'Ice storm on a 5×5 area that slows monsters for 3s.' },
  r_para:  { name: 'Paralyze Rune', ml: 14, lvl: 30, vocs: ['druid'], kind: 'para', dur: 6, mana: 120, color: '#e0e0ff', price: 60, sym: 'wall', desc: 'Druids only (120 mana). The monster barely moves for 6s (2s on bosses).' },
  r_sd:    { name: 'Sudden Death Rune', ml: 15, lvl: 45, kind: 'target', pow: 'magic', mul: [2.0, 3.2], color: '#e0e0e0', price: 45, sym: 'skull', desc: 'Massive damage to one monster.' },
};
for (const id in RUNES) {
  const r = RUNES[id];
  ITEMS[id] = { name: r.name, rune: true, price: r.price, value: 0, icon: ['rune', { s: '#8a8070', S: '#4a4438', c: r.color }], sym: r.sym };
}
const runeAllowed = (id, voc) => !RUNES[id].vocs || RUNES[id].vocs.includes(voc);
// rune power / price by hunting grounds opened - 1. Past zone 9 they follow monster HP (power) and gold income (price).
const statRatio = (k, a, b) => { let r = 1; for (let z = a + 1; z <= b; z++) r *= zoneStep(z, k); return r; };
function runeMul(t) { return t <= 9 ? 1 + BAL.runePow * t : (1 + BAL.runePow * 9) * Math.pow(statRatio('hp', 9, t), 0.6); }
function runeCost(t) { return t <= 9 ? Math.pow(BAL.runePrice, t) : Math.pow(BAL.runePrice, 9) * Math.pow(statRatio('gold', 9, t), 0.9); }
function runeRange(id, C, tier) { // tier: hunting grounds opened - 1
  const r = RUNES[id]; if (!r.mul) return null;
  const pw = spellPow(C, r.pow), k = cstats(C).dmgMul * runeMul(tier || 0) * (r.kind === 'heal' ? 1 : lateMul(C)), b = r.base || [0, 0];
  return [Math.round((b[0] + r.mul[0] * pw) * k), Math.round((b[1] + r.mul[1] * pw) * k)];
}

// bag tabs (UI.bagTabs)
const ITEM_CATS = { all: 'All', weapon: 'Weapons', armor: 'Armor', jewel: 'Rings & amulets', supply: 'Potions & runes', loot: 'Loot' };
function itemCat(it) { return it.junk ? 'loot' : it.rune || it.use || !it.slot ? 'supply' : it.slot === 'weapon' ? 'weapon' : it.slot === 'neck' || it.slot === 'ring' ? 'jewel' : 'armor'; }
function itemDesc(it) {
  const p = [];
  if (it.rune) { const r = RUNES[it.id]; return r.desc + ' Needs magic level ' + r.ml + (r.lvl > 1 ? ', level ' + r.lvl : '') + (r.vocs ? ', ' + r.vocs.map(v => VOCS[v].name).join('/') : '') + '.'; }
  if (it.rarity) p.push(RARITY.find(R => R.key === it.rarity).name);
  else if (it.quest) p.push('Unique quest reward (always the same item, not a random rarity)');
  else if (it.rare) p.push('Unique boss drop');
  if (it.tier != null) p.push('tier ' + it.tier);
  if (it.atk) p.push('Atk ' + it.atk);
  if (Array.isArray(it.dmg)) p.push('Dmg ' + it.dmg[0] + '-' + it.dmg[1]);
  if (it.range) p.push('Range ' + it.range);
  if (it.twoHand) p.push('two-handed');
  if (it.aspd) p.push(Math.round((1 / it.aspd - 1) * 100) + '% faster attacks');
  if (it.kind) p.push({ sword: 'sword', axe: 'axe', club: 'club', dist: 'distance', wand: 'magic' }[it.kind]);
  if (it.def) p.push('Def ' + it.def);
  if (it.arm) p.push('Arm ' + it.arm);
  if (it.hp) p.push('+' + it.hp + ' HP');
  if (it.mp) p.push('+' + it.mp + ' Mana');
  if (it.ml) p.push('+' + it.ml + ' Magic Level');
  if (it.dmg && !Array.isArray(it.dmg)) p.push('+' + Math.round(it.dmg * 100) + '% damage');
  if (it.spd) p.push('+' + Math.round(it.spd * 100 / 3) + '% speed');
  if (it.hpR) p.push('regen +' + it.hpR + ' HP/MP');
  if (it.poisonImmune) p.push('poison immunity');
  if (it.use === 'hp') p.push('restores 60 + 5×level health');
  if (it.use === 'mp') p.push('restores 50 + 4×level mana');
  if (it.junk) p.push('creature product — sell it');
  return p.join(', ');
}

// ===================== Spells =====================
const SPELLS = {
  mend:      { name: 'Mend', words: 'Mend!', vocs: 'all', lvl: 1, mana: 20, cd: 1.5, price: 0, kind: 'heal', pow: 'magic', base: [10, 16], mul: [2, 3.2], color: '#7fd8ff', desc: 'Heals yourself and cures poison.' },
  swift:     { name: 'Swiftness', words: 'Swift Feet!', vocs: 'all', lvl: 5, mana: 40, cd: 15, price: 300, kind: 'buff', buff: 'haste', dur: 8, durLv: 2, color: '#ffffff', desc: '+40% movement speed for 8s (+2s per spell level).' },
  // knight
  crush:     { name: 'Crushing Blow', words: 'Crush!', vocs: ['knight'], lvl: 2, mana: 15, cd: 2, price: 150, kind: 'target', range: 1, pow: 'melee', mul: [1.4, 2.1], phys: true, color: '#ff5050', desc: 'A brutal strike on your adjacent target.' },
  challenge: { name: 'Challenge', words: 'Face me!', vocs: ['knight'], lvl: 4, mana: 30, cd: 8, price: 300, kind: 'taunt', r: 3, rGrow: true, color: '#ffb040', desc: 'Forces every monster within 3 sqm (4 at spell level 5, 5 at level 10) to attack you, and keeps them on you for 3s while they can reach you.' },
  whirl:     { name: 'Whirlwind', words: 'Whirlwind!', vocs: ['knight'], lvl: 6, mana: 40, cd: 6, price: 600, kind: 'aoeSelf', r: 1, pow: 'melee', mul: [1.0, 1.6], phys: true, color: '#ff7060', desc: 'Hits every monster next to you.' },
  ironskin:  { name: 'Iron Skin', words: 'Iron Skin!', vocs: ['knight'], lvl: 10, mana: 60, cd: 20, price: 1200, kind: 'buff', buff: 'guard', dur: 6, durLv: 1, color: '#c0c8d8', desc: 'Take 40% less damage for 6s (+1s per spell level).' },
  berserk:   { name: 'Berserk', words: 'Berserk!', vocs: ['knight'], lvl: 20, mana: 90, cd: 5, price: 6000, kind: 'aoeSelf', r: 1, pow: 'melee', mul: [1.8, 2.8], phys: true, color: '#ff3020', desc: 'A furious spin that devastates everything next to you.' },
  annihilate:{ name: 'Annihilation', words: 'Annihilate!', vocs: ['knight'], lvl: 35, mana: 120, cd: 6, price: 30000, kind: 'target', range: 1, pow: 'melee', mul: [3.0, 4.5], phys: true, color: '#ff0040', desc: 'Obliterates a single adjacent target.' },
  guardian:  { name: "Guardian's Oath", words: 'I shall protect you!', vocs: ['knight'], lvl: 25, mana: 80, cd: 18, price: 9000, kind: 'allyBuff', buff: 'guard', range: 4, dur: 5, durLv: 0.5, color: '#d0e0ff', desc: 'Your selected ally (right-click them) takes 40% less damage for 5s (+0.5s per spell level). Without one: the most wounded friend.' },
  groundslam:{ name: 'Earthshatter', words: 'Earthshatter!', vocs: ['knight'], lvl: 60, mana: 150, cd: 7, price: 150000, kind: 'aoeSelf', r: 2, pow: 'melee', mul: [1.7, 2.7], phys: true, slow: 2, color: '#c09060', desc: 'Smashes the ground: hits and slows everything within 2 sqm.' },
  warcry:    { name: 'Battle Cry', words: 'Come and face me!', vocs: ['knight'], lvl: 150, mana: 200, cd: 16, price: 3000000, kind: 'taunt', r: 7, rangedOnly: true, max: 3, color: '#ffd060', desc: 'Pulls the 3 closest ranged monsters within 7 sqm onto you (4 at spell level 5, 5 at level 10), so they stop shooting your friends.' },
  executioner:{ name: "Executioner's Strike", words: 'Execute!', vocs: ['knight'], lvl: 95, mana: 220, cd: 7, price: 900000, kind: 'target', range: 1, pow: 'melee', mul: [5.0, 7.5], phys: true, color: '#ff2060', desc: 'A finishing blow on one adjacent monster.' },
  // paladin
  holyshot:  { name: 'Holy Shot', words: 'Holy Shot!', vocs: ['paladin'], lvl: 2, mana: 20, cd: 2, price: 150, kind: 'target', range: 6, pow: 'dist', mul: [1.4, 2.2], color: '#fff080', desc: 'Fires a blessed bolt at your target.' },
  blessed:   { name: 'Blessed Touch', words: 'Bless!', vocs: ['paladin'], lvl: 5, mana: 50, cd: 4, price: 400, kind: 'healAlly', range: 6, pow: 'holy', base: [15, 25], mul: [2, 3], color: '#fff080', desc: 'Heals the most wounded party member within 6 sqm.' },
  arrowrain: { name: 'Arrow Rain', words: 'Arrow Rain!', vocs: ['paladin'], lvl: 7, mana: 60, cd: 8, price: 700, kind: 'aoeTarget', range: 6, r: 2, pow: 'dist', mul: [0.9, 1.5], phys: true, color: '#e0d0a0', desc: 'Showers arrows on everything within 2 sqm of your target.' },
  caldera:   { name: 'Divine Caldera', words: 'Caldera!', vocs: ['paladin'], lvl: 20, mana: 110, cd: 6, price: 6000, kind: 'aoeSelf', r: 2, pow: 'holy', mul: [1.4, 2.2], color: '#fff6b0', desc: 'Holy fire bursts around you (2 sqm).' },
  etherspear:{ name: 'Ethereal Spear', words: 'Ethereal Spear!', vocs: ['paladin'], lvl: 30, mana: 90, cd: 3, price: 20000, kind: 'target', range: 7, pow: 'dist', mul: [2.6, 3.8], color: '#d0f0ff', desc: 'A spear of light that pierces your target.' },
  salvation: { name: 'Salvation', words: 'Salvation!', vocs: ['paladin'], lvl: 40, mana: 200, cd: 8, price: 45000, kind: 'massHeal', r: 4, pow: 'holy', base: [30, 50], mul: [2.2, 3.2], color: '#fffad0', desc: 'Heals every party member within 4 sqm.' },
  aegis:     { name: 'Holy Aegis', words: 'Aegis!', vocs: ['paladin'], lvl: 25, mana: 90, cd: 10, price: 9000, kind: 'shieldAlly', range: 6, pow: 'holy', base: [25, 35], mul: [2.6, 3.6], color: '#fff0a0', desc: 'Your selected ally gets a shield that absorbs damage for 8s. Without one: the most wounded friend.' },
  divinestorm:{ name: 'Divine Storm', words: 'Divine Storm!', vocs: ['paladin'], lvl: 60, mana: 190, cd: 8, price: 150000, kind: 'aoeTarget', range: 6, r: 3, pow: 'holy', mul: [1.5, 2.4], color: '#fffbe0', desc: 'Holy light rains on everything within 3 sqm of your target.' },
  starfall:  { name: 'Starfall Shot', words: 'Starfall!', vocs: ['paladin'], lvl: 95, mana: 170, cd: 4, price: 900000, kind: 'target', range: 7, pow: 'dist', mul: [5.0, 7.5], color: '#c0e0ff', desc: 'A falling star strikes your target.' },
  // sorcerer
  firebolt:  { name: 'Fire Bolt', words: 'Fire Bolt!', vocs: ['sorcerer'], lvl: 2, mana: 20, cd: 2, price: 150, kind: 'target', range: 6, pow: 'magic', mul: [1.6, 2.6], color: '#ff8030', desc: 'Hurls a bolt of fire at your target.' },
  arc:       { name: 'Arc Lightning', words: 'Arc!', vocs: ['sorcerer'], lvl: 5, mana: 35, cd: 4, price: 450, kind: 'chain', range: 6, jumps: 2, pow: 'magic', mul: [1.2, 2.0], color: '#c080ff', desc: 'Lightning that jumps to 2 more monsters (+1 jump at spell level 3 and 6).' },
  manaward:  { name: 'Mana Ward', words: 'Ward!', vocs: ['sorcerer', 'druid'], lvl: 6, mana: 30, cd: 30, price: 600, kind: 'buff', buff: 'ward', dur: 12, durLv: 2, color: '#6080ff', desc: 'Damage drains mana before health for 12s (+2s per spell level).' },
  inferno:   { name: 'Inferno', words: 'Inferno!', vocs: ['sorcerer'], lvl: 8, mana: 70, cd: 8, price: 900, kind: 'aoeSelf', r: 2, pow: 'magic', mul: [1.3, 2.2], color: '#ff6020', desc: 'Engulfs everything within 2 sqm in flames.' },
  meteor:    { name: 'Meteor', words: 'Meteor!', vocs: ['sorcerer'], lvl: 18, mana: 110, cd: 5, price: 5000, kind: 'aoeTarget', range: 6, r: 2, pow: 'magic', mul: [1.6, 2.6], color: '#ff4010', desc: 'Calls a meteor onto your target (2 sqm blast).' },
  thunder:   { name: 'Thunderstorm', words: 'Thunderstorm!', vocs: ['sorcerer'], lvl: 30, mana: 180, cd: 8, price: 20000, kind: 'aoeSelf', r: 3, pow: 'magic', mul: [1.5, 2.5], color: '#a0a0ff', desc: 'Lightning strikes everything within 3 sqm.' },
  skyrage:   { name: 'Rage of the Skies', words: 'Rage of the Skies!', vocs: ['sorcerer'], lvl: 45, mana: 320, cd: 12, price: 60000, kind: 'aoeSelf', r: 4, pow: 'magic', mul: [2.2, 3.4], color: '#e0c0ff', desc: 'The sky itself tears apart everything within 4 sqm.' },
  empower:   { name: 'Arcane Empowerment', words: 'Empower!', vocs: ['sorcerer'], lvl: 25, mana: 100, cd: 20, price: 9000, kind: 'allyBuff', buff: 'power', range: 6, dur: 8, durLv: 1, color: '#c080ff', desc: 'Your selected ally deals 25% more damage for 8s (+1s per spell level). Without one: yourself.' },
  hellstorm: { name: 'Hellstorm', words: 'Hellstorm!', vocs: ['sorcerer'], lvl: 60, mana: 230, cd: 7, price: 150000, kind: 'aoeTarget', range: 6, r: 3, pow: 'magic', mul: [1.7, 2.7], color: '#ff3000', desc: 'Fire falls on everything within 3 sqm of your target.' },
  cataclysm: { name: 'Cataclysm', words: 'Cataclysm!', vocs: ['sorcerer'], lvl: 95, mana: 520, cd: 14, price: 900000, kind: 'aoeSelf', r: 5, pow: 'magic', mul: [2.6, 4.0], color: '#ff80ff', desc: 'Unmakes everything within 5 sqm.' },
  // druid
  iceshard:  { name: 'Ice Shard', words: 'Ice Shard!', vocs: ['druid'], lvl: 2, mana: 20, cd: 2, price: 150, kind: 'target', range: 6, pow: 'magic', mul: [1.5, 2.4], color: '#80e0ff', desc: 'Launches a shard of ice at your target.' },
  soothe:    { name: 'Soothing Light', words: 'Soothe!', vocs: ['druid'], lvl: 3, mana: 40, cd: 3, price: 250, kind: 'healAlly', range: 7, pow: 'magic', base: [15, 25], mul: [2.4, 3.6], color: '#a0ffa0', desc: 'Heals the most wounded party member within 7 sqm and cures poison.' },
  quake:     { name: 'Earthquake', words: 'Quake!', vocs: ['druid'], lvl: 6, mana: 60, cd: 8, price: 700, kind: 'aoeSelf', r: 2, pow: 'magic', mul: [1.1, 1.9], slow: 3, color: '#b09060', desc: 'Damages and slows everything within 2 sqm for 3s.' },
  grove:     { name: 'Grove Blessing', words: 'Grove!', vocs: ['druid'], lvl: 8, mana: 90, cd: 6, price: 900, kind: 'massHeal', r: 4, pow: 'magic', base: [10, 20], mul: [1.8, 2.8], color: '#80ff80', desc: 'Heals every party member within 4 sqm.' },
  avalanche: { name: 'Avalanche', words: 'Avalanche!', vocs: ['druid'], lvl: 18, mana: 110, cd: 5, price: 5000, kind: 'aoeTarget', range: 6, r: 2, pow: 'magic', mul: [1.5, 2.5], color: '#c0f0ff', desc: 'Buries your target and everything around it in ice.' },
  terrawave: { name: 'Terra Wave', words: 'Terra Wave!', vocs: ['druid'], lvl: 30, mana: 180, cd: 8, price: 20000, kind: 'aoeSelf', r: 3, pow: 'magic', mul: [1.4, 2.4], slow: 3, color: '#90c060', desc: 'The earth erupts in 3 sqm, slowing survivors.' },
  wrath:     { name: 'Wrath of Nature', words: 'Wrath of Nature!', vocs: ['druid'], lvl: 45, mana: 320, cd: 12, price: 60000, kind: 'aoeSelf', r: 4, pow: 'magic', mul: [2.1, 3.3], color: '#60ff60', desc: 'Nature crushes everything within 4 sqm.' },
  regrowth:  { name: 'Regrowth', words: 'Regrow!', vocs: ['druid'], lvl: 15, mana: 60, cd: 6, price: 2500, kind: 'hotAlly', range: 7, pow: 'magic', base: [30, 45], mul: [3.0, 4.2], color: '#b0ff60', desc: 'Your selected ally heals this much over 6s. Without one: the most wounded friend.' },
  lifebloom: { name: 'Lifebloom', words: 'Lifebloom!', vocs: ['druid'], lvl: 60, mana: 260, cd: 8, price: 150000, kind: 'massHeal', r: 5, pow: 'magic', base: [60, 90], mul: [2.6, 3.8], cure: true, color: '#a0ffc0', desc: 'Heals and cures every party member within 5 sqm.' },
  winter:    { name: 'Eternal Winter', words: 'Eternal Winter!', vocs: ['druid'], lvl: 95, mana: 520, cd: 14, price: 900000, kind: 'aoeSelf', r: 5, pow: 'magic', mul: [2.4, 3.8], slow: 3, color: '#d0f8ff', desc: 'A blizzard hits and slows everything within 5 sqm.' },
  // ---- late-game spells (levels 300, 700, 1200): bigger, slower versions of each role, so the whole level range keeps unlocking things
  bladestorm:  { name: 'Blade Storm', words: 'Blade Storm!', vocs: ['knight'], lvl: 300, mana: 260, cd: 20, price: 15000000, kind: 'aoeSelf', r: 2, pow: 'melee', mul: [3.3, 5.1], phys: true, color: '#ff9080', desc: 'A storm of steel hits everything within 2 sqm.' },
  unyielding:  { name: 'Unyielding', words: 'I will not fall!', vocs: ['knight'], lvl: 700, mana: 300, cd: 40, price: 60000000, kind: 'buff', buff: 'guard', dur: 10, durLv: 0.5, color: '#e0e8ff', desc: 'Take 40% less damage for 10s (+0.5s per spell level). Its own cooldown, so it covers the gaps between Iron Skins.' },
  worldsplitter:{ name: 'Sundering Blow', words: 'Sunder!', vocs: ['knight'], lvl: 1200, mana: 400, cd: 30, price: 200000000, kind: 'target', range: 1, pow: 'melee', mul: [13, 19.5], phys: true, color: '#ff4080', desc: 'A blow that splits the ground under one adjacent monster.' },
  holyvolley:  { name: 'Sanctified Volley', words: 'Sanctified Volley!', vocs: ['paladin'], lvl: 300, mana: 260, cd: 20, price: 15000000, kind: 'aoeTarget', range: 6, r: 3, pow: 'dist', mul: [3.0, 4.6], phys: true, color: '#fff0c0', desc: 'Blessed arrows rain on everything within 3 sqm of your target.' },
  radiance:    { name: 'Radiant Mending', words: 'Radiance!', vocs: ['paladin'], lvl: 700, mana: 380, cd: 20, price: 60000000, kind: 'massHeal', r: 5, pow: 'holy', base: [80, 120], mul: [2.6, 3.8], cure: true, color: '#fffce0', desc: 'Heals and cures every party member within 5 sqm.' },
  judgement:   { name: 'Judgement', words: 'Judgement!', vocs: ['paladin'], lvl: 1200, mana: 320, cd: 30, price: 200000000, kind: 'target', range: 7, pow: 'dist', mul: [16.5, 25], color: '#fff8a0', desc: 'Heaven passes judgement on your target.' },
  chainstorm:  { name: 'Chain Storm', words: 'Chain Storm!', vocs: ['sorcerer'], lvl: 300, mana: 300, cd: 20, price: 15000000, kind: 'chain', range: 6, jumps: 4, pow: 'magic', mul: [4.0, 6.0], color: '#d0a0ff', desc: 'Lightning that jumps to 4 more monsters (+1 jump at spell level 3 and 6).' },
  supernova:   { name: 'Supernova', words: 'Supernova!', vocs: ['sorcerer'], lvl: 700, mana: 520, cd: 30, price: 60000000, kind: 'aoeTarget', range: 6, r: 4, pow: 'magic', mul: [4.0, 6.2], color: '#ffb060', desc: 'A star bursts on your target, burning everything within 4 sqm.' },
  singularity: { name: 'Singularity', words: 'Singularity!', vocs: ['sorcerer'], lvl: 1200, mana: 800, cd: 45, price: 200000000, kind: 'aoeSelf', r: 6, pow: 'magic', mul: [5.6, 8.6], color: '#b060ff', desc: 'Tears space apart within 6 sqm.' },
  thornburst:  { name: 'Thornburst', words: 'Thornburst!', vocs: ['druid'], lvl: 300, mana: 300, cd: 20, price: 15000000, kind: 'aoeTarget', range: 6, r: 3, pow: 'magic', mul: [3.0, 4.6], slow: 2, color: '#70d040', desc: 'Thorns erupt within 3 sqm of your target and slow survivors.' },
  sanctuary:   { name: 'Verdant Sanctuary', words: 'Sanctuary!', vocs: ['druid'], lvl: 700, mana: 450, cd: 22, price: 60000000, kind: 'massHeal', r: 6, pow: 'magic', base: [120, 180], mul: [2.8, 4.2], cure: true, color: '#c0ffb0', desc: 'Heals and cures every party member within 6 sqm.' },
  gaiafury:    { name: 'Fury of the Wilds', words: 'Fury of the Wilds!', vocs: ['druid'], lvl: 1200, mana: 800, cd: 45, price: 200000000, kind: 'aoeSelf', r: 6, pow: 'magic', mul: [5.2, 8.2], slow: 3, color: '#50ff90', desc: 'The wilds rise against everything within 6 sqm, slowing survivors.' },
};
// Cooldowns, Tibia-style: every spell has its own cooldown (strong spells long ones) AND a shared group cooldown,
// so you can't fire two attack spells, or heal yourself and a friend, in the same moment (SPELL_GROUP_CD).
// Spells whose cooldown went up hit harder per cast (x (new/old)^0.6) so they still feel strong.
const SPELL_CD = {
  crush: 2, whirl: 4, berserk: 8, annihilate: 12, groundslam: 16, executioner: 24, challenge: 8, ironskin: 24, guardian: 20,
  holyshot: 2, arrowrain: 6, caldera: 10, etherspear: 8, divinestorm: 18, starfall: 24, blessed: 3, salvation: 16, aegis: 14,
  firebolt: 2, arc: 4, inferno: 8, meteor: 10, thunder: 16, skyrage: 30, hellstorm: 20, cataclysm: 40, empower: 24, manaward: 30,
  iceshard: 2, quake: 8, avalanche: 10, terrawave: 16, wrath: 30, winter: 40, soothe: 2, grove: 8, regrowth: 8, lifebloom: 20, mend: 2,
  bladestorm: 20, unyielding: 40, worldsplitter: 30, holyvolley: 20, radiance: 20, judgement: 30, chainstorm: 20, supernova: 30, singularity: 45, thornburst: 20, sanctuary: 22, gaiafury: 45,
};
const ATTACK_KINDS = ['target', 'chain', 'aoeTarget', 'aoeSelf'];
for (const id in SPELL_CD) {
  const s = SPELLS[id], k = SPELL_CD[id] / s.cd;
  if (s.mul && ATTACK_KINDS.includes(s.kind) && k > 1) s.mul = s.mul.map(v => +(v * Math.pow(k, 0.6)).toFixed(2));
  if (s.mul && ATTACK_KINDS.includes(s.kind)) s.mul = s.mul.map(v => +(v * BAL.spellAtkMul).toFixed(2)); // the group cooldown stops spell chaining, so each cast hits harder
  s.cd = SPELL_CD[id];
}
// starter spells (Mend and each class's first attack) start at 3s and reach 1.5s at spell level 11, where the shared 2s
// attack / heal cooldown (SPELL_GROUP_CD) takes over: early levels feel the cut, a maxed one casts every 2s. Set after the
// loop above on purpose: no damage boost for the longer cooldown.
const STARTER_CD = 3;
for (const id of ['mend', 'crush', 'holyshot', 'firebolt', 'iceshard']) SPELLS[id].cd = STARTER_CD;
// self-healing is weaker (x BAL.healMul, applied in Host.cast); healing friends is full strength
// Knight spells cost a share of max mana (with the old flat cost as the minimum), so they stay a real choice at high level.
const SPELL_MANA_PCT = { crush: 0.03, whirl: 0.05, challenge: 0.04, berserk: 0.08, ironskin: 0.1, guardian: 0.08, annihilate: 0.1, groundslam: 0.12, executioner: 0.15, warcry: 0.1, bladestorm: 0.12, unyielding: 0.1, worldsplitter: 0.16 };
// Mana costs grow with spell level (BAL.manaPerLv each level) so upgrades are not free power, and (for spells without a
// share-of-max-mana cost) with character level once past BAL.manaLv, scaled to the vocation's own mana growth, so a
// bigger mana pool (gear, books) really means more casts late in the game.
function spellMana(id, maxMp, C) {
  const s = SPELLS[id], p = SPELL_MANA_PCT[id], lv = (C && C.spells[id]) || 1, k = 1 + (C && (C.voc === 'sorcerer' || C.voc === 'druid') ? BAL.manaPerLvMage : BAL.manaPerLv) * (lv - 1);
  if (p) return Math.round(Math.max(s.mana, maxMp * p) * k);
  const v = C && VOCS[C.voc], lvl = C && v ? Math.max(1, Math.pow(C.level * v.mpLv / (30 * BAL.manaLv), BAL.manaExp)) : 1;
  return Math.round(s.mana * k * lvl);
}
const SPELL_GROUP_CD = { attack: 2, heal: 2, support: 1 }; // heal 2s: no self-heal + friend heal in the same moment
function spellGroup(id) { const k = SPELLS[id].kind; return ATTACK_KINDS.includes(k) ? 'attack' : ['heal', 'healAlly', 'massHeal', 'hotAlly', 'shieldAlly'].includes(k) ? 'heal' : 'support'; }
// Spells level to 20: every level is +15% power; the cooldown shrinks 5% per level up to level 11 (half the base cooldown).
const SPELL_MAX = 20;
// Taunt radius: Challenge grows +1 sqm at spell level 5 and 10
const tauntR = (sp, lv) => sp.r + (sp.rGrow ? (lv >= 5) + (lv >= 10) : 0);
const ALLY_KINDS = ['healAlly', 'allyBuff', 'shieldAlly', 'hotAlly'];
const HEAL_KINDS = ['heal', 'healAlly', 'massHeal', 'hotAlly'];
const spellAllowed = (id, voc) => SPELLS[id].vocs === 'all' || SPELLS[id].vocs.includes(voc);
// The spell bar (build): up to BAR_MAX known spells in the player's order. Without a chosen bar, every known spell by level.
const BAR_MAX = 12;
function spellBar(C) {
  if (Array.isArray(C.bar)) return C.bar.filter(id => SPELLS[id] && C.spells[id]).slice(0, BAR_MAX);
  return Object.keys(SPELLS).filter(id => C.spells[id]).sort((a, b) => SPELLS[a].lvl - SPELLS[b].lvl).slice(0, BAR_MAX);
}
function spellUpCost(id, lv) { const s = SPELLS[id]; return Math.round(Math.max(s.price, 100) * 0.6 * Math.pow(lv, 1.6)); }
function spellCd(id, lv) { return SPELLS[id].cd * (1 - 0.05 * Math.min(10, lv - 1)); } // -5% per level, down to 50% at level 11

// ===================== Progression formulas =====================
function levelCost(L) { const [a, b, c] = BAL.lvl; return Math.round(a + b * Math.pow(L, c)); }
function skillCost(C, sk) {
  const m = VOCS[C.voc].mult[sk], v = C.skills[sk];
  const [a, b, c] = sk === 'ml' ? BAL.ml : BAL.skill;
  return Math.round(m * (a + b * Math.pow(sk === 'ml' ? v + 1 : v - 9, c)));
}
// Movement speed (tiles/s) grows with level like the classic MMO, but stops at BAL.speedCapLvl so late levels
// stay dodgeable and monsters can still catch you. Gear (+spd) and Swiftness (x1.4) go on top.
function playerSpeed(L) { return BAL.speedBase + BAL.speedLv * Math.min(Math.max(0, L - 1), BAL.speedCapLvl); }
function cstats(C) {
  const v = VOCS[C.voc] || VOCS.knight;
  let arm = 0, def = 0, hp = 0, mp = 0, spd = 0, hpR = 0, mpR = 0, dmg = 0, pimm = false;
  for (const s in C.equip) {
    const it = ITEMS[C.equip[s]]; if (!it) continue;
    arm += it.arm || 0; def += it.def || 0; hp += it.hp || 0; mp += it.mp || 0; spd += it.spd || 0; hpR += it.hpR || 0; mpR += it.mpR || 0;
    if (typeof it.dmg === 'number') dmg += it.dmg;
    if (it.poisonImmune) pimm = true;
  }
  const L = C.level;
  return {
    maxHp: 50 + v.hpLv * L + hp, maxMp: 10 + v.mpLv * L + mp, arm, def, pimm,
    speed: playerSpeed(L) + spd, dmgMul: 1 + dmg,
    hpR: v.hpRegen * (1 + L * 0.05) + hpR, mpR: v.mpRegen * (1 + L * 0.05) + effML(C) * 0.15 + mpR,
    weapon: ITEMS[C.equip.weapon] || null
  };
}
function weaponRange(w) { return w && w.range ? w.range : 1; }
function autoDmgRange(C) {
  const w = ITEMS[C.equip.weapon] || { kind: 'club', atk: 5 }, st = cstats(C);
  if (w.kind === 'wand') { const k = (1 + effML(C) * 0.05 + C.level * 0.01) * st.dmgMul; return [Math.round(w.dmg[0] * k), Math.round(w.dmg[1] * k)]; }
  const sk = C.skills[w.kind];
  const max = (w.atk * (sk + 8) / 16 + C.level * 0.4) * st.dmgMul;
  return [Math.ceil(max * 0.45), Math.round(max)];
}
// Magic level from skills plus equipment bonuses (rare+ spellbooks)
function effML(C) { let m = C.skills.ml; for (const sl in C.equip) { const it = ITEMS[C.equip[sl]]; if (it && it.ml) m += it.ml; } return m; }
function spellPow(C, p) {
  const L = C.level * 0.3, s = Object.assign({}, C.skills, { ml: effML(C) }), w = ITEMS[C.equip.weapon], watk = (w && w.atk) || (w && w.dmg ? w.dmg[1] * 0.6 : 5);
  if (p === 'holy') return L + s.ml * 1.4 + s.dist * 0.4 + 5;
  if (p === 'rheal') return C.level * 0.6 + s.ml + 8; // healing runes lean on level so knights get use out of them
  if (p === 'dist') return L + s.dist * 0.8 + watk * 0.6;
  if (p === 'melee') { const k = w && ['sword', 'axe', 'club'].includes(w.kind) ? w.kind : 'club'; return L + s[k] * 0.8 + watk * 0.6; }
  return L + s.ml * 1.6 + 5; // magic
}
// Late game (weapon tier 11+): spells and attack runes grow with the weapon's tier, like weapon attacks do, so every
// vocation keeps pace with monster HP. Healing grows with the level-driven HP pool instead (lateHeal).
function lateMul(C) {
  const w = ITEMS[C.equip.weapon], t = w ? (w.tier != null ? w.tier : w.ltier || 0) : 0;
  return t > 10 ? GEAR.sword.atk[t] / GEAR.sword.atk[10] : 1;
}
function lateHeal(C) { return Math.max(1, Math.pow(C.level / 450, 0.5)); }
function spellRange(id, C, lv) {
  const s = SPELLS[id], heal = /heal|Heal|hot|shield/.test(s.kind), sc = (1 + 0.15 * (lv - 1)) * cstats(C).dmgMul * (heal ? lateHeal(C) : lateMul(C)), pw = spellPow(C, s.pow || 'magic');
  if (!s.mul) return null;
  const b = s.base || [0, 0];
  return [Math.round((b[0] + s.mul[0] * pw) * sc), Math.round((b[1] + s.mul[1] * pw) * sc)];
}

// ===================== Monsters =====================
// Stats are relative to their zone's baseline (BAL.base * BAL.zone^z) so whole zones can be retuned at once.
// spr: [template, palette] (templates in sprites.js).  Abilities:
//   ranged {r, dmg (rel), cd, color, magic}  poison {ch, dmg (rel per s), t}  heal {r, amt (rel), cd}
//   aoe {r, dmg (rel), cd, color, at:'self'|'target'}  summon {type, n, cd}  drain (fraction of melee dmg healed)
const MON_DEFS = {
  // ---- Rookguard (zone 0)
  rat:       { z: 0, name: 'Rat', hp: .8, atk: .8, spd: 2.1, junk: ['Rat Tail', 'pelt', '#d09090', '#905050'] },
  snake:     { z: 0, name: 'Snake', hp: .9, atk: .8, spd: 1.8, poison: { ch: .35, dmg: .12, t: 4 }, junk: ['Snake Skin', 'pelt', '#60a040', '#3a6a2a'] },
  cave_rat:  { z: 0, name: 'Cave Rat', hp: 1.1, atk: 1, spd: 2.2, junk: ['Cheese', 'cheese', '#f0d040', '#c09a20'] },
  spider:    { z: 0, name: 'Spider', hp: 1, atk: 1.1, spd: 2.5, junk: ['Spider Silk', 'pelt', '#f0f0f0', '#b0b0c0'] },
  bug:       { z: 0, name: 'Bug', hp: 1.2, atk: 1, arm: 2, spd: 2, junk: ['Bug Shell', 'pelt', '#8a5a2a', '#4a2a10'] },
  wolf:      { z: 0, name: 'Wolf', hp: 1.4, atk: 1.2, spd: 2.9, junk: ['Wolf Paw', 'pelt', '#909090', '#505050'] },
  goblin:    { z: 0, name: 'Goblin', hp: 1.5, atk: 1, spd: 2.3, ranged: { r: 3, dmg: 1, cd: 2.2, color: '#b0b0b0' }, junk: ['Goblin Ear', 'meat', '#90b040', '#506020'] },
  troll:     { z: 0, name: 'Troll', hp: 2.2, atk: 1.4, arm: 1.3, spd: 2.2, junk: ['Troll Hair', 'pelt', '#6a4a2a', '#3a2a1a'] },
  skeleton:  { z: 0, name: 'Skeleton', hp: 2, atk: 1.3, arm: 1.6, spd: 2, junk: ['Bone', 'bone', '#f0ead8', '#b0a890'] },
  orc:       { z: 0, name: 'Orc', hp: 2.6, atk: 1.6, arm: 1.6, spd: 2.3, junk: ['Orc Tooth', 'bone', '#f0f0c0', '#a0a060'] },
  minotaur:  { z: 0, name: 'Minotaur', hp: 3.6, atk: 1.9, arm: 2, spd: 2.4, junk: ['Minotaur Horn', 'bone', '#e0d0a0', '#806040'] },
  gorehorn:  { z: 0, name: 'Gorehorn', boss: true, hp: 45, atk: 2.6, arm: 2.5, spd: 2.2, aoe: { r: 2, dmg: 1.6, cd: 7, color: '#a07040', at: 'self' }, unique: 'gorehorn_helm' },
  // ---- Old Sewers (zone 1)
  sewer_rat: { z: 1, name: 'Sewer Rat', hp: .8, atk: .8, spd: 2.5, junk: ['Greasy Tail', 'pelt', '#8a7a6a', '#4a3a2a'] },
  rot_grub:  { z: 1, name: 'Rot Grub', hp: 1.1, atk: .8, spd: 1.8, poison: { ch: .45, dmg: .12, t: 5 }, junk: ['Grub Slime', 'meat', '#c0c060', '#707020'] },
  slime:     { z: 1, name: 'Acid Slime', hp: 1.6, atk: .9, spd: 1.6, pierce: true, summon: { type: 'slime', n: 1, cd: 9, max: 6, split: true }, junk: ['Slime Gel', 'meat', '#80e060', '#308020'] },
  bandit:    { z: 1, name: 'Sewer Bandit', hp: 1.4, atk: 1.1, spd: 2.4, ranged: { r: 3, dmg: 1, cd: 2, color: '#c0c0c0' }, junk: ['Stolen Purse', 'pelt', '#8a6a3a', '#5a3a1a'] },
  ghoul:     { z: 1, name: 'Ghoul', hp: 2.4, atk: 1.5, arm: 1.3, spd: 2.1, drain: .5, junk: ['Rotten Flesh', 'meat', '#808a60', '#404a20'] },
  rat_king:  { z: 1, name: 'The Rat King', boss: true, hp: 36, atk: 2.2, arm: 2, spd: 2.3, summon: { type: 'sewer_rat', n: 2, cd: 11 }, aoe: { r: 1, dmg: 1.4, cd: 6, color: '#806040', at: 'self' }, unique: 'vermin_ring' },
  // ---- Orc Fortress (zone 2)
  orc_grunt: { z: 2, name: 'Orc Grunt', hp: 1, atk: 1, arm: 1.2, spd: 2.3, junk: ['Orc Tooth', 'bone', '#f0f0c0', '#a0a060'] },
  orc_spear: { z: 2, name: 'Orc Spearman', hp: .9, atk: .8, spd: 2.3, ranged: { r: 4, dmg: 1, cd: 2.2, color: '#d0c0a0' }, junk: ['Broken Spear', 'bone', '#a08060', '#604020'] },
  orc_shaman:{ z: 2, name: 'Orc Shaman', hp: .8, atk: .7, spd: 2.1, ranged: { r: 4, dmg: 1.1, cd: 2.6, color: '#60ff60', magic: true }, heal: { r: 4, amt: .5, cd: 5 }, junk: ['Shaman Beads', 'bone', '#60c0a0', '#206040'] },
  warg:      { z: 2, name: 'Warg', hp: 1.2, atk: 1.1, spd: 3.1, junk: ['Warg Pelt', 'pelt', '#5a5a60', '#2a2a30'] },
  berserker: { z: 2, name: 'Orc Berserker', hp: 2, atk: 1.8, arm: 1.2, spd: 2.6, junk: ['Berserker Braid', 'pelt', '#a03020', '#501010'] },
  grukk:     { z: 2, name: 'Warlord Grukk', boss: true, hp: 45, atk: 2.6, arm: 2.2, spd: 2.3, aoe: { r: 2, dmg: 1.5, cd: 7, color: '#c04020', at: 'self' }, summon: { type: 'orc_grunt', n: 2, cd: 12 }, unique: 'warlord_amulet' },
  // ---- Mirewood Swamp (zone 3)
  swamp_troll:{ z: 3, name: 'Swamp Troll', hp: 1, atk: 1, spd: 2.2, junk: ['Swamp Moss', 'pelt', '#5a8a3a', '#2a4a1a'] },
  pspider:   { z: 3, name: 'Poison Spider', hp: .9, atk: .9, spd: 2.6, poison: { ch: .5, dmg: .15, t: 5 }, junk: ['Venom Gland', 'meat', '#a0e040', '#507010'] },
  wisp:      { z: 3, name: 'Bog Wisp', hp: .7, atk: .9, spd: 3, ranged: { r: 4, dmg: 1.1, cd: 2.2, color: '#c0ffa0', magic: true }, junk: ['Wisp Light', 'bone', '#f0ffc0', '#90c060'] },
  croc:      { z: 3, name: 'Bog Crocodile', hp: 1.9, atk: 1.5, arm: 2, spd: 2.2, junk: ['Croc Leather', 'pelt', '#5a7a3a', '#2a3a1a'] },
  witch:     { z: 3, name: 'Mire Witch', hp: 1.2, atk: 1, spd: 2.2, ranged: { r: 4, dmg: 1.2, cd: 2.4, color: '#c060ff', magic: true }, heal: { r: 3, amt: .4, cd: 6 }, junk: ['Witch Hat', 'pelt', '#503060', '#201030'] },
  hydra:     { z: 3, name: 'Hydra Matriarch', boss: true, hp: 50, atk: 2.6, arm: 2.2, spd: 2, aoe: { r: 2, dmg: 1.3, cd: 6, color: '#60c040', at: 'target' }, poison: { ch: .6, dmg: .2, t: 5 }, unique: 'hydra_scale' },
  // ---- Sunscorch Ruins (zone 4)
  scorpion:  { z: 4, name: 'Scorpion', hp: 1, atk: 1.05, arm: 1.3, spd: 2.4, poison: { ch: .4, dmg: .15, t: 4 }, junk: ['Scorpion Tail', 'bone', '#c08030', '#604010'] },
  nomad:     { z: 4, name: 'Nomad', hp: .9, atk: .9, spd: 2.5, ranged: { r: 4, dmg: 1, cd: 2, color: '#e0d0b0' }, junk: ['Desert Scarf', 'pelt', '#e0c080', '#906030'] },
  mummy:     { z: 4, name: 'Mummy', hp: 1.7, atk: 1.2, arm: 1.2, spd: 1.7, drain: .4, junk: ['Old Bandage', 'pelt', '#e0d8c0', '#908870'] },
  scarab:    { z: 4, name: 'Ancient Scarab', hp: 1.5, atk: 1.1, arm: 2.6, spd: 2.1, junk: ['Scarab Shell', 'pelt', '#30a0a0', '#105050'] },
  wraith:    { z: 4, name: 'Sand Wraith', hp: 1.3, atk: 1.2, spd: 2.6, ranged: { r: 4, dmg: 1.2, cd: 2.4, color: '#e0c060', magic: true }, junk: ['Wraith Dust', 'bone', '#f0e0a0', '#a09050'] },
  pharaoh:   { z: 4, name: 'The Sand Pharaoh', boss: true, hp: 50, atk: 2.6, arm: 2.2, spd: 2.1, aoe: { r: 2, dmg: 1.4, cd: 6, color: '#ffd040', at: 'target' }, summon: { type: 'mummy', n: 2, cd: 11 }, unique: 'pharaoh_ankh' },
  // ---- Dragon's Roost (zone 5)
  hatchling: { z: 5, name: 'Dragon Hatchling', hp: 1, atk: 1, arm: 1.2, spd: 2.3, aoe: { r: 1, dmg: .8, cd: 6, color: '#ff8030', at: 'target' }, junk: ['Hatchling Scale', 'pelt', '#80c050', '#406020'] },
  imp:       { z: 5, name: 'Fire Imp', hp: .7, atk: .9, spd: 3, ranged: { r: 4, dmg: 1.1, cd: 2, color: '#ff6020', magic: true }, junk: ['Imp Horn', 'bone', '#e04020', '#701010'] },
  golem:     { z: 5, name: 'Lava Golem', hp: 2.2, atk: 1.3, arm: 2.6, spd: 1.7, junk: ['Molten Core', 'bone', '#ff9030', '#902010'] },
  dragon:    { z: 5, name: 'Dragon', hp: 2.6, atk: 1.6, arm: 1.8, spd: 2.3, aoe: { r: 1, dmg: 1.2, cd: 6, color: '#ff5020', at: 'target' }, junk: ['Dragon Scale', 'pelt', '#60a040', '#204010'] },
  dragon_lord:{ z: 5, name: 'Dragon Lord', hp: 3.4, atk: 1.9, arm: 2, spd: 2.4, aoe: { r: 2, dmg: 1.3, cd: 6, color: '#ff3010', at: 'target' }, junk: ['Red Dragon Scale', 'pelt', '#d03020', '#601010'] },
  ashwing:   { z: 5, name: 'Ashwing the Elder', boss: true, hp: 55, atk: 2.8, arm: 2.4, spd: 2.2, aoe: { r: 2, dmg: 1.5, cd: 5, color: '#ff4000', at: 'target' }, summon: { type: 'hatchling', n: 2, cd: 12 }, unique: 'ashwing_crown' },
  // ---- Frostpeak Glacier (zone 6)
  ice_wolf:  { z: 6, name: 'Ice Wolf', hp: .9, atk: .9, spd: 3, junk: ['Frost Pelt', 'pelt', '#e0f0ff', '#8090b0'] },
  frost_wisp:{ z: 6, name: 'Frost Wisp', hp: .7, atk: .8, spd: 2.8, ranged: { r: 4, dmg: 1.1, cd: 2.2, color: '#a0e0ff', magic: true }, junk: ['Frozen Spark', 'bone', '#c0f0ff', '#6090c0'] },
  yeti:      { z: 6, name: 'Yeti', hp: 2, atk: 1.5, arm: 1.4, spd: 2.2, aoe: { r: 1, dmg: .9, cd: 7, color: '#e0f8ff', at: 'self' }, junk: ['Yeti Fur', 'pelt', '#f0f0f0', '#a0a0b0'] },
  ice_golem: { z: 6, name: 'Ice Golem', hp: 2.2, atk: 1.3, arm: 2.6, spd: 1.7, junk: ['Glacial Core', 'bone', '#a0e0ff', '#3060a0'] },
  frost_witch:{ z: 6, name: 'Frost Witch', hp: 1.2, atk: 1, spd: 2.2, ranged: { r: 4, dmg: 1.2, cd: 2.4, color: '#80c0ff', magic: true }, heal: { r: 3, amt: .4, cd: 6 }, junk: ['Frost Charm', 'pelt', '#80a0e0', '#203060'] },
  rimefang:  { z: 6, name: 'Rimefang the Frost Wyrm', boss: true, hp: 55, atk: 2.8, arm: 2.4, spd: 2.2, aoe: { r: 2, dmg: 1.5, cd: 5, color: '#a0e0ff', at: 'target' }, summon: { type: 'ice_wolf', n: 2, cd: 12 }, unique: 'rimefang_mantle' },
  // ---- Shadow Crypt (zone 7)
  shade:     { z: 7, name: 'Shade', hp: .7, atk: .9, spd: 3, ranged: { r: 4, dmg: 1.1, cd: 2.2, color: '#8060a0', magic: true }, junk: ['Shadow Wisp', 'bone', '#a080c0', '#402060'] },
  bone_knight:{ z: 7, name: 'Bone Knight', hp: 1.6, atk: 1.2, arm: 2.2, spd: 2.1, junk: ['Cursed Bone', 'bone', '#e0e0d0', '#606050'] },
  vampire:   { z: 7, name: 'Vampire', hp: 1.5, atk: 1.3, spd: 2.6, drain: .6, junk: ['Vampire Fang', 'bone', '#ffffff', '#a02020'] },
  banshee:   { z: 7, name: 'Banshee', hp: 1, atk: .9, spd: 2.4, ranged: { r: 4, dmg: 1.2, cd: 2.4, color: '#e0e0ff', magic: true }, aoe: { r: 1, dmg: .8, cd: 7, color: '#c0c0ff', at: 'target' }, junk: ['Ghostly Veil', 'pelt', '#e0e0ff', '#8080a0'] },
  necromancer:{ z: 7, name: 'Necromancer', hp: 1.2, atk: 1, spd: 2.2, ranged: { r: 4, dmg: 1.1, cd: 2.4, color: '#60ff60', magic: true }, summon: { type: 'shade', n: 1, cd: 10 }, junk: ['Dark Tome', 'pelt', '#403040', '#101010'] },
  pale_count:{ z: 7, name: 'The Pale Count', boss: true, hp: 55, atk: 2.8, arm: 2.2, spd: 2.4, drain: .5, aoe: { r: 2, dmg: 1.4, cd: 6, color: '#a02040', at: 'target' }, summon: { type: 'vampire', n: 1, cd: 12 }, unique: 'nightfall_ring' },
  // ---- Demon Citadel (zone 8)
  hellhound: { z: 8, name: 'Hellhound', hp: 1.1, atk: 1.1, spd: 3, aoe: { r: 1, dmg: .8, cd: 6, color: '#ff6020', at: 'target' }, junk: ['Hellhound Fang', 'bone', '#ff8040', '#801010'] },
  fire_devil:{ z: 8, name: 'Fire Devil', hp: .8, atk: .9, spd: 2.8, ranged: { r: 4, dmg: 1.1, cd: 2, color: '#ff4020', magic: true }, junk: ['Devil Horn', 'bone', '#ff4020', '#601008'] },
  demon_skel:{ z: 8, name: 'Demon Skeleton', hp: 1.6, atk: 1.3, arm: 1.8, spd: 2.2, junk: ['Charred Bone', 'bone', '#c08070', '#402018'] },
  brute:     { z: 8, name: 'Hell Brute', hp: 2.6, atk: 1.8, arm: 2, spd: 2.3, junk: ['Brute Hide', 'pelt', '#a04030', '#401008'] },
  demon:     { z: 8, name: 'Demon', hp: 3.2, atk: 1.9, arm: 2, spd: 2.3, aoe: { r: 2, dmg: 1.2, cd: 7, color: '#ff3010', at: 'target' }, junk: ['Demon Horn', 'bone', '#802010', '#200404'] },
  azgaroth:  { z: 8, name: 'Azgaroth the Demon Prince', boss: true, hp: 60, atk: 3, arm: 2.4, spd: 2.3, aoe: { r: 2, dmg: 1.5, cd: 5, color: '#ff2000', at: 'self' }, summon: { type: 'fire_devil', n: 2, cd: 12 }, unique: 'hellheart' },
  // ---- The Abyss (zone 9)
  voidling:  { z: 9, name: 'Voidling', hp: .9, atk: .9, spd: 2.4, pierce: true, junk: ['Void Gel', 'meat', '#a060ff', '#301060'] },
  void_worm: { z: 9, name: 'Void Worm', hp: 1.4, atk: 1.2, spd: 2, poison: { ch: .4, dmg: .15, t: 5 }, junk: ['Void Scale', 'pelt', '#6040a0', '#201040'] },
  stalker:   { z: 9, name: 'Abyss Stalker', hp: 1.1, atk: 1.2, spd: 3.1, junk: ['Stalker Leg', 'bone', '#8060c0', '#201030'] },
  star_eye:  { z: 9, name: 'Star Eye', hp: .8, atk: 1, spd: 2.6, ranged: { r: 4, dmg: 1.2, cd: 2.2, color: '#ff80ff', magic: true }, aoe: { r: 1, dmg: .8, cd: 7, color: '#ff60ff', at: 'target' }, junk: ['Star Shard', 'bone', '#ffe0ff', '#a040c0'] },
  abyss_dragon:{ z: 9, name: 'Abyss Dragon', hp: 3, atk: 1.8, arm: 2, spd: 2.3, aoe: { r: 2, dmg: 1.3, cd: 6, color: '#c040ff', at: 'target' }, junk: ['Abyssal Scale', 'pelt', '#6020a0', '#100420'] },
  hunger:    { z: 9, name: 'The Nameless Hunger', boss: true, hp: 70, atk: 3, arm: 2.6, spd: 2, drain: .3, aoe: { r: 3, dmg: 1.4, cd: 6, color: '#a020ff', at: 'self' }, summon: { type: 'voidling', n: 3, cd: 10 }, unique: 'hunger_eye' },
  // ---- quest-only monsters (no creature products, see QUESTS)
  ronin:     { z: 1, name: 'Ronin', quest: true, hp: 1.3, atk: 1.3, arm: 1.3, spd: 2.8 },
  ronin_master:{ z: 1, name: 'The Ronin Master', quest: true, boss: true, hp: 30, atk: 2.4, arm: 2, spd: 2.9, aoe: { r: 1, dmg: 1.5, cd: 5, color: '#ffffff', at: 'self' } },
  sentinel:  { z: 3, name: 'Mirror Sentinel', quest: true, hp: 14, atk: 1.6, arm: 2.5, spd: 1.8, immuneAuto: true, ranged: { r: 4, dmg: 1.1, cd: 3, color: '#c0e0ff', magic: true } },
  stone_guard:{ z: 3, name: 'Stone Guard', quest: true, hp: 1.5, atk: 1.2, arm: 2.5, spd: 2 },
  vault_imp: { z: 4, name: 'Vault Imp', quest: true, hp: .8, atk: .9, spd: 3, ranged: { r: 4, dmg: 1, cd: 2.2, color: '#ff4020', magic: true } },
  vault_fiend:{ z: 4, name: 'Horned Fiend', quest: true, hp: 2.2, atk: 1.6, arm: 1.6, spd: 2.4 },
  chamber_demon:{ z: 5, name: 'Chamber Demon', quest: true, hp: 5, atk: 2, arm: 2.2, spd: 2.3, aoe: { r: 2, dmg: 1.2, cd: 7, color: '#ff3010', at: 'target' } },
  chamber_flame:{ z: 5, name: 'Living Flame', quest: true, hp: 1.4, atk: 1.2, spd: 2.6, ranged: { r: 4, dmg: 1.1, cd: 2.2, color: '#ff8020', magic: true } },
};
// ---- Telegraphed mob skills: aoe.shape 'cone' (frontal breath, length len) or 'line' (beam, length len);
// default is a circle around the monster (at:'self') or on its target's tile (at:'target'). Every mob skill shows
// a warning on the floor first, and the monster stands still while it winds up.
const MOB_SHAPE = {
  hatchling: { shape: 'cone', len: 3 }, dragon: { shape: 'cone', len: 4 }, dragon_lord: { shape: 'cone', len: 5 }, abyss_dragon: { shape: 'cone', len: 5 },
  hellhound: { shape: 'cone', len: 3 }, banshee: { shape: 'line', len: 5 }, star_eye: { shape: 'line', len: 6 }, chamber_demon: { shape: 'cone', len: 4 },
};
for (const id in MOB_SHAPE) Object.assign(MON_DEFS[id].aoe, MOB_SHAPE[id]);
// ---- Boss scripts. A boss repeats `seq` in order, one step every `gap` seconds, so fights are learnable.
// At each HP fraction in `phases` it turns invulnerable, calls `addN` `adds` (scaled to the party) and marks
// every player while shielded; the shield drops when the adds die (or after 20s).
// Aggro rules (always the same): after a shield phase the boss forgets all threat and turns on the CLOSEST
// player; after a Leap it turns on the player it leapt at (the farthest one) for 4s.
// Steps: nova r (circle around the boss) | ring r1 r2 (donut: hug the boss) | cone len / line len (toward its target)
//        cross len / xcross len (+ / x lines through the boss) | mark r n gap (a circle under EVERY player, n times)
//        leap r (jumps onto the farthest player) | combo s:[steps] (several at once). dmg: hit size relative to the zone.
const BOSS_MECH = {
  gorehorn:   { gap: 5, dmg: 2.6, phases: [0.5], adds: 'minotaur', addN: 2, seq: [{ k: 'nova', r: 2 }, { k: 'cone', len: 4 }] },
  rat_king:   { gap: 4.6, dmg: 2.6, phases: [0.5], adds: 'sewer_rat', addN: 4, seq: [{ k: 'mark', r: 1, n: 1 }, { k: 'nova', r: 1 }, { k: 'cone', len: 3 }] },
  grukk:      { gap: 4.5, dmg: 2.8, phases: [0.5], adds: 'berserker', addN: 2, seq: [{ k: 'cone', len: 4 }, { k: 'leap', r: 1 }, { k: 'nova', r: 2 }] },
  hydra:      { gap: 4.2, dmg: 2.8, phases: [0.66, 0.33], adds: 'pspider', addN: 3, seq: [{ k: 'mark', r: 1, n: 2, gap: 1.3 }, { k: 'cone', len: 5 }, { k: 'ring', r1: 1, r2: 3 }] },
  pharaoh:    { gap: 4, dmg: 2.9, phases: [0.66, 0.33], adds: 'mummy', addN: 3, seq: [{ k: 'cross', len: 7 }, { k: 'mark', r: 1, n: 2, gap: 1.3 }, { k: 'nova', r: 2 }, { k: 'xcross', len: 6 }] },
  ashwing:    { gap: 3.8, dmg: 3, phases: [0.66, 0.33], adds: 'hatchling', addN: 3, seq: [{ k: 'cone', len: 6 }, { k: 'leap', r: 1 }, { k: 'mark', r: 1, n: 3, gap: 1.2 }, { k: 'ring', r1: 1, r2: 4 }] },
  rimefang:   { gap: 3.6, dmg: 3, phases: [0.66, 0.33], adds: 'ice_wolf', addN: 4, seq: [{ k: 'combo', s: [{ k: 'cross', len: 8 }, { k: 'nova', r: 1 }] }, { k: 'mark', r: 1, n: 3, gap: 1.1 }, { k: 'cone', len: 6 }, { k: 'ring', r1: 1, r2: 4 }] },
  pale_count: { gap: 3.5, dmg: 3, phases: [0.75, 0.5, 0.25], adds: 'vampire', addN: 2, seq: [{ k: 'leap', r: 1 }, { k: 'mark', r: 2, n: 2, gap: 1.4 }, { k: 'combo', s: [{ k: 'cross', len: 8 }, { k: 'xcross', len: 8 }] }, { k: 'nova', r: 3 }] },
  azgaroth:   { gap: 3.3, dmg: 3.1, phases: [0.75, 0.5, 0.25], adds: 'demon_skel', addN: 3, seq: [{ k: 'ring', r1: 2, r2: 5 }, { k: 'mark', r: 1, n: 4, gap: 1 }, { k: 'cone', len: 7 }, { k: 'leap', r: 2 }, { k: 'combo', s: [{ k: 'cross', len: 9 }, { k: 'nova', r: 1 }] }] },
  hunger:     { gap: 3.2, dmg: 3.2, phases: [0.75, 0.5, 0.25], adds: 'voidling', addN: 5, seq: [{ k: 'mark', r: 2, n: 3, gap: 1.2 }, { k: 'combo', s: [{ k: 'xcross', len: 9 }, { k: 'ring', r1: 3, r2: 5 }] }, { k: 'leap', r: 2 }, { k: 'nova', r: 3 }, { k: 'cone', len: 7 }] },
  ronin_master: { gap: 4, dmg: 2.6, phases: [0.5], adds: 'ronin', addN: 2, seq: [{ k: 'line', len: 6, w: 1 }, { k: 'mark', r: 1, n: 2, gap: 1.2 }, { k: 'leap', r: 1 }] },
};
// Extra mechanics (owner request + group mechanics like big MMO raids): blind = screens go dark; sweep = a wave circles the boss,
// step in behind it; totem = Doom Totems explode over the arena unless destroyed in t seconds; cage = a friend (never the tank) is caged
// until the others break it, doom: dies if not freed in time (3+ players only); stack = share a blow; spread = keep apart.
const EXTRA_MECH = {
  hydra:      [{ k: 'sweep', r: 4 }],
  pharaoh:    [{ k: 'blind', dur: 3 }, { k: 'sweep', r: 5 }],
  ashwing:    [{ k: 'totem', n: 2, t: 16 }, { k: 'stack' }],
  rimefang:   [{ k: 'cage' }, { k: 'spread', r: 1 }],
  pale_count: [{ k: 'blind', dur: 3.5 }, { k: 'cage' }, { k: 'stack' }],
  azgaroth:   [{ k: 'totem', n: 3, t: 16 }, { k: 'sweep', r: 6, arms: 2 }, { k: 'spread', r: 1 }],
  hunger:     [{ k: 'cage', doom: 15 }, { k: 'totem', n: 2, t: 15 }, { k: 'stack' }], // generated bosses copy these, so keep the list short
};
for (const id in EXTRA_MECH) BOSS_MECH[id].seq.push(...EXTRA_MECH[id]);
for (const id in BOSS_MECH) { MON_DEFS[id].mech = BOSS_MECH[id]; delete MON_DEFS[id].aoe; }
// Compute absolute stats per monster from the zone baseline.
const MONS = {};
const ZB_MEMO = [];
// growth factor of stat k from zone z-1 to zone z
// Zones 10+: exp and gold grow by a flat step (zone 10 gets a one-time `jump`), so each zone takes about as long as
// the last; monster HP grows with player power (weapon tier growth x level growth, BAL.zoneLate.lvl); damage eases down.
function zoneStep(z, k) {
  const e = BAL.zone[k], l = BAL.zoneLate[k];
  if (z <= 9) return e;
  if (k === 'exp' || k === 'gold') return z === 10 ? BAL.zoneLate.jump : l;
  if (k === 'hp') return BAL.zoneLate.lvl * GEAR.sword.atk[z] / GEAR.sword.atk[z - 1] * (z === 10 ? BAL.zoneLate.hpJump : 1);
  return l + (e - l) * Math.exp(-(z - 9) / BAL.zoneTaper);
}
function zoneBase(z) {
  if (ZB_MEMO[z]) return ZB_MEMO[z];
  const b = BAL.base;
  const o = z === 0 ? { hp: b.hp, atk: b.atk, exp: b.exp, gold: b.gold } : (() => { const p = zoneBase(z - 1); return { hp: p.hp * zoneStep(z, 'hp'), atk: p.atk * zoneStep(z, 'atk'), exp: p.exp * zoneStep(z, 'exp'), gold: p.gold * zoneStep(z, 'gold') }; })();
  o.arm = 1 + 2.5 * Math.min(z, 9) + 1.5 * Math.max(0, z - 9);
  return ZB_MEMO[z] = o;
}
function buildMonsters() {
  for (const k in MONS) delete MONS[k];
  for (const id in MON_DEFS) {
    const d = MON_DEFS[id], b = zoneBase(d.z), A = b.atk * d.atk;
    const m = Object.assign({}, d, { id,
      hp: Math.round(b.hp * d.hp), atk: [Math.max(1, Math.round(A * 0.45)), Math.round(A * 1.35)], arm: Math.round(b.arm * (d.arm || 1)),
      exp: Math.round(b.exp * d.hp * (0.55 + 0.45 * d.atk) * (d.ranged || d.aoe || d.poison ? 1.15 : 1)),
      gold: [Math.round(b.gold * d.hp * 0.4), Math.round(b.gold * d.hp * 1.4)], relHp: d.hp,
      spd: d.spd * (1 + BAL.monSpeedZone * Math.min(d.z, BAL.monSpeedCap)) });
    if (d.mech) { const k = b.atk * (d.mech.dmg || 3) * BAL.mechDmg; m.mdmg = [Math.round(k * 0.8), Math.round(k * 1.2)]; }
    if (d.ranged) m.ranged = Object.assign({}, d.ranged, { dmg: [Math.round(b.atk * d.ranged.dmg * 0.45), Math.round(b.atk * d.ranged.dmg * 1.3)] });
    if (d.poison) m.poison = Object.assign({}, d.poison, { dmg: Math.max(1, Math.round(b.atk * d.poison.dmg)) });
    if (d.heal) m.heal = Object.assign({}, d.heal, { amt: Math.round(b.hp * d.heal.amt) });
    if (d.aoe) { const k = b.atk * d.aoe.dmg * BAL.mobSkillDmg; m.aoe = Object.assign({}, d.aoe, { dmg: [Math.round(k * 0.6), Math.round(k * 1.3)] }); }
    if (d.junk) {
      const jid = 'j_' + id;
      ITEMS[jid] = { id: jid, name: d.junk[0], junk: true, value: Math.max(2, Math.round(b.gold * d.hp * 1.5)), icon: [d.junk[1], { p: d.junk[2], P: d.junk[3], y: d.junk[2], Y: d.junk[3], m: d.junk[2], M: d.junk[3], b: d.junk[2], B: d.junk[3] }] };
      m.junkId = jid;
    }
    MONS[id] = m;
  }
}
buildMonsters();
for (const id in ITEMS) ITEMS[id].id = id;

// ===================== Zones / waves =====================
// Waves are written for a party of 4 and scaled down for smaller parties (BAL.partyCount).
// Each wave has a time limit: if it isn't cleared in time, the next wave arrives anyway.
const WAVE_TPL = [
  [[0, 16]],
  [[0, 12], [1, 6]],
  [[1, 10], [0, 7]],
  [[1, 8], [2, 5]],
  [[2, 9], [0, 8]],
  [[2, 8], [3, 4], [1, 6]],
  [[3, 8], [2, 6]],
  [[3, 8], [4, 3], [1, 8]],
  [[4, 7], [3, 6], [2, 4]],
  [['B', 1], [4, 5], [3, 5]],
];
const WAVE_TIME = [28, 32, 36, 40, 45, 50, 52, 55, 58, 120]; // short early clocks keep the pressure on (owner feedback) // short early clocks keep the pressure on (owner feedback)
const ZONES = [
  { id: 'rook', name: 'Rookguard', theme: 'meadow', lvl: '1-5', desc: 'A small island meadow. Rats, wolves and trolls pour in from every road — and a minotaur warlord lurks in the north.',
    slots: [['rat', 'snake'], ['cave_rat', 'spider', 'bug'], ['wolf', 'goblin'], ['troll', 'skeleton'], ['orc', 'minotaur']], boss: 'gorehorn' },
  { id: 'sewers', name: 'Old Sewers', theme: 'sewer', lvl: '5-10', desc: 'Beneath the mainland city: vermin, poisonous grubs, acid slimes and bandits — ruled by the Rat King.',
    slots: [['sewer_rat'], ['rot_grub'], ['slime', 'bandit'], ['bandit', 'slime'], ['ghoul']], boss: 'rat_king' },
  { id: 'fort', name: 'Orc Fortress', theme: 'fort', lvl: '10-17', desc: 'A palisade fort full of orcs. Shamans heal their allies — kill them first! Warlord Grukk calls reinforcements.',
    slots: [['orc_grunt'], ['orc_spear', 'warg'], ['orc_shaman', 'warg'], ['warg', 'orc_spear'], ['berserker']], boss: 'grukk' },
  { id: 'swamp', name: 'Mirewood Swamp', theme: 'swamp', lvl: '17-25', desc: 'Poison everywhere. Witches heal, wisps snipe from afar, and the Hydra Matriarch spits venom.',
    slots: [['swamp_troll'], ['pspider'], ['wisp', 'witch'], ['croc'], ['croc', 'witch']], boss: 'hydra' },
  { id: 'desert', name: 'Sunscorch Ruins', theme: 'desert', lvl: '25-40', desc: 'Ancient ruins in the dunes. Mummies drain life, scarabs shrug off blows, the Pharaoh raises the dead.',
    slots: [['scorpion'], ['nomad'], ['mummy', 'wraith'], ['scarab'], ['wraith', 'mummy']], boss: 'pharaoh' },
  { id: 'roost', name: "Dragon's Roost", theme: 'cave', lvl: '40-70', desc: 'A volcanic cave. Dragons breathe fire in wide cones; Ashwing the Elder rules them all.',
    slots: [['hatchling'], ['imp'], ['golem', 'imp'], ['dragon'], ['dragon_lord']], boss: 'ashwing' },
  { id: 'glacier', name: 'Frostpeak Glacier', theme: 'ice', lvl: '70-110', desc: 'A frozen mountain pass. Yetis shake the ground, witches mend their pack, and Rimefang circles overhead.',
    slots: [['ice_wolf'], ['frost_wisp'], ['frost_witch', 'ice_golem'], ['yeti'], ['ice_golem', 'yeti']], boss: 'rimefang' },
  { id: 'crypt', name: 'Shadow Crypt', theme: 'crypt', lvl: '110-175', desc: 'Catacombs under a ruined abbey. Vampires drink your blood, necromancers raise shades, the Pale Count waits below.',
    slots: [['shade'], ['bone_knight'], ['banshee', 'necromancer'], ['vampire'], ['necromancer', 'vampire']], boss: 'pale_count' },
  { id: 'citadel', name: 'Demon Citadel', theme: 'hell', lvl: '175-290', desc: 'A fortress of black iron over a lava sea. Demons, hellhounds and brutes guard Prince Azgaroth.',
    slots: [['hellhound'], ['fire_devil'], ['demon_skel', 'fire_devil'], ['brute'], ['demon']], boss: 'azgaroth' },
  { id: 'abyss', name: 'The Abyss', theme: 'void', lvl: '290-600', desc: 'The edge of the world, where the stars watch back. The Nameless Hunger devours all. Endless tiers await.',
    slots: [['voidling'], ['star_eye'], ['stalker', 'void_worm'], ['void_worm', 'stalker'], ['abyss_dragon']], boss: 'hunger' },
];
// ===================== Generated hunting grounds (zones 10-49) =====================
// Four "ages" (bands) of ten zones. Each age walks the ten themes again with stronger, recoloured versions of that
// theme's monsters (id `<base>_<band>`, e.g. dragon_2), a new boss script and a unique drop. Everything is
// deterministic, so every peer builds the same content.
const BANDS = [
  { prefix: 'Corrupted', tint: '#8030c0', amt: 0.32 },
  { prefix: 'Ashen', tint: '#3a3a3a', amt: 0.42 },
  { prefix: 'Radiant', tint: '#ffd040', amt: 0.34 },
  { prefix: 'Voidborn', tint: '#100830', amt: 0.45 },
];
const BASE_THEMES = ['meadow', 'sewer', 'fort', 'swamp', 'desert', 'cave', 'ice', 'crypt', 'hell', 'void'];
const GEN_ZONE_NAMES = {
  meadow: ['Blighted Meadows', 'Ashfall Plains', 'Sunspire Fields', 'Starless Downs'],
  sewer: ['Rotting Undercity', 'Cinder Drains', 'Golden Cisterns', 'Nether Sluice'],
  fort: ['Fallen Bastion', 'Burnt Stronghold', 'Gilded Bulwark', 'Hollow Keep'],
  swamp: ['Witchrot Fen', 'Greywater Bog', 'Glimmering Marsh', 'Drowned Expanse'],
  desert: ['Cursed Dunes', 'Bonedust Wastes', 'Golden Necropolis', 'Eclipsed Sands'],
  cave: ['Shadowflame Depths', 'Smoldering Caverns', 'Crystal Furnace', 'Magma Rift'],
  ice: ['Frostblight Peaks', 'Pale Tundra', 'Aurora Glacier', 'Frozen Starfall'],
  crypt: ['Desecrated Ossuary', 'Ash Crypts', 'Halls of Dawn', 'Tomb of Nothing'],
  hell: ['Plaguefire Pits', 'Cinderwaste', 'Sunforge Inferno', 'Riftburn Throne'],
  void: ['Corrupted Nexus', 'The Grey Nowhere', 'Celestial Breach', 'The Final Dark'],
};
const GEN_DESC = ['Corruption has seeped into old hunting grounds. Familiar foes return twisted and far stronger.',
  'The world burned and these lands remember. Ash-grey hunters stalk what is left.',
  'Light itself has turned hostile. Radiant monsters blaze with stolen sun.',
  'The void spills into everything. The last age before the end of the world.'];
// unique drop slot per theme (so every age adds one item per slot type)
const GEN_UNIQUE_SLOT = { meadow: 'head', sewer: 'ring', fort: 'shield', swamp: 'body', desert: 'neck', cave: 'legs', ice: 'feet', crypt: 'ring', hell: 'neck', void: 'body' };
const GEN_UNIQUE_FAM = { head: 'helmet', ring: 'ring', shield: 'shield', body: 'armor', neck: 'amulet', legs: 'legs', feet: 'boots' };
const GEN_MONS = {}; // id -> { base, band } (sprites.js recolours the base sprite)
const genId = (base, b) => base + '_' + b;
function upgradeMech(mc, b) { // later ages: faster scripts, harder hits, more marks, extra combos
  const m = JSON.parse(JSON.stringify(mc));
  m.gap = Math.max(2.6, +(mc.gap * (0.9 - 0.04 * b)).toFixed(2)); m.dmg = +((mc.dmg || 3) + 0.15 * (b + 1)).toFixed(2);
  m.phases = [0.75, 0.5, 0.25]; m.addN = mc.addN + 1; m.adds = genId(mc.adds, b);
  for (const s of m.seq) if (s.k === 'mark') { s.n = (s.n || 1) + 1 + (b >> 1); s.r = Math.min(2, s.r + (b >= 2 ? 1 : 0)); }
  if (!m.seq.some(s => s.k === 'mark')) m.seq.push({ k: 'mark', r: 1, n: 2 + b, gap: 1.2 });
  if (b >= 1) m.seq.push({ k: 'combo', s: [{ k: 'cross', len: 9 }, { k: 'xcross', len: 9 }] });
  if (b >= 3) m.seq.push({ k: 'combo', s: [{ k: 'ring', r1: 2, r2: 6 }, { k: 'mark', r: 1, n: 3, gap: 1 }] });
  // the newer mechanics spread to every boss in later ages: a circling wave, then cages, then deadly cages
  if (b >= 1 && !m.seq.some(s => s.k === 'sweep')) m.seq.push({ k: 'sweep', r: 5, arms: b >= 3 ? 2 : 1 });
  if (b >= 2 && !m.seq.some(s => s.k === 'cage')) m.seq.push({ k: 'cage' });
  if (b >= 3) for (const s of m.seq) if (s.k === 'cage') s.doom = s.doom || 15;
  return m;
}
BANDS.forEach((B, b) => BASE_THEMES.forEach((th, ti) => {
  const src = ZONES[ti], z = 10 + b * 10 + ti, tag = genId('', b);
  const newMon = base => {
    const id = genId(base, b); if (MON_DEFS[id]) return id;
    const d = JSON.parse(JSON.stringify(MON_DEFS[base]));
    d.z = z; d.name = B.prefix + ' ' + d.name.replace(/^The /, '');
    if (d.junk) d.junk[0] = B.prefix + ' ' + d.junk[0];
    MON_DEFS[id] = d; GEN_MONS[id] = { base, band: b }; // registered first: slimes summon their own kind
    if (d.summon) d.summon.type = newMon(d.summon.type);
    delete d.unique;
    return id;
  };
  const slots = src.slots.map(s => s.map(newMon));
  const boss = newMon(src.boss), bd = MON_DEFS[boss];
  bd.mech = upgradeMech(BOSS_MECH[src.boss], b); bd.hp = Math.round(bd.hp * (1 + 0.1 * b));
  newMon(BOSS_MECH[src.boss].adds);
  // unique: the slot's gear one tier above the zone, +25%, with a bonus
  const slot = GEN_UNIQUE_SLOT[th], g = GEAR[GEN_UNIQUE_FAM[slot]], t = Math.min(GEAR_TIERS - 1, z + 1), uid = 'u_' + boss;
  const u = { name: bd.name + "'s " + GEN_UNIQUE_FAM[slot].replace(/^\w/, c => c.toUpperCase()), slot, rare: true, value: Math.round(gearPrice(g.price, t) * 3),
    icon: [g.icon, slot === 'ring' ? { r: '#d0b040', G: B.tint, g: '#fff' } : slot === 'neck' ? { c: '#c0a070', g: B.tint, G: hsl(z * 37, 90, 60) } : slot === 'shield' ? { s: B.tint, S: hsl(z * 37, 60, 55), c: '#fff' } : { a: hsl(z * 37, 55, 55), A: B.tint }] };
  for (const k of ['arm', 'def', 'hp', 'mp', 'hpR']) if (g[k]) u[k] = Math.round(g[k][t] * 1.25);
  if (u.hpR) u.mpR = u.hpR;
  if (slot === 'neck' || slot === 'ring') u.dmg = +(0.12 + 0.03 * b).toFixed(2);
  if (slot === 'feet') u.spd = 0.4;
  if (slot === 'body' || slot === 'head' || slot === 'legs') u.hp = Math.round((u.hp || 0) + GEAR.amulet.hp[t] * 0.4);
  ITEMS[uid] = u; bd.unique = uid;
  ZONES.push({ id: 'z' + z, name: GEN_ZONE_NAMES[th][b], theme: th + tag, base: th, band: b, lvl: '', desc: GEN_DESC[b] + ' Ruled by ' + bd.name + '.', slots, boss });
}));
// level labels for the generated zones
ZONES.forEach((z, i) => { if (i >= 10 && !z.lvl) z.lvl = Math.round(lvlAtZone(i)) + '-' + Math.round(lvlAtZone(i + 1)); });
function lvlAtZone(i) { return 600 * Math.pow(1.033, i - 10); } // fitted to the simulator (docs/BALANCE.md)
const ZONE_IDX = {}; ZONES.forEach((z, i) => { ZONE_IDX[z.id] = i; z.idx = i; });
// ===================== Quests =====================
// Optional one-off challenges with their own rules (Host.startQuest / updateQuest). The first clear gives the
// reward items to the shared bag; later clears give gold. `open`: the hunting ground whose unlock opens the quest.
// `z`: the zone whose monster strength the quest uses (one step above where it opens, so it is hard when it opens).
// rewards a quest gave before its list grew (old saves that cleared it get the new items on their next clear)
const OLD_REWARD = { annihilation: ['annihilator', 'doom_bow', 'hellfire_wand', 'hellfire_rod'] };
const QUESTS = {
  ronin: { name: "The Ronin's Trial", open: 'sewers', z: 1, map: 'q_dojo', reward: ['katana'], limit: 180,
    rule: 'No healing at all: health potions, healing spells, healing runes and Mana Ward are sealed. Dead players stay down.',
    desc: 'Ronin pour through the dojo gates without end. The Ronin Master joins after 20 seconds — defeat him before the party falls.' },
  sentinels: { name: 'The Mirror Sentinels', open: 'swamp', z: 3, map: 'q_hall', reward: ['magic_plate'], limit: 240,
    rule: 'Sentinels ignore weapon attacks: only spells and runes hurt them. A broken sentinel rebuilds itself after 10s unless all four are broken together. Dead players stay down.',
    desc: 'Four sentinels guard the hall while stone guards keep coming. Wear them all down, then break them within 10 seconds of each other.' },
  vault: { name: 'The Horned Vault', open: 'desert', z: 4, map: 'q_vault', reward: ['demon_helmet'], limit: 300,
    rule: 'One altar per player lights up. The seal only breaks while every lit altar has a living player on it; it slips back when you step off. Fallen players return after 15s.',
    desc: 'Hold the altars in the far corners of the vault while horned fiends and imps swarm you, until the seal breaks.' },
  annihilation: { name: 'The Annihilation Chamber', open: 'roost', z: 5, map: 'q_chamber', reward: ['annihilator', 'annihilation_blade', 'annihilation_maul', 'doom_bow', 'hellfire_wand', 'hellfire_rod'], limit: 600, rooted: true,
    rule: 'You are chained to your spot: nobody can move. Everything attacks at once, so tank it, heal through it and kill them all. Deaths are permanent.',
    desc: 'The party stands chained in a line against the chamber wall (knights in the middle) while six chamber demons and their flames wake together. Kill them all. Rewards: an axe, a sword and a club for knights, a bow, a wand and a rod.' },
  // ---- late quests (each with its own twist, see Host.updateQuest)
  storm: { name: 'The Eye of the Storm', open: 'z12', z: 13, map: 'q_storm', reward: ['storm_boots'], limit: 100, survive: true,
    rule: 'Survive until the storm passes. Lightning marks every player every 2.4s and storm lines sweep the arena every 5s. Dead players stay down.',
    desc: 'Stand in the eye of a living storm while its spirits hunt you. Nothing to kill: just keep moving and stay alive.' },
  twins: { name: 'The Twin Kings', open: 'z18', z: 19, map: 'q_twins', reward: ['twin_crown'], limit: 420,
    rule: 'Kill both kings within 12 seconds of each other: a fallen king is raised by his twin after 12s (at half health). Dead players stay down.',
    desc: 'The Solar and Lunar Kings share one life. Wear them down together, then finish them at the same time.' },
  sanctum: { name: 'The Sinking Sanctum', open: 'z24', z: 25, map: 'q_sanctum', reward: ['abyssal_plate'], limit: 300,
    rule: 'Every 20s the outer ring of the floor sinks into the abyss (watch the warning). Sunken floor burns you every second. Kill the Lord before there is nowhere left to stand. Dead players stay down.',
    desc: 'The sanctum is falling apart under its Lord. Fight him on shrinking ground.' },
  gauntlet: { name: 'The Gauntlet of Ages', open: 'z31', z: 32, map: 'q_gauntlet', reward: ['champion_amulet'], limit: 600,
    rule: 'Five echoes of old bosses, one after another, with 6s to breathe between them. Every echo keeps its full script. Dead players stay down.',
    desc: 'Face the echoes of Gorehorn, Grukk, the Pharaoh, Rimefang and Azgaroth back to back.' },
  ritual: { name: 'The Blood Ritual', open: 'z38', z: 39, map: 'q_ritual', reward: ['blood_blade', 'blood_bow', 'blood_wand', 'blood_rod'], limit: 480,
    rule: 'The Blood Priest cannot be hurt while any of the four Blood Totems stands, and the totems heal him. Broken totems rise again after 30s. Dead players stay down.',
    desc: 'Break the totems, then burn the priest down before they rise again.' },
  ascension: { name: 'The Ascension', open: 'z46', z: 47, map: 'q_ascend', reward: ['ascended_ring', 'ascended_amulet'], limit: 720,
    rule: 'The final trial: four shield phases, every boss mechanic in the game, and deaths are permanent.',
    desc: 'Something waits at the end of the world. Beat it and ascend.' },
};
// quest-only monsters of the late quests (sprites: `look` = [monster to recolour, tint, amount])
Object.assign(MON_DEFS, {
  // boss mechanic objects: hp is set when they appear (a share of the boss's max HP)
  doom_totem: { z: 1, name: 'Doom Totem', quest: true, object: true, still: true, hp: 1, atk: 0.1, spd: 1, look: ['golem', '#ff4010', 0.55] },
  boss_cage:  { z: 1, name: 'Cage', quest: true, object: true, cage: true, still: true, hp: 1, atk: 0.1, spd: 1, look: ['golem', '#c0c8e0', 0.6] },
  storm_spirit: { z: 13, name: 'Storm Spirit', quest: true, hp: 1, atk: 1, spd: 2.8, ranged: { r: 4, dmg: 1.1, cd: 2.2, color: '#a0c0ff', magic: true }, look: ['frost_wisp', '#4080ff', 0.35] },
  twin_sun: { z: 19, name: 'The Solar King', quest: true, boss: true, hp: 40, atk: 2.6, arm: 2.2, spd: 2.3, look: ['pharaoh', '#ffa000', 0.35],
    mech: { gap: 3.6, dmg: 3, phases: [], seq: [{ k: 'cone', len: 5 }, { k: 'mark', r: 1, n: 2, gap: 1.2 }, { k: 'nova', r: 2 }] } },
  twin_moon: { z: 19, name: 'The Lunar King', quest: true, boss: true, hp: 40, atk: 2.6, arm: 2.2, spd: 2.3, look: ['pale_count', '#80a0ff', 0.4],
    mech: { gap: 3.6, dmg: 3, phases: [], seq: [{ k: 'ring', r1: 1, r2: 3 }, { k: 'leap', r: 1 }, { k: 'xcross', len: 7 }] } },
  sanctum_shade: { z: 25, name: 'Sinking Shade', quest: true, hp: 1.2, atk: 1.1, spd: 2.8, look: ['shade', '#40c0a0', 0.4] },
  sanctum_lord: { z: 25, name: 'Lord of the Sinking Sanctum', quest: true, boss: true, hp: 70, atk: 2.8, arm: 2.3, spd: 2.1, look: ['azgaroth', '#40c0a0', 0.4],
    mech: { gap: 3.4, dmg: 3, phases: [0.66, 0.33], adds: 'sanctum_shade', addN: 3, seq: [{ k: 'nova', r: 2 }, { k: 'mark', r: 1, n: 3, gap: 1.1 }, { k: 'cone', len: 6 }, { k: 'cross', len: 8 }] } },
  blood_totem: { z: 39, name: 'Blood Totem', quest: true, hp: 4, atk: 0.1, arm: 2, spd: 1, still: true, heal: { r: 40, amt: 1, cd: 6 }, look: ['golem', '#a00010', 0.5] },
  blood_priest: { z: 39, name: 'The Blood Priest', quest: true, boss: true, hp: 45, atk: 2.8, arm: 2.4, spd: 2.2, look: ['necromancer', '#c00020', 0.45],
    mech: { gap: 3.2, dmg: 3.2, phases: [], seq: [{ k: 'mark', r: 2, n: 2, gap: 1.3 }, { k: 'cone', len: 6 }, { k: 'ring', r1: 1, r2: 4 }, { k: 'leap', r: 1 }, { k: 'combo', s: [{ k: 'cross', len: 9 }, { k: 'xcross', len: 9 }] }] } },
  ascended: { z: 47, name: 'The Ascended One', quest: true, boss: true, hp: 120, atk: 3, arm: 2.6, spd: 2.4, look: ['hunger', '#ffffff', 0.35],
    mech: { gap: 2.8, dmg: 3.4, phases: [0.8, 0.6, 0.4, 0.2], adds: 'voidling_3', addN: 4, seq: [{ k: 'mark', r: 2, n: 4, gap: 1 }, { k: 'combo', s: [{ k: 'cross', len: 10 }, { k: 'xcross', len: 10 }] },
      { k: 'leap', r: 2 }, { k: 'ring', r1: 2, r2: 6 }, { k: 'cone', len: 8 }, { k: 'combo', s: [{ k: 'nova', r: 3 }, { k: 'mark', r: 1, n: 2, gap: 1.2 }] }] } },
});
// quest bosses get the new mechanics too
MON_DEFS.sanctum_lord.mech.seq.push({ k: 'blind', dur: 3 }, { k: 'spread', r: 1 });
MON_DEFS.blood_priest.mech.seq.push({ k: 'sweep', r: 6, arms: 2 }, { k: 'cage', doom: 18 });
MON_DEFS.ascended.mech.seq.push({ k: 'cage', doom: 15 }, { k: 'sweep', r: 7, arms: 2 }, { k: 'stack' }, { k: 'totem', n: 3, t: 16 }, { k: 'blind', dur: 3 });
// The Gauntlet: echoes of five old bosses with third-age scripts, at quest strength, half their usual health
const GAUNTLET = ['gorehorn', 'grukk', 'pharaoh', 'rimefang', 'azgaroth'].map(b => {
  const id = 'echo_' + b, d = JSON.parse(JSON.stringify(MON_DEFS[b]));
  Object.assign(d, { z: 32, quest: true, name: 'Echo of ' + d.name.replace(/^The /, ''), hp: Math.round(d.hp * 0.45), look: [b, '#a0a0ff', 0.3] });
  delete d.unique; d.mech = upgradeMech(BOSS_MECH[b], 2); d.mech.phases = [0.5];
  if (d.summon) d.summon.type = genId(d.summon.type, 2);
  MON_DEFS[id] = d; return id;
});
// late quest rewards, sized from the gear tiers just above where each quest opens
(() => {
  const G = (fam, k, t) => GEAR[fam][k][Math.min(GEAR_TIERS - 1, t)];
  const ic = (tpl, pal) => [tpl, pal];
  Object.assign(ITEMS, {
    storm_boots: { name: 'Stormweave Boots', slot: 'feet', arm: Math.round(G('boots', 'arm', 15) * 1.3), hp: Math.round(G('amulet', 'hp', 13) * 0.3), spd: 0.6, value: Math.round(gearPrice(35, 15)), rare: true, quest: true, icon: ic('boots', { a: '#a0c0ff', A: '#2040a0' }) },
    twin_crown: { name: 'Crown of the Twin Kings', slot: 'head', arm: Math.round(G('helmet', 'arm', 21) * 1.3), hp: Math.round(G('amulet', 'hp', 19) * 0.6), mp: Math.round(G('robe', 'mp', 19) * 0.5), dmg: 0.08, value: Math.round(gearPrice(35, 21)), rare: true, quest: true, icon: ic('helmet', { a: '#ffd040', A: '#6080ff' }) },
    abyssal_plate: { name: 'Abyssal Plate', slot: 'body', arm: Math.round(G('armor', 'arm', 27) * 1.3), hp: Math.round(G('amulet', 'hp', 25) * 0.8), mp: Math.round(G('robe', 'mp', 25) * 0.4), value: Math.round(gearPrice(60, 27)), rare: true, quest: true, icon: ic('armor', { a: '#40c0a0', A: '#0a2a28' }) },
    champion_amulet: { name: "Champion's Amulet", slot: 'neck', hp: Math.round(G('amulet', 'hp', 34) * 1.3), arm: G('amulet', 'arm', 34), dmg: 0.3, value: Math.round(gearPrice(120, 34)), rare: true, quest: true, icon: ic('amulet', { c: '#ffd040', g: '#806010', G: '#ff4040' }) },
    blood_blade: { name: 'Bloodmoon Blade', slot: 'weapon', kind: 'sword', ltier: 43, atk: G('sword', 'atk', 42), aspd: 0.85, value: Math.round(gearPrice(80, 42)), rare: true, quest: true, icon: ic('sword', { w: '#ff6060', W: '#600010', g: '#202020', G: '#a00010', h: '#200404', H: '#100202' }) },
    blood_bow: { name: 'Bloodmoon Bow', slot: 'weapon', kind: 'dist', ltier: 43, atk: G('bow', 'atk', 42), range: 7, twoHand: true, value: Math.round(gearPrice(80, 42)), rare: true, quest: true, icon: ic('bow', { h: '#a00010', H: '#300004', t: '#ff8080' }) },
    blood_wand: { name: 'Bloodmoon Wand', slot: 'weapon', kind: 'wand', ltier: 43, dmg: [Math.round(G('wand', 'dmg', 42) * 0.75), Math.round(G('wand', 'dmg', 42) * 1.25)], range: 5, color: '#ff2040', value: Math.round(gearPrice(90, 42)), rare: true, quest: true, icon: ic('wand', { h: '#2a0a0a', G: '#ff2040', g: '#ffe0e0' }) },
    blood_rod: { name: 'Bloodmoon Rod', slot: 'weapon', kind: 'wand', ltier: 43, dmg: [Math.round(G('rod', 'dmg', 42) * 0.75), Math.round(G('rod', 'dmg', 42) * 1.25)], range: 5, color: '#ff60a0', value: Math.round(gearPrice(90, 42)), rare: true, quest: true, icon: ic('wand', { h: '#2a0a1a', G: '#ff60a0', g: '#ffe0f0' }) },
    ascended_ring: { name: 'Ring of Ascension', slot: 'ring', hpR: Math.round(G('ring', 'hpR', 49) * 1.5), mpR: Math.round(G('ring', 'hpR', 49) * 1.5), dmg: 0.35, spd: 0.3, value: Math.round(gearPrice(150, 49)), rare: true, quest: true, icon: ic('ring', { r: '#ffffff', G: '#ffe080', g: '#fff' }) },
    ascended_amulet: { name: 'Amulet of Ascension', slot: 'neck', hp: Math.round(G('amulet', 'hp', 49) * 1.6), mp: Math.round(G('robe', 'mp', 49) * 0.4), dmg: 0.3, value: Math.round(gearPrice(120, 49)), rare: true, quest: true, icon: ic('amulet', { c: '#ffffff', g: '#a0a0ff', G: '#ffffff' }) },
  });
})();
const QUEST_IDS = Object.keys(QUESTS);
function zoneWaves(zi) {
  const z = ZONES[zi];
  return WAVE_TPL.map((w, wi) => w.map(([slot, n], j) => slot === 'B' ? [z.boss, n] : [z.slots[slot][(wi + j) % z.slots[slot].length], n]));
}
// build absolute monster stats (now including the generated zones and the late quests)
buildMonsters(); for (const id in ITEMS) ITEMS[id].id = id;
