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

const SKILLS = ['sword', 'axe', 'club', 'dist', 'shield', 'ml'];
const SKILL_NAMES = { sword: 'Sword Fighting', axe: 'Axe Fighting', club: 'Club Fighting', dist: 'Distance Fighting', shield: 'Shielding', ml: 'Magic Level' };

// ===================== Vocations =====================
const VOCS = {
  knight: {
    name: 'Knight', color: '#d0d4dc',
    desc: 'Frontline melee fighter. Most HP, cheap melee & shielding training, can taunt monsters off friends.',
    hpLv: 15, mpLv: 5, hpRegen: 2, mpRegen: 1,
    mult: { sword: 1, axe: 1, club: 1, dist: 2.5, shield: 1, ml: 4 },
    start: { weapon: 'short_sword', shield: 'wooden_shield', body: 'leather_armor', head: 'leather_helmet' },
    startSkills: {}
  },
  paladin: {
    name: 'Paladin', color: '#e8d27a',
    desc: 'Ranged fighter with spears & bows. Balanced HP/mana, holy shots and a support heal.',
    hpLv: 10, mpLv: 15, hpRegen: 1.5, mpRegen: 2,
    mult: { sword: 1.6, axe: 1.6, club: 1.6, dist: 1, shield: 1.3, ml: 2 },
    start: { weapon: 'spear', shield: 'wooden_shield', body: 'leather_armor', legs: 'leather_legs' },
    startSkills: { ml: 1 }
  },
  sorcerer: {
    name: 'Sorcerer', color: '#8fa8ff',
    desc: 'Glass cannon. Huge mana pool, devastating fire & energy spells, wands.',
    hpLv: 5, mpLv: 30, hpRegen: 1, mpRegen: 3,
    mult: { sword: 3, axe: 3, club: 3, dist: 3, shield: 1.8, ml: 1 },
    start: { weapon: 'spark_wand', body: 'leather_armor', feet: 'leather_boots' },
    startSkills: { ml: 2 }
  },
  druid: {
    name: 'Druid', color: '#7fe0a0',
    desc: 'Healer & nature caster. Heals the whole party, ice and earth spells, rods.',
    hpLv: 5, mpLv: 30, hpRegen: 1, mpRegen: 3,
    mult: { sword: 3, axe: 3, club: 3, dist: 3, shield: 1.8, ml: 1 },
    start: { weapon: 'frost_rod', body: 'leather_armor', feet: 'leather_boots' },
    startSkills: { ml: 2 }
  }
};

const SLOTS = ['head', 'neck', 'body', 'weapon', 'shield', 'legs', 'ring', 'feet'];
const SLOT_NAMES = { head: 'Head', neck: 'Amulet', body: 'Armor', weapon: 'Weapon', shield: 'Shield', legs: 'Legs', ring: 'Ring', feet: 'Boots' };

// ===================== Items =====================
// icon: [template, palette]  (templates live in sprites.js)
const P_IRON = { w: '#e4e8f0', W: '#9aa2b0' }, P_STEEL = { w: '#f4f8ff', W: '#b8c4d8' }, P_DARK = { w: '#a0a0b4', W: '#5c5c6c' };
const P_GOLD = { w: '#ffe890', W: '#d0a030' }, P_RUNE = { w: '#c8f0ff', W: '#5090d0' }, P_RED = { w: '#ffb0a0', W: '#b04030' };
const wpn = (p, g = '#c9a040') => Object.assign({ g, G: '#7a5a20', h: '#6b4423', H: '#3e2512' }, p);
const arm = (a, A) => ({ a, A });

