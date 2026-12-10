'use strict';
// ===================== Core constants =====================
const T = 32;                       // tile size in pixels
const SAVE_KEY = 'rookguard_save_v1';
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
  zone: { hp: 2.3, atk: 1.75, exp: 3.0, gold: 2.6 },   // per-zone growth of monster stats
  base: { hp: 38, atk: 10, exp: 4, gold: 2 },           // zone 0 "1.0" monster
  partyCount: n => 0.25 + 0.1875 * n,         // monster count multiplier: 1 player 44%, 4 players 100%
  bossHp: n => 0.4 + 0.15 * n,
  partyExp: n => Math.pow(4 / n, 0.35),       // small parties fight fewer monsters, so each kill is worth a bit more
  tier: t => ({ hp: 1 + 0.6 * t, dmg: 1 + 0.35 * t, exp: 1 + 0.5 * t, gold: 1 + 0.5 * t, loot: 1 + 0.2 * t }),
  gearPrice: 2.7,                             // shop price multiplier per gear tier
};
const tierMul = t => BAL.tier(t);

const SKILLS = ['sword', 'axe', 'club', 'dist', 'shield', 'ml'];
const SKILL_NAMES = { sword: 'Sword Fighting', axe: 'Axe Fighting', club: 'Club Fighting', dist: 'Distance Fighting', shield: 'Shielding', ml: 'Magic Level' };

// ===================== Vocations =====================
const VOCS = {
  knight: {
    name: 'Knight', color: '#d0d4dc',
    desc: 'Frontline melee fighter. Most HP, cheap melee & shielding training, can taunt monsters off friends.',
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
    mult: { sword: 3, axe: 3, club: 3, dist: 3, shield: 1.8, ml: 1 },
    start: { weapon: 'wand0', body: 'robe0', feet: 'boots0' }, startSkills: { ml: 2 }
  },
  druid: {
    name: 'Druid', color: '#7fe0a0',
    desc: 'Healer & nature caster. Heals the whole party, ice and earth spells, rods.',
    hpLv: 5, mpLv: 30, hpRegen: 1, mpRegen: 3,
    mult: { sword: 3, axe: 3, club: 3, dist: 3, shield: 1.8, ml: 1 },
    start: { weapon: 'rod0', body: 'robe0', feet: 'boots0' }, startSkills: { ml: 2 }
  }
};

const SLOTS = ['head', 'neck', 'body', 'weapon', 'shield', 'legs', 'ring', 'feet'];
const SLOT_NAMES = { head: 'Head', neck: 'Amulet', body: 'Armor', weapon: 'Weapon', shield: 'Shield', legs: 'Legs', ring: 'Ring', feet: 'Boots' };