const ITEMS = {
  // ---- swords
  dagger:      { name: 'Dagger', slot: 'weapon', kind: 'sword', atk: 8, value: 6, price: 25, icon: ['dagger', wpn(P_IRON, '#8a6a3a')] },
  short_sword: { name: 'Short Sword', slot: 'weapon', kind: 'sword', atk: 11, value: 15, price: 80, icon: ['sword', wpn(P_IRON)] },
  sabre:       { name: 'Sabre', slot: 'weapon', kind: 'sword', atk: 14, value: 40, price: 220, icon: ['sword', wpn(P_STEEL)] },
  longsword:   { name: 'Longsword', slot: 'weapon', kind: 'sword', atk: 18, value: 120, icon: ['sword', wpn(P_DARK, '#d0d0d0')] },
  runeblade:   { name: 'Runeblade', slot: 'weapon', kind: 'sword', atk: 27, value: 800, icon: ['sword', wpn(P_RUNE, '#60d0ff')], rare: true },
  // ---- axes
  hand_axe:    { name: 'Hand Axe', slot: 'weapon', kind: 'axe', atk: 11, value: 12, price: 80, icon: ['axe', wpn(P_IRON)] },
  hatchet:     { name: 'Hatchet', slot: 'weapon', kind: 'axe', atk: 14, value: 35, price: 220, icon: ['axe', wpn(P_STEEL)] },
  battle_axe:  { name: 'Battle Axe', slot: 'weapon', kind: 'axe', atk: 19, value: 130, icon: ['axe', wpn(P_DARK)] },
  gorehorn_axe:{ name: "Gorehorn's Cleaver", slot: 'weapon', kind: 'axe', atk: 28, value: 900, icon: ['axe', wpn(P_RED, '#ff6040')], rare: true },
  // ---- clubs
  club:        { name: 'Club', slot: 'weapon', kind: 'club', atk: 9, value: 5, price: 25, icon: ['club', { w: '#a07040', W: '#6b4423', h: '#6b4423', H: '#3e2512' }] },
  mace:        { name: 'Mace', slot: 'weapon', kind: 'club', atk: 14, value: 40, price: 220, icon: ['club', wpn(P_IRON)] },
  morning_star:{ name: 'Morning Star', slot: 'weapon', kind: 'club', atk: 19, value: 130, icon: ['club', wpn(P_DARK)] },
  // ---- distance
  spear:       { name: 'Spear', slot: 'weapon', kind: 'dist', atk: 13, range: 4, value: 8, price: 50, icon: ['spear', wpn(P_IRON)] },
  short_bow:   { name: 'Short Bow', slot: 'weapon', kind: 'dist', atk: 17, range: 6, twoHand: true, value: 60, price: 320, icon: ['bow', { h: '#8b5a2b', t: '#e8e0c8' }] },
  crossbow:    { name: 'Crossbow', slot: 'weapon', kind: 'dist', atk: 23, range: 6, twoHand: true, value: 220, icon: ['bow', { h: '#5a3a20', t: '#c0c0c0' }] },
  // ---- wands & rods (magic auto attack, scale with magic level)
  spark_wand:  { name: 'Spark Wand', slot: 'weapon', kind: 'wand', dmg: [6, 13], range: 5, color: '#c080ff', value: 20, price: 100, icon: ['wand', { h: '#5a3a6a', G: '#c080ff', g: '#f0d0ff' }] },
  frost_rod:   { name: 'Frost Rod', slot: 'weapon', kind: 'wand', dmg: [6, 13], range: 5, color: '#80d8ff', value: 20, price: 100, icon: ['wand', { h: '#4a5a6a', G: '#60c8ff', g: '#e0f8ff' }] },
  ember_wand:  { name: 'Ember Wand', slot: 'weapon', kind: 'wand', dmg: [12, 23], range: 5, color: '#ff8040', value: 160, price: 900, icon: ['wand', { h: '#6a2a1a', G: '#ff7030', g: '#ffe0a0' }] },
  moss_rod:    { name: 'Moss Rod', slot: 'weapon', kind: 'wand', dmg: [12, 23], range: 5, color: '#80e060', value: 160, price: 900, icon: ['wand', { h: '#3a4a2a', G: '#70d050', g: '#e0ffd0' }] },
  // ---- head
  leather_helmet: { name: 'Leather Helmet', slot: 'head', arm: 1, value: 5, price: 30, icon: ['helmet', arm('#a0703a', '#6b4423')] },
  chain_helmet:   { name: 'Chain Helmet', slot: 'head', arm: 2, value: 25, price: 150, icon: ['helmet', arm('#c8ccd4', '#80848c')] },
  iron_helmet:    { name: 'Iron Helmet', slot: 'head', arm: 3, value: 80, icon: ['helmet', arm('#9aa2b0', '#50545c')] },
  horned_helm:    { name: 'Horned Helm', slot: 'head', arm: 4, hp: 40, value: 500, icon: ['helmet', arm('#b04030', '#601a10')], rare: true },
  // ---- body
  leather_armor:  { name: 'Leather Armor', slot: 'body', arm: 3, value: 10, price: 60, icon: ['armor', arm('#a0703a', '#6b4423')] },
  studded_armor:  { name: 'Studded Armor', slot: 'body', arm: 4, value: 40, price: 250, icon: ['armor', arm('#8a6a4a', '#c0c0c0')] },
  chain_armor:    { name: 'Chain Armor', slot: 'body', arm: 6, value: 120, icon: ['armor', arm('#c8ccd4', '#80848c')] },
  scale_armor:    { name: 'Scale Armor', slot: 'body', arm: 8, value: 300, icon: ['armor', arm('#70a070', '#3a5a3a')], rare: true },
  mage_robe:      { name: 'Mage Robe', slot: 'body', arm: 2, mp: 40, value: 150, price: 700, icon: ['armor', arm('#4050c0', '#202870')] },
  // ---- legs
  leather_legs:   { name: 'Leather Legs', slot: 'legs', arm: 1, value: 5, price: 30, icon: ['legs', arm('#a0703a', '#6b4423')] },
  studded_legs:   { name: 'Studded Legs', slot: 'legs', arm: 2, value: 30, price: 150, icon: ['legs', arm('#8a6a4a', '#c0c0c0')] },
  chain_legs:     { name: 'Chain Legs', slot: 'legs', arm: 3, value: 90, icon: ['legs', arm('#c8ccd4', '#80848c')] },
  // ---- feet
  leather_boots:  { name: 'Leather Boots', slot: 'feet', arm: 1, value: 5, price: 30, icon: ['boots', arm('#a0703a', '#5a3a1a')] },
  swift_boots:    { name: 'Swift Boots', slot: 'feet', arm: 1, spd: 0.4, value: 400, icon: ['boots', arm('#60c0e0', '#205070')], rare: true },
  // ---- shields
  wooden_shield:  { name: 'Wooden Shield', slot: 'shield', def: 8, value: 5, price: 40, icon: ['shield', { s: '#6b4423', S: '#a0703a', c: '#c0c0c0' }] },
  studded_shield: { name: 'Studded Shield', slot: 'shield', def: 12, value: 30, price: 220, icon: ['shield', { s: '#5a3a1a', S: '#8a6a4a', c: '#e0e0e0' }] },
  brass_shield:   { name: 'Brass Shield', slot: 'shield', def: 16, value: 90, icon: ['shield', { s: '#8a6020', S: '#d0a040', c: '#fff0a0' }] },
  tome:           { name: 'Spellbook', slot: 'shield', def: 4, mp: 30, value: 120, price: 500, icon: ['book', { b: '#6a2040', B: '#3a1020', p: '#f0e8d0', g: '#e0c060' }] },
  // ---- neck & ring
  bronze_amulet:  { name: 'Bronze Amulet', slot: 'neck', arm: 1, hp: 15, value: 80, price: 400, icon: ['amulet', { c: '#c0a070', g: '#a06020', G: '#e09040' }] },
  garnet_amulet:  { name: 'Garnet Amulet', slot: 'neck', hp: 30, mp: 30, value: 300, icon: ['amulet', { c: '#e0d080', g: '#700a20', G: '#e03050' }], rare: true },
  life_ring:      { name: 'Life Ring', slot: 'ring', hpR: 2, mpR: 2, value: 120, price: 600, icon: ['ring', { r: '#d0b040', G: '#40e060', g: '#c0ffc0' }] },
  swift_ring:     { name: 'Swift Ring', slot: 'ring', spd: 0.3, value: 150, icon: ['ring', { r: '#c0c8d0', G: '#40a0ff', g: '#c0e0ff' }], rare: true },
  // ---- consumables
  health_potion:  { name: 'Health Potion', use: 'hp', value: 15, price: 40, icon: ['potion', { c: '#8a6a4a', g: '#d0d8e0', L: '#d02020', l: '#ff8080' }] },
  mana_potion:    { name: 'Mana Potion', use: 'mp', value: 15, price: 40, icon: ['potion', { c: '#8a6a4a', g: '#d0d8e0', L: '#2040d0', l: '#80a0ff' }] },
  // ---- creature products (sell them!)
  cheese:      { name: 'Cheese', junk: true, value: 2, icon: ['cheese', { y: '#f0d040', Y: '#c09a20' }] },
  snake_skin:  { name: 'Snake Skin', junk: true, value: 8, icon: ['pelt', { p: '#60a040', P: '#3a6a2a' }] },
  spider_silk: { name: 'Spider Silk', junk: true, value: 10, icon: ['pelt', { p: '#f0f0f0', P: '#b0b0c0' }] },
  meat:        { name: 'Meat', junk: true, value: 3, icon: ['meat', { m: '#c04040', M: '#802020', b: '#f0e0d0' }] },
  wolf_paw:    { name: 'Wolf Paw', junk: true, value: 12, icon: ['pelt', { p: '#909090', P: '#505050' }] },
  goblin_ear:  { name: 'Goblin Ear', junk: true, value: 8, icon: ['meat', { m: '#90b040', M: '#506020', b: '#c0d080' }] },
  troll_hair:  { name: 'Troll Hair', junk: true, value: 10, icon: ['pelt', { p: '#6a4a2a', P: '#3a2a1a' }] },
  bone:        { name: 'Bone', junk: true, value: 4, icon: ['bone', { b: '#f0ead8', B: '#b0a890' }] },
  orc_tooth:   { name: 'Orc Tooth', junk: true, value: 15, icon: ['bone', { b: '#f0f0c0', B: '#a0a060' }] },
  mino_horn:   { name: 'Minotaur Horn', junk: true, value: 30, icon: ['bone', { b: '#e0d0a0', B: '#806040' }] },
};
for (const id in ITEMS) ITEMS[id].id = id;

const SHOP_LIST = ['health_potion', 'mana_potion', 'dagger', 'club', 'short_sword', 'hand_axe', 'spear', 'sabre', 'hatchet', 'mace', 'short_bow',
  'spark_wand', 'frost_rod', 'ember_wand', 'moss_rod', 'leather_helmet', 'chain_helmet', 'leather_armor', 'studded_armor', 'mage_robe',
  'leather_legs', 'studded_legs', 'leather_boots', 'wooden_shield', 'studded_shield', 'tome', 'bronze_amulet', 'life_ring'];

function itemDesc(it) {
  const p = [];
  if (it.atk) p.push('Atk ' + it.atk);
  if (it.dmg) p.push('Dmg ' + it.dmg[0] + '-' + it.dmg[1]);
  if (it.range) p.push('Range ' + it.range);
  if (it.twoHand) p.push('two-handed');
  if (it.kind) p.push({ sword: 'sword', axe: 'axe', club: 'club', dist: 'distance', wand: 'magic' }[it.kind]);
  if (it.def) p.push('Def ' + it.def);
  if (it.arm) p.push('Arm ' + it.arm);
  if (it.hp) p.push('+' + it.hp + ' HP');
  if (it.mp) p.push('+' + it.mp + ' Mana');
  if (it.spd) p.push('+' + Math.round(it.spd * 100 / 3) + '% speed');
  if (it.hpR) p.push('regen +' + it.hpR + ' HP/MP');
  if (it.use === 'hp') p.push('restores health');
  if (it.use === 'mp') p.push('restores mana');
  if (it.junk) p.push('creature product');
  return p.join(', ');
}