// ===================== Items =====================
// Gear is generated in 7 tiers (0-6). Tier t is sold in the shop once zone t is unlocked; tier 6 only drops.
const TIER_METAL = [['#d8dce4', '#8a92a0'], ['#f0f4fa', '#a8b4c8'], ['#9ca0b0', '#50545e'], ['#a8c8ff', '#4060b0'], ['#a8f0b0', '#2a8a4a'], ['#ffb090', '#b03020'], ['#fff0a0', '#c89020']];
const TIER_ARMOR = [['#a0703a', '#6b4423'], ['#8a6a4a', '#c0c0c0'], ['#c8ccd4', '#80848c'], ['#e0e4ec', '#9098a8'], ['#6080d0', '#2a3a80'], ['#d04030', '#601a10'], ['#f0c840', '#8a6010']];
const TIER_CLOTH = [['#6a5a90', '#3a2a60'], ['#4050c0', '#202870'], ['#2a7a8a', '#104050'], ['#8030a0', '#401060'], ['#30a060', '#105030'], ['#e06020', '#702010'], ['#202030', '#c0a0ff']];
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
const GEAR_TIERS = 7;
const ITEMS = {};
for (const fam in GEAR) {
  const g = GEAR[fam];
  for (let t = 0; t < GEAR_TIERS; t++) {
    const it = { name: g.names[t], fam, tier: t, slot: g.slot, price: t < 6 ? Math.round(g.price * Math.pow(BAL.gearPrice, t)) : 0 };
    it.value = Math.round(g.price * Math.pow(BAL.gearPrice, t) * 0.3);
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
    else if (fam === 'amulet') icon = ['amulet', { c: '#c0a070', g: m[1], G: ['#e09040', '#d0d8e0', '#e03050', '#4060ff', '#30d060', '#ff3030', '#fff080'][t] }];
    else if (fam === 'ring') icon = ['ring', { r: '#d0b040', G: ['#c08040', '#40e060', '#60ff60', '#ff6080', '#40ffc0', '#ff8020', '#ffffff'][t], g: '#ffffff' }];
    else icon = [g.icon, { a: a[0], A: a[1] }];
    it.icon = icon;
    ITEMS[fam + t] = it;
  }
}
// unique boss drops
Object.assign(ITEMS, {
  gorehorn_helm:  { name: "Gorehorn's Helm", slot: 'head', arm: 4, hp: 50, value: 400, rare: true, icon: ['helmet', { a: '#b04030', A: '#601a10' }] },
  vermin_ring:    { name: "Rat King's Ring", slot: 'ring', spd: 0.4, hpR: 4, mpR: 4, value: 1200, rare: true, icon: ['ring', { r: '#a08040', G: '#a0a0a0', g: '#fff' }] },
  warlord_amulet: { name: "Warlord's Amulet", slot: 'neck', hp: 180, dmg: 0.1, value: 3500, rare: true, icon: ['amulet', { c: '#606060', g: '#401010', G: '#ff2020' }] },
  hydra_scale:    { name: 'Hydra Scale Armor', slot: 'body', arm: 11, hp: 250, poisonImmune: true, value: 9000, rare: true, icon: ['armor', { a: '#40a060', A: '#104020' }] },
  pharaoh_ankh:   { name: "Pharaoh's Ankh", slot: 'neck', mp: 500, hp: 200, dmg: 0.12, value: 25000, rare: true, icon: ['amulet', { c: '#e0c060', g: '#806010', G: '#40e0ff' }] },
  ashwing_crown:  { name: "Ashwing's Crown", slot: 'head', arm: 9, hp: 500, mp: 500, dmg: 0.15, value: 70000, rare: true, icon: ['helmet', { a: '#ffd040', A: '#a03010' }] },
  swift_boots:    { name: 'Swift Boots', slot: 'feet', arm: 2, spd: 0.4, value: 600, rare: true, icon: ['boots', { a: '#60c0e0', A: '#205070' }] },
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

function itemDesc(it) {
  const p = [];
  if (it.tier != null) p.push('tier ' + it.tier);
  if (it.atk) p.push('Atk ' + it.atk);
  if (it.dmg) p.push('Dmg ' + it.dmg[0] + '-' + it.dmg[1]);
  if (it.range) p.push('Range ' + it.range);
  if (it.twoHand) p.push('two-handed');
  if (it.kind) p.push({ sword: 'sword', axe: 'axe', club: 'club', dist: 'distance', wand: 'magic' }[it.kind]);
  if (it.def) p.push('Def ' + it.def);
  if (it.arm) p.push('Arm ' + it.arm);
  if (it.hp) p.push('+' + it.hp + ' HP');
  if (it.mp) p.push('+' + it.mp + ' Mana');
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
  challenge: { name: 'Challenge', words: 'Face me!', vocs: ['knight'], lvl: 4, mana: 30, cd: 8, price: 300, kind: 'taunt', r: 3, color: '#ffb040', desc: 'Forces every monster within 3 sqm to attack you.' },
  whirl:     { name: 'Whirlwind', words: 'Whirlwind!', vocs: ['knight'], lvl: 6, mana: 40, cd: 6, price: 600, kind: 'aoeSelf', r: 1, pow: 'melee', mul: [1.0, 1.6], phys: true, color: '#ff7060', desc: 'Hits every monster next to you.' },
  ironskin:  { name: 'Iron Skin', words: 'Iron Skin!', vocs: ['knight'], lvl: 10, mana: 60, cd: 20, price: 1200, kind: 'buff', buff: 'guard', dur: 6, durLv: 1, color: '#c0c8d8', desc: 'Take 40% less damage for 6s (+1s per spell level).' },
  berserk:   { name: 'Berserk', words: 'Berserk!', vocs: ['knight'], lvl: 20, mana: 90, cd: 5, price: 6000, kind: 'aoeSelf', r: 1, pow: 'melee', mul: [1.8, 2.8], phys: true, color: '#ff3020', desc: 'A furious spin that devastates everything next to you.' },
  annihilate:{ name: 'Annihilation', words: 'Annihilate!', vocs: ['knight'], lvl: 35, mana: 120, cd: 6, price: 30000, kind: 'target', range: 1, pow: 'melee', mul: [3.0, 4.5], phys: true, color: '#ff0040', desc: 'Obliterates a single adjacent target.' },
  // paladin
  holyshot:  { name: 'Holy Shot', words: 'Holy Shot!', vocs: ['paladin'], lvl: 2, mana: 20, cd: 2, price: 150, kind: 'target', range: 6, pow: 'dist', mul: [1.4, 2.2], color: '#fff080', desc: 'Fires a blessed bolt at your target.' },
  blessed:   { name: 'Blessed Touch', words: 'Bless!', vocs: ['paladin'], lvl: 5, mana: 50, cd: 4, price: 400, kind: 'healAlly', range: 6, pow: 'holy', base: [15, 25], mul: [2, 3], color: '#fff080', desc: 'Heals the most wounded party member within 6 sqm.' },
  arrowrain: { name: 'Arrow Rain', words: 'Arrow Rain!', vocs: ['paladin'], lvl: 7, mana: 60, cd: 8, price: 700, kind: 'aoeTarget', range: 6, r: 2, pow: 'dist', mul: [0.9, 1.5], phys: true, color: '#e0d0a0', desc: 'Showers arrows on everything within 2 sqm of your target.' },
  caldera:   { name: 'Divine Caldera', words: 'Caldera!', vocs: ['paladin'], lvl: 20, mana: 110, cd: 6, price: 6000, kind: 'aoeSelf', r: 2, pow: 'holy', mul: [1.4, 2.2], color: '#fff6b0', desc: 'Holy fire bursts around you (2 sqm).' },
  etherspear:{ name: 'Ethereal Spear', words: 'Ethereal Spear!', vocs: ['paladin'], lvl: 30, mana: 90, cd: 3, price: 20000, kind: 'target', range: 7, pow: 'dist', mul: [2.6, 3.8], color: '#d0f0ff', desc: 'A spear of light that pierces your target.' },
  salvation: { name: 'Salvation', words: 'Salvation!', vocs: ['paladin'], lvl: 40, mana: 200, cd: 8, price: 45000, kind: 'massHeal', r: 4, pow: 'holy', base: [30, 50], mul: [2.2, 3.2], color: '#fffad0', desc: 'Heals every party member within 4 sqm.' },
  // sorcerer
  firebolt:  { name: 'Fire Bolt', words: 'Fire Bolt!', vocs: ['sorcerer'], lvl: 2, mana: 20, cd: 2, price: 150, kind: 'target', range: 6, pow: 'magic', mul: [1.6, 2.6], color: '#ff8030', desc: 'Hurls a bolt of fire at your target.' },
  arc:       { name: 'Arc Lightning', words: 'Arc!', vocs: ['sorcerer'], lvl: 5, mana: 35, cd: 4, price: 450, kind: 'chain', range: 6, jumps: 2, pow: 'magic', mul: [1.2, 2.0], color: '#c080ff', desc: 'Lightning that jumps to 2 more monsters (+1 jump at spell level 3 and 6).' },
  manaward:  { name: 'Mana Ward', words: 'Ward!', vocs: ['sorcerer', 'druid'], lvl: 6, mana: 30, cd: 30, price: 600, kind: 'buff', buff: 'ward', dur: 12, durLv: 2, color: '#6080ff', desc: 'Damage drains mana before health for 12s (+2s per spell level).' },
  inferno:   { name: 'Inferno', words: 'Inferno!', vocs: ['sorcerer'], lvl: 8, mana: 70, cd: 8, price: 900, kind: 'aoeSelf', r: 2, pow: 'magic', mul: [1.3, 2.2], color: '#ff6020', desc: 'Engulfs everything within 2 sqm in flames.' },
  meteor:    { name: 'Meteor', words: 'Meteor!', vocs: ['sorcerer'], lvl: 18, mana: 110, cd: 5, price: 5000, kind: 'aoeTarget', range: 6, r: 2, pow: 'magic', mul: [1.6, 2.6], color: '#ff4010', desc: 'Calls a meteor onto your target (2 sqm blast).' },
  thunder:   { name: 'Thunderstorm', words: 'Thunderstorm!', vocs: ['sorcerer'], lvl: 30, mana: 180, cd: 8, price: 20000, kind: 'aoeSelf', r: 3, pow: 'magic', mul: [1.5, 2.5], color: '#a0a0ff', desc: 'Lightning strikes everything within 3 sqm.' },
  skyrage:   { name: 'Rage of the Skies', words: 'Rage of the Skies!', vocs: ['sorcerer'], lvl: 45, mana: 320, cd: 12, price: 60000, kind: 'aoeSelf', r: 4, pow: 'magic', mul: [2.2, 3.4], color: '#e0c0ff', desc: 'The sky itself tears apart everything within 4 sqm.' },
  // druid
  iceshard:  { name: 'Ice Shard', words: 'Ice Shard!', vocs: ['druid'], lvl: 2, mana: 20, cd: 2, price: 150, kind: 'target', range: 6, pow: 'magic', mul: [1.5, 2.4], color: '#80e0ff', desc: 'Launches a shard of ice at your target.' },
  soothe:    { name: 'Soothing Light', words: 'Soothe!', vocs: ['druid'], lvl: 3, mana: 40, cd: 3, price: 250, kind: 'healAlly', range: 7, pow: 'magic', base: [15, 25], mul: [2.4, 3.6], color: '#a0ffa0', desc: 'Heals the most wounded party member within 7 sqm and cures poison.' },
  quake:     { name: 'Earthquake', words: 'Quake!', vocs: ['druid'], lvl: 6, mana: 60, cd: 8, price: 700, kind: 'aoeSelf', r: 2, pow: 'magic', mul: [1.1, 1.9], slow: 3, color: '#b09060', desc: 'Damages and slows everything within 2 sqm for 3s.' },
  grove:     { name: 'Grove Blessing', words: 'Grove!', vocs: ['druid'], lvl: 8, mana: 90, cd: 6, price: 900, kind: 'massHeal', r: 4, pow: 'magic', base: [10, 20], mul: [1.8, 2.8], color: '#80ff80', desc: 'Heals every party member within 4 sqm.' },
  avalanche: { name: 'Avalanche', words: 'Avalanche!', vocs: ['druid'], lvl: 18, mana: 110, cd: 5, price: 5000, kind: 'aoeTarget', range: 6, r: 2, pow: 'magic', mul: [1.5, 2.5], color: '#c0f0ff', desc: 'Buries your target and everything around it in ice.' },
  terrawave: { name: 'Terra Wave', words: 'Terra Wave!', vocs: ['druid'], lvl: 30, mana: 180, cd: 8, price: 20000, kind: 'aoeSelf', r: 3, pow: 'magic', mul: [1.4, 2.4], slow: 3, color: '#90c060', desc: 'The earth erupts in 3 sqm, slowing survivors.' },
  wrath:     { name: 'Wrath of Nature', words: 'Wrath of Nature!', vocs: ['druid'], lvl: 45, mana: 320, cd: 12, price: 60000, kind: 'aoeSelf', r: 4, pow: 'magic', mul: [2.1, 3.3], color: '#60ff60', desc: 'Nature crushes everything within 4 sqm.' },
};
const SPELL_MAX = 10;
const spellAllowed = (id, voc) => SPELLS[id].vocs === 'all' || SPELLS[id].vocs.includes(voc);
function spellUpCost(id, lv) { const s = SPELLS[id]; return Math.round(Math.max(s.price, 100) * 0.6 * Math.pow(lv, 1.6)); }
function spellCd(id, lv) { return SPELLS[id].cd * (1 - 0.05 * (lv - 1)); }

// ===================== Progression formulas =====================
function levelCost(L) { const [a, b, c] = BAL.lvl; return Math.round(a + b * Math.pow(L, c)); }
function skillCost(C, sk) {
  const m = VOCS[C.voc].mult[sk], v = C.skills[sk];
  const [a, b, c] = sk === 'ml' ? BAL.ml : BAL.skill;
  return Math.round(m * (a + b * Math.pow(sk === 'ml' ? v + 1 : v - 9, c)));
}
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
    speed: 2.6 + L * 0.012 + spd, dmgMul: 1 + dmg,
    hpR: v.hpRegen * (1 + L * 0.05) + hpR, mpR: v.mpRegen * (1 + L * 0.05) + C.skills.ml * 0.15 + mpR,
    weapon: ITEMS[C.equip.weapon] || null
  };
}
function weaponRange(w) { return w && w.range ? w.range : 1; }
function autoDmgRange(C) {
  const w = ITEMS[C.equip.weapon] || { kind: 'club', atk: 5 }, st = cstats(C);
  if (w.kind === 'wand') { const k = (1 + C.skills.ml * 0.05 + C.level * 0.01) * st.dmgMul; return [Math.round(w.dmg[0] * k), Math.round(w.dmg[1] * k)]; }
  const sk = C.skills[w.kind];
  const max = (w.atk * (sk + 8) / 16 + C.level * 0.4) * st.dmgMul;
  return [Math.ceil(max * 0.45), Math.round(max)];
}
function spellPow(C, p) {
  const L = C.level * 0.3, s = C.skills, w = ITEMS[C.equip.weapon], watk = (w && w.atk) || (w && w.dmg ? w.dmg[1] * 0.6 : 5);
  if (p === 'holy') return L + s.ml * 1.4 + s.dist * 0.4 + 5;
  if (p === 'dist') return L + s.dist * 0.8 + watk * 0.6;
  if (p === 'melee') { const k = w && ['sword', 'axe', 'club'].includes(w.kind) ? w.kind : 'club'; return L + s[k] * 0.8 + watk * 0.6; }
  return L + s.ml * 1.6 + 5; // magic
}
function spellRange(id, C, lv) {
  const s = SPELLS[id], sc = (1 + 0.15 * (lv - 1)) * cstats(C).dmgMul, pw = spellPow(C, s.pow || 'magic');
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
  slime:     { z: 1, name: 'Acid Slime', hp: 1.6, atk: .9, spd: 1.6, pierce: true, junk: ['Slime Gel', 'meat', '#80e060', '#308020'] },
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
};
// Compute absolute stats per monster from the zone baseline.
const MONS = {};
function zoneBase(z) {
  const b = BAL.base, g = BAL.zone;
  return { hp: b.hp * Math.pow(g.hp, z), atk: b.atk * Math.pow(g.atk, z), exp: b.exp * Math.pow(g.exp, z), gold: b.gold * Math.pow(g.gold, z), arm: 1 + 2.5 * z };
}
function buildMonsters() {
  for (const k in MONS) delete MONS[k];
  for (const id in MON_DEFS) {
    const d = MON_DEFS[id], b = zoneBase(d.z), A = b.atk * d.atk;
    const m = Object.assign({}, d, { id,
      hp: Math.round(b.hp * d.hp), atk: [Math.max(1, Math.round(A * 0.45)), Math.round(A * 1.35)], arm: Math.round(b.arm * (d.arm || 1)),
      exp: Math.round(b.exp * d.hp * (0.55 + 0.45 * d.atk) * (d.ranged || d.aoe || d.poison ? 1.15 : 1)),
      gold: [Math.round(b.gold * d.hp * 0.4), Math.round(b.gold * d.hp * 1.4)], relHp: d.hp });
    if (d.ranged) m.ranged = Object.assign({}, d.ranged, { dmg: [Math.round(b.atk * d.ranged.dmg * 0.45), Math.round(b.atk * d.ranged.dmg * 1.3)] });
    if (d.poison) m.poison = Object.assign({}, d.poison, { dmg: Math.max(1, Math.round(b.atk * d.poison.dmg)) });
    if (d.heal) m.heal = Object.assign({}, d.heal, { amt: Math.round(b.hp * d.heal.amt) });
    if (d.aoe) m.aoe = Object.assign({}, d.aoe, { dmg: [Math.round(b.atk * d.aoe.dmg * 0.6), Math.round(b.atk * d.aoe.dmg * 1.3)] });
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
const WAVE_TIME = [40, 42, 45, 45, 48, 50, 52, 55, 58, 120];
const ZONES = [
  { id: 'rook', name: 'Rookguard', theme: 'meadow', lvl: '1-12', desc: 'A small island meadow. Rats, wolves and trolls pour in from every road — and a minotaur warlord lurks in the north.',
    slots: [['rat', 'snake'], ['cave_rat', 'spider', 'bug'], ['wolf', 'goblin'], ['troll', 'skeleton'], ['orc', 'minotaur']], boss: 'gorehorn' },
  { id: 'sewers', name: 'Old Sewers', theme: 'sewer', lvl: '12-24', desc: 'Beneath the mainland city: vermin, poisonous grubs, acid slimes and bandits — ruled by the Rat King.',
    slots: [['sewer_rat'], ['rot_grub'], ['slime', 'bandit'], ['bandit', 'slime'], ['ghoul']], boss: 'rat_king' },
  { id: 'fort', name: 'Orc Fortress', theme: 'fort', lvl: '24-36', desc: 'A palisade fort full of orcs. Shamans heal their allies — kill them first! Warlord Grukk calls reinforcements.',
    slots: [['orc_grunt'], ['orc_spear', 'warg'], ['orc_shaman', 'warg'], ['warg', 'orc_spear'], ['berserker']], boss: 'grukk' },
  { id: 'swamp', name: 'Mirewood Swamp', theme: 'swamp', lvl: '36-50', desc: 'Poison everywhere. Witches heal, wisps snipe from afar, and the Hydra Matriarch spits venom.',
    slots: [['swamp_troll'], ['pspider'], ['wisp', 'witch'], ['croc'], ['croc', 'witch']], boss: 'hydra' },
  { id: 'desert', name: 'Sunscorch Ruins', theme: 'desert', lvl: '50-65', desc: 'Ancient ruins in the dunes. Mummies drain life, scarabs shrug off blows, the Pharaoh raises the dead.',
    slots: [['scorpion'], ['nomad'], ['mummy', 'wraith'], ['scarab'], ['wraith', 'mummy']], boss: 'pharaoh' },
  { id: 'roost', name: "Dragon's Roost", theme: 'cave', lvl: '65+', desc: 'A volcanic cave. Dragons breathe fire in wide cones; Ashwing the Elder rules them all. Endless tiers await.',
    slots: [['hatchling'], ['imp'], ['golem', 'imp'], ['dragon'], ['dragon_lord']], boss: 'ashwing' },
];
const ZONE_IDX = {}; ZONES.forEach((z, i) => { ZONE_IDX[z.id] = i; z.idx = i; });
function zoneWaves(zi) {
  const z = ZONES[zi];
  return WAVE_TPL.map((w, wi) => w.map(([slot, n], j) => slot === 'B' ? [z.boss, n] : [z.slots[slot][(wi + j) % z.slots[slot].length], n]));
}