// ===================== Spells =====================
// pow: which formula scales the spell (see spellPow).  kind decides behaviour.
const SPELLS = {
  mend:      { name: 'Mend', words: 'Mend!', vocs: 'all', lvl: 1, mana: 20, cd: 1.5, price: 0, kind: 'heal', pow: 'magic', base: [10, 16], mul: [2, 3.2], color: '#7fd8ff', desc: 'Heals yourself.' },
  swift:     { name: 'Swiftness', words: 'Swift Feet!', vocs: 'all', lvl: 5, mana: 40, cd: 15, price: 300, kind: 'buff', buff: 'haste', dur: 8, durLv: 2, color: '#ffffff', desc: '+40% movement speed for 8s (+2s per spell level).' },
  // knight
  crush:     { name: 'Crushing Blow', words: 'Crush!', vocs: ['knight'], lvl: 2, mana: 15, cd: 2, price: 150, kind: 'target', range: 1, pow: 'melee', mul: [1.4, 2.1], phys: true, color: '#ff5050', desc: 'A brutal strike on your adjacent target.' },
  challenge: { name: 'Challenge', words: 'Face me!', vocs: ['knight'], lvl: 4, mana: 30, cd: 8, price: 300, kind: 'taunt', r: 3, color: '#ffb040', desc: 'Forces every monster within 3 sqm to attack you.' },
  whirl:     { name: 'Whirlwind', words: 'Whirlwind!', vocs: ['knight'], lvl: 6, mana: 40, cd: 6, price: 600, kind: 'aoeSelf', r: 1, pow: 'melee', mul: [1.0, 1.6], phys: true, color: '#ff7060', desc: 'Hits every monster next to you.' },
  ironskin:  { name: 'Iron Skin', words: 'Iron Skin!', vocs: ['knight'], lvl: 10, mana: 60, cd: 20, price: 1200, kind: 'buff', buff: 'guard', dur: 6, durLv: 1, color: '#c0c8d8', desc: 'Take 40% less damage for 6s (+1s per spell level).' },
  // paladin
  holyshot:  { name: 'Holy Shot', words: 'Holy Shot!', vocs: ['paladin'], lvl: 2, mana: 20, cd: 2, price: 150, kind: 'target', range: 6, pow: 'dist', mul: [1.4, 2.2], color: '#fff080', desc: 'Fires a blessed bolt at your target.' },
  blessed:   { name: 'Blessed Touch', words: 'Bless!', vocs: ['paladin'], lvl: 5, mana: 50, cd: 4, price: 400, kind: 'healAlly', range: 6, pow: 'holy', base: [15, 25], mul: [2, 3], color: '#fff080', desc: 'Heals the most wounded party member within 6 sqm.' },
  arrowrain: { name: 'Arrow Rain', words: 'Arrow Rain!', vocs: ['paladin'], lvl: 7, mana: 60, cd: 8, price: 700, kind: 'aoeTarget', range: 6, r: 2, pow: 'dist', mul: [0.9, 1.5], phys: true, color: '#e0d0a0', desc: 'Showers arrows on everything within 2 sqm of your target.' },
  // sorcerer
  firebolt:  { name: 'Fire Bolt', words: 'Fire Bolt!', vocs: ['sorcerer'], lvl: 2, mana: 20, cd: 2, price: 150, kind: 'target', range: 6, pow: 'magic', mul: [1.6, 2.6], color: '#ff8030', desc: 'Hurls a bolt of fire at your target.' },
  arc:       { name: 'Arc Lightning', words: 'Arc!', vocs: ['sorcerer'], lvl: 5, mana: 35, cd: 4, price: 450, kind: 'chain', range: 6, jumps: 2, pow: 'magic', mul: [1.2, 2.0], color: '#c080ff', desc: 'Lightning that jumps to 2 more monsters (+1 jump at spell level 3 and 5).' },
  manaward:  { name: 'Mana Ward', words: 'Ward!', vocs: ['sorcerer', 'druid'], lvl: 6, mana: 30, cd: 30, price: 600, kind: 'buff', buff: 'ward', dur: 12, durLv: 2, color: '#6080ff', desc: 'Damage drains mana before health for 12s (+2s per spell level).' },
  inferno:   { name: 'Inferno', words: 'Inferno!', vocs: ['sorcerer'], lvl: 8, mana: 70, cd: 8, price: 900, kind: 'aoeSelf', r: 2, pow: 'magic', mul: [1.3, 2.2], color: '#ff6020', desc: 'Engulfs everything within 2 sqm in flames.' },
  // druid
  iceshard:  { name: 'Ice Shard', words: 'Ice Shard!', vocs: ['druid'], lvl: 2, mana: 20, cd: 2, price: 150, kind: 'target', range: 6, pow: 'magic', mul: [1.5, 2.4], color: '#80e0ff', desc: 'Launches a shard of ice at your target.' },
  soothe:    { name: 'Soothing Light', words: 'Soothe!', vocs: ['druid'], lvl: 3, mana: 40, cd: 3, price: 250, kind: 'healAlly', range: 7, pow: 'magic', base: [15, 25], mul: [2.4, 3.6], color: '#a0ffa0', desc: 'Heals the most wounded party member within 7 sqm.' },
  quake:     { name: 'Earthquake', words: 'Quake!', vocs: ['druid'], lvl: 6, mana: 60, cd: 8, price: 700, kind: 'aoeSelf', r: 2, pow: 'magic', mul: [1.1, 1.9], slow: 3, color: '#b09060', desc: 'Damages and slows everything within 2 sqm for 3s.' },
  grove:     { name: 'Grove Blessing', words: 'Grove!', vocs: ['druid'], lvl: 8, mana: 90, cd: 6, price: 900, kind: 'massHeal', r: 4, pow: 'magic', base: [10, 20], mul: [1.8, 2.8], color: '#80ff80', desc: 'Heals every party member within 4 sqm.' },
};
const SPELL_MAX = 5;
const spellAllowed = (id, voc) => SPELLS[id].vocs === 'all' || SPELLS[id].vocs.includes(voc);
function spellUpCost(id, lv) { const s = SPELLS[id]; return Math.round((s.price || 120) * 0.5 * lv + 80 * lv * lv); }
function spellCd(id, lv) { return SPELLS[id].cd * (1 - 0.06 * (lv - 1)); }

// ===================== Progression formulas =====================
function levelCost(L) { return Math.round(30 * Math.pow(L, 1.7)); }
function skillCost(C, sk) {
  const m = VOCS[C.voc].mult[sk], v = C.skills[sk];
  return sk === 'ml' ? Math.round(25 * m * Math.pow(1.22, v)) : Math.round(12 * m * Math.pow(1.1, v - 10));
}
function cstats(C) {
  const v = VOCS[C.voc] || VOCS.knight;
  let arm = 0, def = 0, hp = 0, mp = 0, spd = 0, hpR = 0, mpR = 0;
  for (const s in C.equip) {
    const it = ITEMS[C.equip[s]]; if (!it) continue;
    arm += it.arm || 0; def += it.def || 0; hp += it.hp || 0; mp += it.mp || 0; spd += it.spd || 0; hpR += it.hpR || 0; mpR += it.mpR || 0;
  }
  return {
    maxHp: 65 + v.hpLv * C.level + hp, maxMp: 10 + v.mpLv * C.level + mp, arm, def,
    speed: 2.6 + C.level * 0.04 + spd,
    hpR: v.hpRegen + C.level * 0.05 + hpR, mpR: v.mpRegen + C.level * 0.08 + C.skills.ml * 0.1 + mpR,
    weapon: ITEMS[C.equip.weapon] || null
  };
}
function weaponRange(w) { return w && w.range ? w.range : 1; }
function autoDmgRange(C) {
  const w = ITEMS[C.equip.weapon] || { kind: 'club', atk: 5 };
  if (w.kind === 'wand') { const k = 1 + C.skills.ml * 0.04 + C.level * 0.01; return [Math.round(w.dmg[0] * k), Math.round(w.dmg[1] * k)]; }
  const sk = C.skills[w.kind];
  const max = w.atk * (sk + 8) / 16 + C.level * 0.3;
  return [Math.ceil(max * 0.4), Math.round(max)];
}
function spellPow(C, p) {
  const L = C.level * 0.25, s = C.skills, w = ITEMS[C.equip.weapon], watk = (w && w.atk) || 5;
  if (p === 'holy') return L + s.ml * 1.4 + s.dist * 0.3 + 4;
  if (p === 'dist') return L + s.dist * 0.8 + watk * 0.5;
  if (p === 'melee') { const k = w && ['sword', 'axe', 'club'].includes(w.kind) ? w.kind : 'club'; return L + s[k] * 0.8 + watk * 0.5; }
  return L + s.ml * 1.5 + 4; // magic
}
function spellRange(id, C, lv) {
  const s = SPELLS[id], sc = 1 + 0.15 * (lv - 1), pw = spellPow(C, s.pow || 'magic');
  if (!s.mul) return null;
  const b = s.base || [0, 0];
  return [Math.round((b[0] + s.mul[0] * pw) * sc), Math.round((b[1] + s.mul[1] * pw) * sc)];
}

// ===================== Monsters =====================
const MONS = {
  rat:      { name: 'Rat', hp: 20, exp: 5, atk: [1, 6], arm: 0, spd: 2.0, gold: [0, 4], loot: [['cheese', .3]] },
  cave_rat: { name: 'Cave Rat', hp: 30, exp: 9, atk: [2, 8], arm: 1, spd: 2.1, gold: [0, 6], loot: [['cheese', .35]] },
  snake:    { name: 'Snake', hp: 22, exp: 8, atk: [1, 8], arm: 0, spd: 1.8, gold: [0, 3], loot: [['snake_skin', .2]] },
  spider:   { name: 'Spider', hp: 26, exp: 9, atk: [2, 8], arm: 1, spd: 2.4, gold: [0, 4], loot: [['spider_silk', .2]] },
  wolf:     { name: 'Wolf', hp: 38, exp: 15, atk: [2, 11], arm: 1, spd: 2.9, gold: [0, 0], loot: [['meat', .4], ['wolf_paw', .15]] },
  bug:      { name: 'Bug', hp: 32, exp: 11, atk: [2, 9], arm: 3, spd: 2.0, gold: [0, 5], loot: [] },
  goblin:   { name: 'Goblin', hp: 45, exp: 20, atk: [2, 8], arm: 2, spd: 2.3, gold: [2, 10], ranged: { range: 3, dmg: [3, 10], cd: 2.2, color: '#b0b0b0' },
              loot: [['dagger', .08], ['short_sword', .04], ['goblin_ear', .2], ['leather_helmet', .05]] },
  troll:    { name: 'Troll', hp: 60, exp: 24, atk: [4, 14], arm: 3, spd: 2.2, gold: [3, 12],
              loot: [['hand_axe', .06], ['spear', .06], ['leather_legs', .06], ['leather_boots', .06], ['troll_hair', .15], ['studded_shield', .02]] },
  skeleton: { name: 'Skeleton', hp: 55, exp: 28, atk: [4, 13], arm: 4, spd: 2.0, gold: [2, 10],
              loot: [['bone', .4], ['mace', .04], ['chain_helmet', .04], ['club', .08]] },
  orc:      { name: 'Orc', hp: 80, exp: 34, atk: [5, 17], arm: 5, spd: 2.3, gold: [5, 18],
              loot: [['orc_tooth', .2], ['sabre', .05], ['studded_armor', .05], ['studded_legs', .05], ['hatchet', .04], ['health_potion', .08]] },
  minotaur: { name: 'Minotaur', hp: 130, exp: 65, atk: [6, 22], arm: 6, spd: 2.4, gold: [8, 30],
              loot: [['mino_horn', .25], ['brass_shield', .04], ['chain_armor', .04], ['chain_legs', .04], ['longsword', .03], ['battle_axe', .03],
                     ['morning_star', .03], ['crossbow', .02], ['iron_helmet', .03], ['mana_potion', .1], ['health_potion', .1]] },
  gorehorn: { name: 'Gorehorn', boss: true, hp: 1000, exp: 600, atk: [12, 40], arm: 8, spd: 2.2, gold: [150, 250],
              stomp: { r: 2, dmg: [10, 30], cd: 7 },
              loot: [['horned_helm', .5], ['gorehorn_axe', .4], ['runeblade', .25], ['swift_boots', .2], ['scale_armor', .3], ['garnet_amulet', .3], ['swift_ring', .2], ['mage_robe', .25]] },
};

// ===================== Zones / waves =====================
const ZONES = {
  rook: {
    name: 'Rookguard', map: 'rook',
    desc: 'A small island meadow. Rats, wolves and trolls pour in from every road — and something big lurks in the north.',
    waves: [
      [['rat', 6]],
      [['rat', 5], ['snake', 3]],
      [['cave_rat', 6], ['spider', 3]],
      [['wolf', 5], ['bug', 3]],
      [['goblin', 5], ['wolf', 3]],
      [['troll', 6], ['goblin', 3]],
      [['skeleton', 6], ['troll', 4]],
      [['orc', 6], ['skeleton', 3]],
      [['minotaur', 3], ['orc', 5]],
      [['gorehorn', 1], ['minotaur', 4]],
    ],
    next: 'The Mainland (coming soon)'
  }
};
function tierMul(t) { return { hp: 1 + 0.6 * t, dmg: 1 + 0.35 * t, exp: 1 + 0.5 * t, gold: 1 + 0.5 * t }; }
