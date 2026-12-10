'use strict';
// All art is generated at startup: 16x16 pixel maps scaled x2 with a 1px dark outline (32px "tibia-like" sprites).
function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function addOutline(c, col) {
  const x = c.getContext('2d'), W = c.width, H = c.height, d = x.getImageData(0, 0, W, H), a = d.data, out = [];
  for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) {
    if (a[(y * W + i) * 4 + 3]) continue;
    const op = (xx, yy) => xx >= 0 && yy >= 0 && xx < W && yy < H && a[(yy * W + xx) * 4 + 3] > 0;
    if (op(i - 1, y) || op(i + 1, y) || op(i, y - 1) || op(i, y + 1)) out.push(i, y);
  }
  x.fillStyle = col;
  for (let k = 0; k < out.length; k += 2) x.fillRect(out[k], out[k + 1], 1, 1);
}
// rows: array of 16-char strings, pal: char->color.  Returns canvas (16*sc+2)^2
function art(rows, pal, sc = 2, outline = '#101010') {
  const c = mkCanvas(Math.ceil(16 * sc) + 2, Math.ceil(16 * sc) + 2), x = c.getContext('2d');
  rows.forEach((r, j) => {
    for (let i = 0; i < 16; i++) {
      const ch = r[i]; if (!ch || ch === '.') continue;
      const col = pal[ch]; if (!col) continue;
      x.fillStyle = col; x.fillRect(1 + Math.floor(i * sc), 1 + Math.floor(j * sc), Math.ceil(sc), Math.ceil(sc));
    }
  });
  if (outline) addOutline(c, outline);
  return c;
}
function darken(c, rgba) {
  const d = mkCanvas(c.width, c.height), x = d.getContext('2d');
  x.drawImage(c, 0, 0); x.globalCompositeOperation = 'source-atop'; x.fillStyle = rgba; x.fillRect(0, 0, d.width, d.height);
  return d;
}

// ===================== Creatures =====================
const HUMAN = [
  '................',
  '.....hhhhhh.....',
  '....hhhhhhhh....',
  '....hssssssh....',
  '....sesssses....',
  '.....ssssss.....',
  '...abbbbbbbba...',
  '..babbbbbbbbab..',
  '..b.bbbaabbb.b..',
  '..s.bbbbbbbb.s..',
  '....BBBBBBBB....',
  '....llllllll....',
  '....lll..lll....',
  '....lll..lll....',
  '...ffff..ffff...',
  '................'];
const HEADS = {
  knight:   { 2: '....hhhhhhhh....', 3: '....hhhhhhhh....', 4: '....hesssseh....' },
  sorcerer: { 0: '.......hh.......', 1: '......hhhh......', 2: '..hhhhhhhhhhhh..' },
  paladin:  { 1: '....hhhhhhhh....', 2: '...hhhhhhhhhh...', 3: '...hhssssssh....' },
  druid:    {},
  minotaur: { 0: '..x..........x..', 1: '..xx.hhhhhh.xx..', 2: '...xhhhhhhhhx...' },
  skeleton: { 1: '.....ssssss.....', 2: '....ssssssss....', 3: '....ssssssss....', 5: '.....sBsBsB.....' },
  goblin:   { 1: '................', 2: '.....hhhhhh.....', 3: '..s.hssssssh.s..' },
};
const OUTFIT = {
  knight:   { h: '#a8b0bc', s: '#e8b890', e: '#202020', a: '#d0a840', b: '#8c95a3', B: '#4a5060', l: '#5a4030', f: '#2a2018' },
  paladin:  { h: '#3a7a34', s: '#e8b890', e: '#202020', a: '#d8b050', b: '#4a8a40', B: '#6b4423', l: '#7a5a34', f: '#3a2a18' },
  sorcerer: { h: '#2a3fa0', s: '#e8b890', e: '#202020', a: '#f0d040', b: '#3550c8', B: '#1d2c78', l: '#24369a', f: '#1a1a2a' },
  druid:    { h: '#7a5a30', s: '#e8b890', e: '#202020', a: '#d8c080', b: '#3d8a5a', B: '#22553a', l: '#2c6a48', f: '#3a2a18' },
};
const WEAPON_OVL = {
  sword: [[14, 2, 'W'], [14, 3, 'W'], [14, 4, 'W'], [14, 5, 'W'], [14, 6, 'W'], [14, 7, 'W'], [13, 8, 'G'], [14, 8, 'G'], [15, 8, 'G'], [14, 9, 'H']],
  axe:   [[14, 3, 'H'], [14, 4, 'H'], [14, 5, 'H'], [14, 6, 'H'], [14, 7, 'H'], [14, 8, 'H'], [15, 2, 'W'], [15, 3, 'W'], [15, 4, 'W'], [15, 5, 'W'], [14, 2, 'W']],
  club:  [[14, 5, 'H'], [14, 6, 'H'], [14, 7, 'H'], [14, 8, 'H'], [13, 3, 'W'], [14, 3, 'W'], [15, 3, 'W'], [13, 4, 'W'], [14, 4, 'W'], [15, 4, 'W']],
  spear: [[14, 0, 'W'], [14, 1, 'W'], [14, 2, 'H'], [14, 3, 'H'], [14, 4, 'H'], [14, 5, 'H'], [14, 6, 'H'], [14, 7, 'H'], [14, 8, 'H'], [14, 10, 'H'], [14, 11, 'H']],
  bow:   [[14, 2, 'H'], [15, 3, 'H'], [15, 4, 'H'], [15, 5, 'H'], [15, 6, 'H'], [15, 7, 'H'], [15, 8, 'H'], [15, 9, 'H'], [15, 10, 'H'], [14, 11, 'H'], [14, 3, 'T'], [14, 4, 'T'], [14, 5, 'T'], [14, 6, 'T'], [14, 7, 'T'], [14, 8, 'T'], [14, 10, 'T']],
  wand:  [[14, 5, 'G'], [14, 6, 'H'], [14, 7, 'H'], [14, 8, 'H']],
};
const SHIELD_OVL = [[1, 7], [2, 7], [3, 7], [1, 8], [2, 8], [3, 8], [1, 9], [2, 9], [3, 9], [1, 10], [2, 10], [3, 10], [2, 11]];

function humanRows(head) {
  const r = HUMAN.slice(); const o = HEADS[head] || {};
  for (const k in o) r[k] = o[k];
  return r;
}
const PCACHE = {};
function playerSprite(voc, weaponId, shieldId) {
  const key = voc + '|' + weaponId + '|' + shieldId;
  if (PCACHE[key]) return PCACHE[key];
  const rows = humanRows(voc).map(s => s.split(''));
  const pal = Object.assign({}, OUTFIT[voc] || OUTFIT.knight);
  const w = ITEMS[weaponId];
  if (w) {
    const ip = w.icon[1];
    let kind = w.kind; if (kind === 'dist') kind = w.twoHand ? 'bow' : 'spear';
    pal.W = ip.w || ip.W || '#d0d0d0'; pal.G = ip.G || ip.g || '#c9a040'; pal.H = ip.h || '#6b4423'; pal.T = ip.t || '#e0e0e0';
    if (kind === 'wand') pal.G = w.color;
    for (const [x, y, ch] of WEAPON_OVL[kind] || []) rows[y][x] = ch;
  }
  const sh = ITEMS[shieldId];
  if (sh) {
    pal.Z = sh.icon[1].S || sh.icon[1].b || '#8a6a4a';
    for (const [x, y] of SHIELD_OVL) rows[y][x] = 'Z';
  }
  const c = art(rows.map(r => r.join('')), pal);
  PCACHE[key] = { img: c, dead: darken(c, 'rgba(20,20,30,0.55)') };
  return PCACHE[key];
}

const MON_ART = {
  rat: ['................', '................', '................', '................', '................', '................',
    '...........pp...', '.......gggggpp..', '.....ggggggggeg.', '...gggggggggggggn', '.t.ggggggggggggg.', 't..GGGGGGGGGGG..',
    '.t..f.f....f.f..', '..tt............', '................', '................'],
  snake: ['................', '................', '................', '................', '................', '..........ggg...',
    '.........ggegg..', '.........gggg.rr', '..........gg....', '....ggggggggg...', '...gyyyyyyyygg..', '..gg.......gg...',
    '..ggggggggggg...', '...yyyyyyyyy....', '................', '................'],
  spider: ['................', '................', '................', '..L..........L..', '...L..bbbb..L...', '....L.bbbb.L....',
    '.LL..bbbbbb..LL.', '...LLbbbbbbLL...', '.LL.bbBBBBbb.LL.', '...LbbBBBBbbL...', '..L.bbbbbbbb.L..', '.L...brrrrb...L.',
    '.....bbbbbb.....', '................', '................', '................'],
  wolf: ['................', '................', '................', '................', '..........g..g..', '..........gggg..',
    '.........ggeggg.', '.g.......ggggggn', '..gggggggggggg..', '...ggggggggggg..', '...gGGGGGGGGGg..', '...gg.g...g.gg..',
    '...gg.g...g.gg..', '...ff.f...f.ff..', '................', '................'],
  bug: ['................', '................', '................', '................', '................', '.......kk.......',
    '......kkkk......', '..L.bbbbbbbb.L..', '...bbbBbbBbbb...', '.L.bbbBbbBbbb.L.', '...bbbBbbBbbb...', '..L.bbbbbbbb.L..',
    '.....bbbbbb.....', '................', '................', '................'],
  blob: ['................', '................', '................', '................', '................', '......gggg......',
    '....gggggggg....', '...gGGgggggggg..', '..gGgggeggeggg..', '..ggggggggggggg.', '..gggggggggggggg', '..Ggggggggggggg.',
    '...GGggggggggG..', '....GGGGGGGGG...', '................', '................'],
  worm: ['................', '................', '................', '................', '................', '................',
    '..........ww....', '.........wwew...', '...ww...wwwww...', '..wWWw.wWWwW....', '.wWwwWwWwwW.....', '.wwWwwWwwW......',
    '..wwwwwwww......', '................', '................', '................'],
  scorpion: ['................', '....ss..........', '...sSs..........', '......s.........', '......ss........', '.......ss.......',
    '.p...sssss...p..', 'pp..sSSSSSs..pp.', '.pssSSSSSSSssp..', '...sSSeSSeSs....', '..L.sSSSSSs.L...', '.L.L.sssss.L.L..',
    '.....L...L......', '................', '................', '................'],
  dragon: ['................', '...ww......ww...', '..wWWw....wWWw..', '.wWWWWw..wWWWWw.', '..wWWWWwwWWWWw..', '....ggggggggg.hh',
    '...gggggggggghe.', '..ggGGGGGGGgggh.', '.tggGGGGGGGgg...', 'tt.gggggggggg...', '...gg.gg.gg.gg..', '...ff.ff.ff.ff..',
    '................', '................', '................', '................'],
  croc: ['................', '................', '................', '................', '................', '................',
    '.........gggge..', '..gggggggggggggn', 't.gGgGgGgGgggwww', 'tggggggggggggg..', '.GGGGGGGGGGGG...', '..g.g....g.g....',
    '................', '................', '................', '................'],
  wisp: ['................', '................', '.......w........', '......wWw.......', '.....wWYWw......', '....wWYYYWw.....',
    '....wWYYYWw.....', '.....wWYWw......', '......wWw.......', '.......w........', '......w.w.......', '.....w...w......',
    '................', '................', '................', '................'],
};
const MON_PAL = {
  rat:      ['rat', { g: '#8a8a8a', G: '#5a5a5a', p: '#e0a0a0', e: '#101010', n: '#ff9090', t: '#d09090', f: '#d09090' }],
  cave_rat: ['rat', { g: '#6a5a4a', G: '#3a2a20', p: '#c08080', e: '#ff3030', n: '#d07070', t: '#b07070', f: '#b07070' }],
  snake:    ['snake', { g: '#4a9a3a', y: '#d0d060', e: '#ff2020', r: '#ff3030' }],
  spider:   ['spider', { b: '#4a3a30', B: '#7a5a3a', L: '#2a2018', r: '#ff3030' }],
  wolf:     ['wolf', { g: '#8a8a90', G: '#5a5a60', e: '#ffd040', n: '#202020', f: '#404040' }],
  bug:      ['bug', { b: '#8a5a2a', B: '#4a2a10', k: '#3a2a1a', L: '#2a1a0a' }],
  goblin:   ['human:goblin', { h: '#5a4a2a', s: '#90b040', e: '#ff2020', a: '#6a5a3a', b: '#7a6a3a', B: '#4a3a1a', l: '#5a4a2a', f: '#3a2a18' }],
  troll:    ['human', { h: '#3a2a18', s: '#7aa050', e: '#202020', a: '#5a4a2a', b: '#8a6a3a', B: '#4a3a1a', l: '#6a5030', f: '#3a2a18' }],
  skeleton: ['human:skeleton', { h: '#f0ead8', s: '#f0ead8', e: '#101010', a: '#d0c8b0', b: '#e0d8c0', B: '#404040', l: '#e0d8c0', f: '#c0b8a0' }],
  orc:      ['human', { h: '#303030', s: '#6a8a5a', e: '#ff2020', a: '#a02020', b: '#505860', B: '#303038', l: '#4a3a2a', f: '#2a2018' }],
  minotaur: ['human:minotaur', { x: '#f0e8d0', h: '#6a4020', s: '#8a5a30', e: '#ff2020', a: '#a08040', b: '#7a4a28', B: '#3a2010', l: '#5a3818', f: '#2a1808' }],
  gorehorn: ['human:minotaur', { x: '#ffffff', h: '#3a1010', s: '#6a2020', e: '#ffff40', a: '#e0b040', b: '#702020', B: '#200808', l: '#401010', f: '#100404' }],
  // ---- sewers
  sewer_rat: ['rat', { g: '#7a6a5a', G: '#4a3a2a', p: '#b08070', e: '#ffd020', n: '#c07060', t: '#a06050', f: '#a06050' }],
  rot_grub:  ['worm', { w: '#c8c070', W: '#8a8030', e: '#301010' }],
  slime:     ['blob', { g: '#70e050', G: '#309020', e: '#103010' }],
  bandit:    ['human:paladin', { h: '#3a3a40', s: '#d0a080', e: '#202020', a: '#a08040', b: '#5a4a3a', B: '#2a2018', l: '#3a3a40', f: '#1a1a1a' }],
  ghoul:     ['human', { h: '#4a5a40', s: '#8a9a70', e: '#ff3030', a: '#5a4a3a', b: '#6a6a58', B: '#3a3a30', l: '#5a5a48', f: '#2a2a20' }],
  rat_king:  ['rat', { g: '#6a4a8a', G: '#3a2050', p: '#ffd040', e: '#ff2020', n: '#ff8080', t: '#a080c0', f: '#ffd040' }],
  // ---- orc fortress
  orc_grunt: ['human', { h: '#303030', s: '#6a8a5a', e: '#ff2020', a: '#806040', b: '#6a5a40', B: '#3a3020', l: '#4a3a2a', f: '#2a2018' }],
  orc_spear: ['human', { h: '#5a4020', s: '#6a8a5a', e: '#ff2020', a: '#c0a060', b: '#7a6040', B: '#4a3020', l: '#4a3a2a', f: '#2a2018' }],
  orc_shaman:['human:druid', { h: '#c0c0c0', s: '#6a8a5a', e: '#40ff40', a: '#40c080', b: '#3a6a5a', B: '#1a3a2a', l: '#2a4a3a', f: '#1a2018' }],
  warg:      ['wolf', { g: '#4a4a50', G: '#2a2a30', e: '#ff3030', n: '#101010', f: '#202020' }],
  berserker: ['human', { h: '#a03020', s: '#5a7a4a', e: '#ff2020', a: '#c0c0c0', b: '#7a3020', B: '#3a1008', l: '#4a2a1a', f: '#1a1008' }],
  grukk:     ['human:minotaur', { x: '#c0c0c0', h: '#202020', s: '#4a6a3a', e: '#ff2020', a: '#ffd040', b: '#5a2020', B: '#200808', l: '#3a2010', f: '#100404' }],
  // ---- swamp
  swamp_troll:['human', { h: '#2a3a18', s: '#5a8a40', e: '#ff4020', a: '#4a3a20', b: '#4a6a30', B: '#2a3a18', l: '#3a5028', f: '#1a2810' }],
  pspider:   ['spider', { b: '#3a6a20', B: '#a0e040', L: '#1a3010', r: '#ff3030' }],
  wisp:      ['wisp', { w: '#c0ffa0', W: '#60c040', Y: '#ffffe0' }],
  croc:      ['croc', { g: '#4a6a30', G: '#2a3a18', e: '#ffd020', n: '#203010', t: '#3a5a28', w: '#f0f0e0' }],
  witch:     ['human:sorcerer', { h: '#402050', s: '#90b080', e: '#ff40ff', a: '#a060c0', b: '#3a2048', B: '#1a0a20', l: '#2a1838', f: '#1a0a20' }],
  hydra:     ['snake', { g: '#2a6a3a', y: '#a0d060', e: '#ffd020', r: '#ff3030' }],
  // ---- desert
  scorpion:  ['scorpion', { s: '#c08030', S: '#805010', p: '#d09040', e: '#ff2020', L: '#603010' }],
  nomad:     ['human:paladin', { h: '#e0d0b0', s: '#c09070', e: '#202020', a: '#c04020', b: '#d0c0a0', B: '#806040', l: '#c0b090', f: '#5a3a20' }],
  mummy:     ['human:knight', { h: '#e0d8c0', s: '#e0d8c0', e: '#ff4020', a: '#b0a890', b: '#d8d0b8', B: '#908870', l: '#c8c0a8', f: '#a8a088' }],
  scarab:    ['bug', { b: '#2a9a9a', B: '#105858', k: '#ffd040', L: '#103030' }],
  wraith:    ['human:sorcerer', { h: '#a08040', s: '#f0e0a0', e: '#ff2000', a: '#e0c060', b: '#c0a060', B: '#806020' }],
  pharaoh:   ['human:sorcerer', { h: '#ffd040', s: '#c09060', e: '#40e0ff', a: '#40a0ff', b: '#f0e8d0', B: '#d0a020', l: '#e0d8c0', f: '#806010' }],
  // ---- dragon's roost
  hatchling: ['dragon', { w: '#90d060', W: '#508030', g: '#80c050', G: '#e0e080', h: '#f0f0e0', e: '#ff2020', t: '#508030', f: '#406020' }],
  imp:       ['human:goblin', { h: '#601010', s: '#d03020', e: '#ffff40', a: '#ff8020', b: '#a02010', B: '#501008', l: '#801810', f: '#300808' }],
  golem:     ['human:knight', { h: '#3a3030', s: '#ff7020', e: '#ffff60', a: '#ff9030', b: '#4a3a34', B: '#2a201c', l: '#3a302a', f: '#1a1410' }],
  dragon:    ['dragon', { w: '#4a8a30', W: '#2a5018', g: '#3a7a28', G: '#c0c060', h: '#f0f0e0', e: '#ffd020', t: '#2a5018', f: '#1a3010' }],
  dragon_lord:['dragon', { w: '#c03020', W: '#601010', g: '#b02818', G: '#ffc040', h: '#fff0d0', e: '#ffff40', t: '#601010', f: '#300808' }],
  ashwing:   ['dragon', { w: '#3a3a40', W: '#ff4010', g: '#2a2a30', G: '#ff8020', h: '#ffffff', e: '#ff2000', t: '#1a1a20', f: '#100808' }],
  // ---- frostpeak glacier
  ice_wolf:  ['wolf', { g: '#e0ecf8', G: '#90a8c8', e: '#40c0ff', n: '#203040', f: '#607890' }],
  frost_wisp:['wisp', { w: '#c0f0ff', W: '#4090d0', Y: '#ffffff' }],
  yeti:      ['human:minotaur', { x: '#c0d0e0', h: '#f0f4f8', s: '#c8d4e0', e: '#2060ff', a: '#a0b0c0', b: '#e8eef4', B: '#8898a8', l: '#d0dae4', f: '#707c88' }],
  ice_golem: ['human:knight', { h: '#80b0e0', s: '#c0e8ff', e: '#ffffff', a: '#e0f8ff', b: '#90c0e8', B: '#4070a0', l: '#80b0d8', f: '#305880' }],
  frost_witch:['human:sorcerer', { h: '#e0f0ff', s: '#c0d8f0', e: '#40a0ff', a: '#80c0ff', b: '#3060a0', B: '#102850', l: '#204070', f: '#102040' }],
  rimefang:  ['dragon', { w: '#e0f8ff', W: '#60a0d0', g: '#c0e0f8', G: '#ffffff', h: '#ffffff', e: '#2080ff', t: '#6090c0', f: '#305070' }],
  // ---- shadow crypt
  shade:     ['wisp', { w: '#6a5080', W: '#2a1840', Y: '#e0c0ff' }],
  bone_knight:['human:skeleton', { h: '#e0e0d0', s: '#e8e8d8', e: '#ff3030', a: '#6a6a7a', b: '#4a4a58', B: '#202028', l: '#d8d8c8', f: '#a0a090' }],
  vampire:   ['human', { h: '#101018', s: '#e0d8e0', e: '#ff1010', a: '#a01020', b: '#2a1020', B: '#100408', l: '#201018', f: '#100808' }],
  banshee:   ['human:sorcerer', { h: '#f0f0ff', s: '#d0d0e8', e: '#000000', a: '#c0c0e0', b: '#a0a0c8', B: '#606088', l: '#9090b8', f: '#606080' }],
  necromancer:['human:druid', { h: '#202020', s: '#c0c8b0', e: '#40ff40', a: '#40a040', b: '#2a2a30', B: '#101014', l: '#20202a', f: '#101010' }],
  pale_count:['human:sorcerer', { h: '#101010', s: '#f0e8f0', e: '#ff0020', a: '#c0a040', b: '#5a0a18', B: '#200408', l: '#300810', f: '#100204' }],
  // ---- demon citadel
  hellhound: ['wolf', { g: '#702010', G: '#3a0804', e: '#ffff40', n: '#ff6020', f: '#200404' }],
  fire_devil:['human:goblin', { h: '#300404', s: '#e04020', e: '#ffff60', a: '#ffa020', b: '#801008', B: '#400404', l: '#601008', f: '#200202' }],
  demon_skel:['human:skeleton', { h: '#d0a090', s: '#d8a898', e: '#ff4000', a: '#a05040', b: '#c09080', B: '#402018', l: '#c09080', f: '#806050' }],
  brute:     ['human:minotaur', { x: '#e0d0c0', h: '#401008', s: '#a04030', e: '#ffff40', a: '#606060', b: '#702818', B: '#300804', l: '#501808', f: '#200404' }],
  demon:     ['human:minotaur', { x: '#f0e0b0', h: '#200404', s: '#c02010', e: '#ffe020', a: '#ff6010', b: '#801008', B: '#300404', l: '#601008', f: '#200202' }],
  azgaroth:  ['human:minotaur', { x: '#ffd040', h: '#100202', s: '#600808', e: '#40ff40', a: '#ffd040', b: '#300404', B: '#ff3000', l: '#200202', f: '#ff6000' }],
  // ---- the abyss
  voidling:  ['blob', { g: '#8040e0', G: '#3a1080', e: '#ff80ff' }],
  void_worm: ['worm', { w: '#6040a0', W: '#2a1060', e: '#ff60ff' }],
  stalker:   ['spider', { b: '#3a2060', B: '#a060ff', L: '#1a0830', r: '#ff40ff' }],
  star_eye:  ['wisp', { w: '#ffc0ff', W: '#a040c0', Y: '#ffffff' }],
  abyss_dragon:['dragon', { w: '#6030a0', W: '#200840', g: '#4a2080', G: '#ff80ff', h: '#f0e0ff', e: '#ff40ff', t: '#200840', f: '#100420' }],
  hunger:    ['blob', { g: '#300860', G: '#ff40ff', e: '#ffffff' }],
  // ---- quest monsters
  ronin:     ['human:knight', { h: '#202020', s: '#e0b890', e: '#101010', a: '#e0e0e8', b: '#3a3a5a', B: '#1a1a2a', l: '#2a2a40', f: '#101010' }],
  ronin_master:['human:knight', { h: '#f0f0f0', s: '#e0b890', e: '#ff2020', a: '#ffffff', b: '#a01010', B: '#400404', l: '#202020', f: '#101010' }],
  sentinel:  ['human:knight', { h: '#c0e0ff', s: '#e0f0ff', e: '#ffffff', a: '#ffffff', b: '#a0c8e8', B: '#6088b0', l: '#90b8d8', f: '#506880' }],
  stone_guard:['human:knight', { h: '#6a6a70', s: '#8a8a90', e: '#ffd040', a: '#a0a0a8', b: '#7a7a80', B: '#4a4a50', l: '#6a6a70', f: '#3a3a40' }],
  vault_imp: ['human:goblin', { h: '#300404', s: '#c03020', e: '#ffff40', a: '#ff6020', b: '#701008', B: '#300404', l: '#501008', f: '#200202' }],
  vault_fiend:['human:minotaur', { x: '#e0d0b0', h: '#300404', s: '#902018', e: '#ffd020', a: '#a0a0a0', b: '#601008', B: '#200404', l: '#401008', f: '#200202' }],
  chamber_demon:['human:minotaur', { x: '#fff0c0', h: '#200404', s: '#d02818', e: '#ffff40', a: '#ff8020', b: '#901008', B: '#300404', l: '#701008', f: '#200202' }],
  chamber_flame:['wisp', { w: '#ffa040', W: '#e03010', Y: '#fff0a0' }],
};
// sprite scale (pixels per art pixel): 2 = normal 32px creature, bosses bigger
const MON_SCALE = { dragon: 2.5, dragon_lord: 2.5, golem: 2.25, croc: 2.25, berserker: 2.25, yeti: 2.25, ice_golem: 2.25, brute: 2.25, demon: 2.5,
  abyss_dragon: 2.5, chamber_demon: 2.5, sentinel: 2.5, vault_fiend: 2.25 };
const MSPR = {};
function buildMonsterSprites() {
  for (const t in MON_PAL) {
    const [tpl, pal] = MON_PAL[t];
    let rows; if (tpl.startsWith('human')) rows = humanRows(tpl.split(':')[1]); else rows = MON_ART[tpl];
    const sc = MONS[t] && MONS[t].boss ? 3 : (MON_SCALE[t] || 2);
    const c = art(rows, pal, sc);
    MSPR[t] = { img: c, dead: darken(c, 'rgba(40,0,0,0.6)'), sc, ext: c.width - 34 };
  }
}

// ===================== Item icons =====================
const ICON_ART = {
  sword: ['................', '.............ww.', '............wWw.', '...........wWw..', '..........wWw...', '.........wWw....', '........wWw.....',
    '.......wWw......', '..gg..wWw.......', '...gGwWw........', '....gGw.........', '....hgGg........', '...hhh.gg.......', '..hhh...........', '..gg............', '................'],
  dagger: ['................', '................', '................', '................', '...........ww...', '..........wWw...', '.........wWw....',
    '........wWw.....', '...gg..wWw......', '....gGwWw.......', '.....gGw........', '.....hgGg.......', '....hhh.gg......', '...hh...........', '................', '................'],
  axe: ['................', '.........WWW....', '........WwwwW...', '.......WwwwwwW..', '......hWwwwwwW..', '.....hhWwwwwW...', '....hh..WWWW....',
    '...hh...........', '..hh............', '.hh.............', 'hh..............', 'H...............', '................', '................', '................', '................'],
  club: ['................', '..........WWW...', '.........WwwwW..', '........WwwwwwW.', '........WwwwwwW.', '.........WwwwW..', '........hhWWW...',
    '.......hh.......', '......hh........', '.....hh.........', '....hh..........', '...hh...........', '..HH............', '................', '................', '................'],
  spear: ['..............ww', '.............wWw', '............wWw.', '...........hh...', '..........hh....', '.........hh.....', '........hh......',
    '.......hh.......', '......hh........', '.....hh.........', '....hh..........', '...hh...........', '..hh............', '.hh.............', '................', '................'],
  bow: ['......thh.......', '......t.hh......', '......t..hh.....', '......t...h.....', '......t...hh....', '......t....h....', '......t....h....',
    '......t....h....', '......t....h....', '......t...hh....', '......t...h.....', '......t..hh.....', '......t.hh......', '......thh.......', '................', '................'],
  wand: ['................', '............GG..', '...........GgGG.', '...........GGG..', '..........hh....', '.........hh.....', '........hh......',
    '.......hh.......', '......hh........', '.....hh.........', '....hh..........', '...hh...........', '................', '................', '................', '................'],
  helmet: ['................', '................', '................', '.....aaaaaa.....', '....aAAAAAAa....', '...aAAAAAAAAa...', '...aAAAAAAAAa...',
    '...aAaaaaaaAa...', '...aA......Aa...', '...aA......Aa...', '...aa......aa...', '................', '................', '................', '................', '................'],
  armor: ['................', '................', '....aa....aa....', '...aAAa..aAAa...', '..aAAAAaaAAAAa..', '..aAAAAAAAAAAa..', '..aaAAAAAAAAaa..',
    '....aAAAAAAa....', '....aAAAAAAa....', '....aAAAAAAa....', '....aAAAAAAa....', '....aaaaaaaa....', '................', '................', '................', '................'],
  legs: ['................', '................', '....aaaaaaaa....', '....aAAAAAAa....', '....aAAaaAAa....', '....aAAa.aAAa...', '....aAAa.aAAa...',
    '....aAAa.aAAa...', '....aAAa.aAAa...', '....aAAa.aAAa...', '....aaaa.aaaa...', '................', '................', '................', '................', '................'],
  boots: ['................', '................', '................', '................', '....aaa...aaa...', '....aAa...aAa...', '....aAa...aAa...',
    '....aAa...aAa...', '....aAaa..aAaa..', '...aAAAa.aAAAa..', '...aaaaa.aaaaa..', '................', '................', '................', '................', '................'],
  shield: ['................', '.....ssssss.....', '...ssSSSSSSss...', '..sSSSSSSSSSSs..', '..sSSSSccSSSSs..', '.sSSSSccccSSSSs.', '.sSSSSccccSSSSs.',
    '.sSSSSSccSSSSSs.', '..sSSSSSSSSSSs..', '..sSSSSSSSSSSs..', '...ssSSSSSSss...', '.....ssssss.....', '................', '................', '................', '................'],
  book: ['................', '................', '...BBBBBBBBB....', '...BbbbbbbbbB...', '...BbbggggbbBp..', '...BbbgbbgbbBp..', '...BbbggggbbBp..',
    '...BbbbbbbbbBp..', '...BbbbbbbbbBp..', '...BbbbbbbbbBp..', '...BBBBBBBBBBp..', '....pppppppppp..', '................', '................', '................', '................'],
  amulet: ['................', '....c......c....', '.....c....c.....', '......c..c......', '.......cc.......', '......gGGg......', '.....gGGGGg.....',
    '.....gGGGGg.....', '......gGGg......', '.......gg.......', '................', '................', '................', '................', '................', '................'],
  ring: ['................', '................', '................', '.......gG.......', '......GGGG......', '.......GG.......', '.....rr..rr.....',
    '....r......r....', '....r......r....', '....r......r....', '.....rr..rr.....', '.......rr.......', '................', '................', '................', '................'],
  potion: ['................', '.......cc.......', '.......cc.......', '......gccg......', '......g..g......', '.....gLLLLg.....', '....gLlLLLLg....',
    '....gLlLLLLg....', '....gLLLLLLg....', '....gLLLLLLg....', '.....gLLLLg.....', '......gggg......', '................', '................', '................', '................'],
  cheese: ['................', '................', '................', '................', '.........yy.....', '.......yyyyy....', '.....yyyyyyyy...',
    '...yyyyyyyyyyy..', '...YyYYyyYYyYy..', '...YYYyYYYYyYY..', '...YYYYYYYYYYY..', '................', '................', '................', '................', '................'],
  meat: ['................', '................', '................', '................', '.....mmmmm......', '....mmMmmmm.....', '...mmmmmMmmm....',
    '...mmMmmmmmmbb..', '...mmmmmMmmmbbb.', '....mmmmmmm.bb..', '.....mmmmm......', '................', '................', '................', '................', '................'],
  pelt: ['................', '................', '................', '....pp....pp....', '...pPPp..pPPp...', '...pPPPppPPPp...', '....pPPPPPPp....',
    '...pPPPPPPPPp...', '...pPPPPPPPPp...', '....pPPPPPPp....', '...pp.pppp.pp...', '................', '................', '................', '................', '................'],
  bone: ['................', '................', '................', '..bb............', '.bBbb...........', '..bbBb..........', '....bBb.........',
    '.....bBb........', '......bBb.......', '.......bBb......', '........bBbb....', '.........bBbB...', '..........bbBb..', '...........bb...', '................', '................'],
  coin: ['................', '................', '................', '.....gggggg.....', '....gYYYYYYg....', '...gYYgggYYYg...', '...gYgYYYYYYg...',
    '...gYgYYYYYYg...', '...gYYgggYYYg...', '....gYYYYYYg....', '.....gggggg.....', '................', '................', '................', '................', '................'],
};
// rune: a stone tablet with an 8x8 symbol in the middle
const RUNE_SYM = {
  arrow: ['.....ccc', '......cc', '.....c.c', '....c...', '.c.c....', '..c.....', '.c.c....', 'c.......'],
  cross: ['...cc...', '...cc...', '...cc...', 'cccccccc', 'cccccccc', '...cc...', '...cc...', '...cc...'],
  flame: ['...c....', '..cc....', '..ccc.c.', '.cccccc.', '.cccccc.', 'cccccccc', '.cccccc.', '..cccc..'],
  ball:  ['..cccc..', '.cccccc.', 'cccccccc', 'cccccccc', 'cccccccc', 'cccccccc', '.cccccc.', '..cccc..'],
  star:  ['c..cc..c', '.c.cc.c.', '..cccc..', 'cccccccc', 'cccccccc', '..cccc..', '.c.cc.c.', 'c..cc..c'],
  wall:  ['cccccccc', 'c..c...c', 'cccccccc', 'c...c..c', 'cccccccc', 'c..c...c', 'cccccccc', '........'],
  skull: ['.cccccc.', 'cccccccc', 'c..cc..c', 'c..cc..c', 'cccccccc', '.cc..cc.', '.cccccc.', '.c.cc.c.'],
};
function runeRows(sym) {
  const rows = ['................', '...ssssssssss...'];
  for (let y = 2; y < 14; y++) rows.push('..sSSSSSSSSSSs..');
  rows.push('...ssssssssss...', '................');
  const s = RUNE_SYM[sym] || RUNE_SYM.ball;
  for (let j = 0; j < 8; j++) { const r = rows[4 + j].split(''); for (let i = 0; i < 8; i++) if (s[j][i] === 'c') r[4 + i] = 'c'; rows[4 + j] = r.join(''); }
  return rows;
}
const ICON = {}, ICONC = {};
function buildIcons() {
  for (const id in ITEMS) {
    const [tpl, pal] = ITEMS[id].icon;
    ICONC[id] = art(tpl === 'rune' ? runeRows(ITEMS[id].sym) : ICON_ART[tpl], pal);
    ICON[id] = ICONC[id].toDataURL();
  }
  ICONC.gold = art(ICON_ART.coin, { g: '#a07010', Y: '#ffd040' });
  ICON.gold = ICONC.gold.toDataURL();
}

// ===================== Tiles & map objects =====================
// Every hunting zone has a theme: floor, path, pool (blocking liquid), wall colours and decorations.
const THEMES = {
  meadow: { floor: ['#3d7a2a', ['#4a8f34', '#346b22', '#559c3c', '#2e5e1e']], path: ['#8a6b40', ['#9a7a4a', '#7a5c34', '#6a4e2a', '#a8885a']],
            pool: ['#2a5a9a', '#3a70b8', '#5a90d8'], wall: ['#7c7c86', '#5e5e68', '#9a9aa4', '#3a3a42'], deco: ['tree', 'tree', 'bush', 'rock'], flowers: true },
  sewer:  { floor: ['#4e4e48', ['#585852', '#444440', '#5e5e56']], path: ['#5e5a50', ['#6a665a', '#52504a']], tiles: true,
            pool: ['#2e4a30', '#3a5e38', '#5a8a40'], wall: ['#6a5444', '#4e3e32', '#8a7060', '#32281e'], deco: ['barrel', 'rock', 'crate'] },
  fort:   { floor: ['#7a6440', ['#86704a', '#6c5838', '#90784e']], path: ['#8a6a40', ['#7a5a34', '#9a7a4a']], planks: true,
            pool: ['#3a3a3a', '#4a4a4a', '#6a6a6a'], wall: ['#7a5430', '#5a3a1e', '#9a7040', '#3a2410'], palisade: true, deco: ['crate', 'barrel', 'rock', 'tree'] },
  swamp:  { floor: ['#3e5a2c', ['#4a6834', '#344c24', '#56743a', '#2c4220']], path: ['#5a5034', ['#665c3c', '#4a4228']],
            pool: ['#40602a', '#5a7e34', '#9ab850'], wall: ['#4a5a3a', '#34422a', '#62744c', '#22301a'], deco: ['deadtree', 'bush', 'deadtree', 'rock'] },
  desert: { floor: ['#d4b474', ['#dcc084', '#c8a868', '#e4cc90']], path: ['#b89a68', ['#c4a674', '#a88a5a']], tiles: true,
            pool: ['#2a7aa0', '#40a0c8', '#80d0f0'], wall: ['#c8a868', '#a88a50', '#e8cc90', '#7a6030'], deco: ['cactus', 'ruin', 'rock'] },
  cave:   { floor: ['#3e3436', ['#463a3c', '#342c2e', '#4e4244']], path: ['#4a3a30', ['#564434', '#3e3028']],
            pool: ['#c03008', '#ff6010', '#ffc040'], lava: true, wall: ['#5a4a4a', '#3e3232', '#7a6464', '#241c1c'], deco: ['crystal', 'rock', 'rock'] },
  ice:    { floor: ['#d8e8f4', ['#e8f2fa', '#c4d8ea', '#f4faff', '#b8cce0']], path: ['#a8bcd0', ['#b4c8dc', '#98acc0']],
            pool: ['#2a5a8a', '#4080b0', '#a0d8ff'], wall: ['#9ab4cc', '#7088a4', '#d0e4f4', '#4a607a'], deco: ['icecrystal', 'rock', 'deadtree'] },
  crypt:  { floor: ['#3a3a40', ['#444450', '#30303a', '#4a4a54']], path: ['#4a4650', ['#54505a', '#403c46']], tiles: true,
            pool: ['#203a20', '#2e5a2a', '#70c050'], wall: ['#4a4a54', '#34343c', '#6a6a74', '#1e1e24'], deco: ['grave', 'pillar', 'grave', 'rock'] },
  hell:   { floor: ['#4a2420', ['#562a24', '#3e1e1a', '#62322a']], path: ['#2e2224', ['#3a2a2c', '#241a1c']], tiles: true,
            pool: ['#c03008', '#ff6010', '#ffc040'], lava: true, wall: ['#2e2628', '#1e181a', '#4a3e40', '#100c0c'], deco: ['obelisk', 'crystal', 'rock'] },
  void:   { floor: ['#1c1428', ['#241a34', '#16101e', '#2c2040']], path: ['#2a2038', ['#342844', '#221a2e']],
            pool: ['#05030a', '#2a1050', '#ffffff'], wall: ['#3a2a50', '#24183a', '#5a4478', '#100a1a'], deco: ['voidcrystal', 'obelisk', 'rock'] },
};
// ---- generated content: tinted copies of the base themes and monsters (see BANDS in data.js)
function hexRgb(h) {
  if (h.startsWith('hsl')) { const c = mkCanvas(1, 1), x = c.getContext('2d'); x.fillStyle = h; x.fillRect(0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2]]; }
  h = h.replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); return [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16));
}
function tint(hex, to, amt) {
  if (typeof hex !== 'string' || (hex[0] !== '#' && !hex.startsWith('hsl'))) return hex;
  const a = hexRgb(hex), b = hexRgb(to);
  return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * amt).toString(16).padStart(2, '0')).join('');
}
const tintDeep = (o, to, amt) => Array.isArray(o) ? o.map(v => tintDeep(v, to, amt)) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, tintDeep(v, to, amt)])) : tint(o, to, amt);
BANDS.forEach((B, b) => BASE_THEMES.forEach(th => { THEMES[th + '_' + b] = Object.assign(tintDeep(THEMES[th], B.tint, B.amt * 0.8), { deco: THEMES[th].deco }); }));
for (const id in GEN_MONS) { const { base, band } = GEN_MONS[id], B = BANDS[band]; MON_PAL[id] = [MON_PAL[base][0], tintDeep(MON_PAL[base][1], B.tint, B.amt)]; if (MON_SCALE[base]) MON_SCALE[id] = MON_SCALE[base]; }
for (const id in MON_DEFS) { const l = MON_DEFS[id].look; if (l && !MON_PAL[id]) { MON_PAL[id] = [MON_PAL[l[0]][0], tintDeep(MON_PAL[l[0]][1], l[1], l[2])]; if (MON_SCALE[l[0]]) MON_SCALE[id] = MON_SCALE[l[0]]; } }
const TILES = {};
function speckle(x, r, base, cols, n) {
  x.fillStyle = base; x.fillRect(0, 0, T, T);
  for (let i = 0; i < n; i++) { x.fillStyle = cols[Math.floor(r() * cols.length)]; x.fillRect(Math.floor(r() * T), Math.floor(r() * T), r() < .3 ? 2 : 1, 1 + (r() < .4 ? 1 : 0)); }
}
function obj(w, h, ox, oy, draw, outline) { const c = mkCanvas(w, h), x = c.getContext('2d'); draw(x); if (outline) addOutline(c, outline); return { img: c, ox, oy }; }
function buildThemeTiles(id, th, r) {
  const F = TILES[id + '_f'] = [], P = TILES[id + '_p'] = [], W = TILES[id + '_w'] = [];
  for (let v = 0; v < 4; v++) {
    let c = mkCanvas(T, T), x = c.getContext('2d');
    speckle(x, r, th.floor[0], th.floor[1], 70);
    if (th.flowers && v === 3) { x.fillStyle = '#f0e060'; x.fillRect(8, 9, 2, 2); x.fillStyle = '#ffffff'; x.fillRect(22, 20, 2, 2); x.fillStyle = '#e06060'; x.fillRect(14, 25, 2, 2); }
    if (th.tiles) { x.fillStyle = 'rgba(0,0,0,0.18)'; x.fillRect(0, 31, 32, 1); x.fillRect(31, 0, 1, 32); x.fillRect(0, 15, 32, 1); x.fillRect(v % 2 ? 10 : 20, 0, 1, 15); x.fillRect(v % 2 ? 22 : 6, 16, 1, 15); }
    F.push(c);
    c = mkCanvas(T, T); x = c.getContext('2d');
    speckle(x, r, th.path[0], th.path[1], 60);
    if (th.planks) { x.fillStyle = 'rgba(0,0,0,0.25)'; for (let k = 0; k < 4; k++) x.fillRect(0, k * 8 + 7, 32, 1); x.fillRect(v * 7 % 32, 0, 1, 8); x.fillRect((v * 7 + 13) % 32, 8, 1, 8); }
    P.push(c);
    c = mkCanvas(T, T); x = c.getContext('2d');
    x.fillStyle = th.pool[0]; x.fillRect(0, 0, T, T);
    for (let k = 0; k < 7; k++) { x.fillStyle = th.pool[1]; x.fillRect(r() * 28 | 0, r() * 30 | 0, 4 + (r() * 6 | 0), 2); }
    x.fillStyle = th.pool[2]; for (let k = 0; k < 3; k++) x.fillRect(r() * 28 | 0, r() * 30 | 0, 3, 1);
    W.push(c);
  }
  // wall block: top face + a dark south/east side so the field edge reads clearly as a raised barrier
  const [top, line, hi, side] = th.wall;
  TILES['wall_' + id] = obj(40, 40, -8, -8, w => {
    w.fillStyle = side; w.fillRect(8, 8, 32, 32);
    w.fillStyle = top; w.fillRect(0, 0, 32, 32);
    w.fillStyle = line;
    if (th.palisade) { for (let xx = 0; xx < 32; xx += 8) w.fillRect(xx + 7, 0, 1, 32); w.fillStyle = hi; for (let xx = 0; xx < 32; xx += 8) w.fillRect(xx + 1, 0, 2, 32); }
    else for (let yy = 0; yy < 32; yy += 8) { w.fillRect(0, yy + 7, 32, 1); for (let xx = (yy / 8) % 2 ? 4 : 12; xx < 32; xx += 16) w.fillRect(xx, yy, 1, 8); }
    w.fillStyle = hi; w.fillRect(0, 0, 32, 1); w.fillRect(0, 0, 1, 32);
    w.fillStyle = '#000'; w.fillRect(31, 0, 1, 32); w.fillRect(0, 31, 32, 1);
  });
}
function buildTiles() {
  const r = rng(77);
  for (const id in THEMES) buildThemeTiles(id, THEMES[id], r);
  // temple floors
  TILES.stone = []; TILES.carpet = [];
  for (let v = 0; v < 4; v++) {
    const c = mkCanvas(T, T), x = c.getContext('2d');
    speckle(x, r, '#7a7a82', ['#86868e', '#6c6c74', '#909098'], 40);
    x.fillStyle = '#5a5a62'; x.fillRect(0, 31, 32, 1); x.fillRect(31, 0, 1, 32); x.fillRect(0, 15, 32, 1); x.fillRect(v % 2 ? 10 : 20, 0, 1, 15); x.fillRect(v % 2 ? 22 : 6, 16, 1, 15);
    x.fillStyle = '#9a9aa2'; x.fillRect(0, 0, 32, 1); x.fillRect(0, 16, 32, 1);
    TILES.stone.push(c);
  }
  const c = mkCanvas(T, T), x = c.getContext('2d');
  speckle(x, r, '#8a1e22', ['#9a2a2e', '#7a161a'], 30);
  x.fillStyle = '#d0a840'; x.fillRect(0, 0, 32, 2); x.fillRect(0, 30, 32, 2);
  TILES.carpet.push(c);
  TILES.wall_temple = TILES.wall_meadow;

  // ---- decorations (drawn with up-left elevation like the classic 2D MMO look)
  TILES.tree = obj(64, 64, -30, -34, t => {
    t.fillStyle = 'rgba(0,0,0,0.25)'; t.beginPath(); t.ellipse(44, 58, 16, 6, 0, 0, 7); t.fill();
    t.fillStyle = '#5a3a1a'; t.fillRect(38, 36, 10, 24); t.fillStyle = '#3e2610'; t.fillRect(44, 36, 4, 24); t.fillStyle = '#7a5428'; t.fillRect(39, 38, 2, 18);
    const blob = (cx, cy, rr, col) => { t.fillStyle = col; t.beginPath(); t.arc(cx, cy, rr, 0, 7); t.fill(); };
    const tr = rng(5);
    blob(40, 26, 20, '#1e4a14'); blob(30, 24, 14, '#1e4a14'); blob(50, 22, 13, '#1e4a14');
    blob(38, 23, 17, '#2e6a1e'); blob(29, 21, 11, '#2e6a1e'); blob(48, 19, 11, '#2e6a1e');
    blob(34, 17, 9, '#3e8a2a'); blob(44, 14, 7, '#3e8a2a');
    for (let i = 0; i < 40; i++) { t.fillStyle = tr() < .5 ? '#4f9e34' : '#245416'; t.fillRect(20 + tr() * 40 | 0, 6 + tr() * 34 | 0, 2, 2); }
  }, 'rgba(10,20,5,0.8)');
  TILES.deadtree = obj(64, 64, -30, -34, t => {
    t.fillStyle = 'rgba(0,0,0,0.25)'; t.beginPath(); t.ellipse(44, 58, 14, 5, 0, 0, 7); t.fill();
    t.strokeStyle = '#4a3a28'; t.lineWidth = 6; t.beginPath(); t.moveTo(42, 60); t.lineTo(42, 30); t.lineTo(30, 14); t.moveTo(42, 34); t.lineTo(54, 18); t.moveTo(42, 44); t.lineTo(28, 34); t.stroke();
    t.strokeStyle = '#6a5438'; t.lineWidth = 2; t.beginPath(); t.moveTo(40, 58); t.lineTo(40, 32); t.stroke();
    t.fillStyle = '#5a7a3a'; [[28, 14], [54, 18], [28, 34], [46, 26]].forEach(([a, b]) => { t.fillRect(a - 3, b, 6, 6); t.fillRect(a - 1, b + 6, 2, 6); });
  }, '#141008');
  TILES.rock = obj(40, 40, -6, -8, k => {
    k.fillStyle = 'rgba(0,0,0,0.25)'; k.beginPath(); k.ellipse(22, 34, 14, 5, 0, 0, 7); k.fill();
    k.fillStyle = '#6a6a70'; k.beginPath(); k.moveTo(6, 32); k.lineTo(10, 14); k.lineTo(20, 8); k.lineTo(31, 12); k.lineTo(36, 30); k.closePath(); k.fill();
    k.fillStyle = '#8a8a92'; k.beginPath(); k.moveTo(10, 16); k.lineTo(20, 9); k.lineTo(29, 13); k.lineTo(22, 20); k.lineTo(12, 22); k.closePath(); k.fill();
    k.fillStyle = '#4a4a50'; k.beginPath(); k.moveTo(36, 30); k.lineTo(31, 12); k.lineTo(26, 22); k.lineTo(24, 32); k.closePath(); k.fill();
  }, '#202024');
  TILES.bush = obj(40, 40, -6, -8, b => {
    b.fillStyle = 'rgba(0,0,0,0.25)'; b.beginPath(); b.ellipse(22, 34, 13, 5, 0, 0, 7); b.fill();
    const bb = (cx, cy, rr, col) => { b.fillStyle = col; b.beginPath(); b.arc(cx, cy, rr, 0, 7); b.fill(); };
    bb(20, 24, 11, '#1e5a1a'); bb(14, 22, 8, '#2a7024'); bb(25, 20, 8, '#2a7024'); bb(18, 17, 6, '#3a8a30');
    b.fillStyle = '#e03030'; [[12, 20], [22, 16], [27, 24], [17, 27]].forEach(([a, c2]) => b.fillRect(a, c2, 2, 2));
  }, '#0e2a0a');
  TILES.barrel = obj(40, 40, -4, -10, b => {
    b.fillStyle = 'rgba(0,0,0,0.3)'; b.beginPath(); b.ellipse(22, 34, 12, 4, 0, 0, 7); b.fill();
    b.fillStyle = '#7a4a22'; b.fillRect(10, 8, 22, 26); b.fillStyle = '#9a6430'; b.fillRect(12, 8, 6, 26);
    b.fillStyle = '#3a3a3a'; b.fillRect(10, 12, 22, 2); b.fillRect(10, 28, 22, 2);
    b.fillStyle = '#5a3418'; b.beginPath(); b.ellipse(21, 8, 11, 4, 0, 0, 7); b.fill();
  }, '#1a1008');
  TILES.crate = obj(40, 40, -6, -8, b => {
    b.fillStyle = '#5a3a1a'; b.fillRect(12, 12, 24, 24);
    b.fillStyle = '#9a7040'; b.fillRect(6, 6, 24, 24); b.fillStyle = '#6a4a24';
    b.fillRect(6, 6, 24, 3); b.fillRect(6, 27, 24, 3); b.fillRect(6, 6, 3, 24); b.fillRect(27, 6, 3, 24);
    for (let k = 0; k < 18; k++) b.fillRect(8 + k, 8 + k, 3, 3);
  }, '#1a1008');
  TILES.cactus = obj(40, 48, -4, -18, b => {
    b.fillStyle = 'rgba(0,0,0,0.25)'; b.beginPath(); b.ellipse(22, 44, 10, 3, 0, 0, 7); b.fill();
    b.fillStyle = '#3a8a3a'; b.fillRect(16, 6, 10, 38); b.fillRect(6, 18, 6, 12); b.fillRect(6, 26, 10, 5); b.fillRect(30, 12, 6, 14); b.fillRect(26, 22, 8, 5);
    b.fillStyle = '#5ab05a'; b.fillRect(18, 6, 3, 38); b.fillStyle = '#f0f0c0'; for (let k = 0; k < 8; k++) b.fillRect(15 + (k % 2) * 12, 9 + k * 4, 1, 1);
  }, '#102010');
  TILES.ruin = obj(40, 56, -6, -26, p => {
    p.fillStyle = 'rgba(0,0,0,0.3)'; p.fillRect(10, 48, 28, 6);
    p.fillStyle = '#c8b080'; p.fillRect(6, 14, 22, 38); p.fillStyle = '#e0cc9c'; p.fillRect(8, 14, 6, 38); p.fillStyle = '#9a8458'; p.fillRect(24, 14, 4, 38);
    p.fillStyle = '#d8c090'; p.fillRect(2, 46, 30, 6); p.beginPath(); p.moveTo(6, 14); p.lineTo(14, 6); p.lineTo(20, 12); p.lineTo(28, 8); p.lineTo(28, 14); p.fill();
  }, '#2a2010');
  const crystal = (glow, a, b, c, d, line) => obj(40, 48, -4, -18, p => {
    p.fillStyle = glow; p.beginPath(); p.ellipse(20, 40, 14, 5, 0, 0, 7); p.fill();
    const sh = (x0, h, w, c1, c2) => { p.fillStyle = c1; p.beginPath(); p.moveTo(x0, 42); p.lineTo(x0 + w / 2, 42 - h); p.lineTo(x0 + w, 42); p.fill(); p.fillStyle = c2; p.beginPath(); p.moveTo(x0 + w / 2, 42 - h); p.lineTo(x0 + w, 42); p.lineTo(x0 + w / 2, 42); p.fill(); };
    sh(6, 22, 10, a, b); sh(14, 34, 12, c, d); sh(24, 18, 10, a, b);
  }, line);
  TILES.crystal = crystal('rgba(255,80,20,0.25)', '#ff7040', '#b03010', '#ff9060', '#c04020', '#200808');
  TILES.icecrystal = crystal('rgba(120,200,255,0.25)', '#c0ecff', '#5090c0', '#e8f8ff', '#70a8d8', '#102030');
  TILES.voidcrystal = crystal('rgba(200,80,255,0.3)', '#c070ff', '#5a1890', '#e0a0ff', '#7a30b0', '#10041a');
  TILES.grave = obj(40, 44, -6, -12, g => {
    g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(8, 36, 28, 6);
    g.fillStyle = '#6a6a72'; g.fillRect(10, 12, 18, 26); g.beginPath(); g.arc(19, 13, 9, Math.PI, 0); g.fill();
    g.fillStyle = '#8a8a94'; g.fillRect(12, 12, 4, 26);
    g.fillStyle = '#3a3a40'; g.fillRect(18, 14, 2, 12); g.fillRect(14, 18, 10, 2);
    g.fillStyle = '#4a3a2a'; g.fillRect(6, 36, 28, 4);
  }, '#141418');
  TILES.obelisk = obj(40, 64, -6, -34, o => {
    o.fillStyle = 'rgba(0,0,0,0.35)'; o.fillRect(8, 56, 28, 6);
    o.fillStyle = '#2a2230'; o.beginPath(); o.moveTo(8, 58); o.lineTo(13, 10); o.lineTo(19, 2); o.lineTo(25, 10); o.lineTo(30, 58); o.fill();
    o.fillStyle = '#463a50'; o.beginPath(); o.moveTo(13, 58); o.lineTo(15, 10); o.lineTo(19, 2); o.lineTo(19, 58); o.fill();
    o.fillStyle = '#ff3060'; o.fillRect(18, 20, 2, 3); o.fillRect(18, 30, 2, 3); o.fillRect(18, 40, 2, 3);
  }, '#0a060e');
  TILES.pillar = obj(40, 72, -6, -40, p => {
    p.fillStyle = 'rgba(0,0,0,0.3)'; p.fillRect(10, 62, 28, 8);
    p.fillStyle = '#b8b0a0'; p.fillRect(6, 8, 22, 58); p.fillStyle = '#d8d0c0'; p.fillRect(8, 8, 6, 58); p.fillStyle = '#8a8274'; p.fillRect(24, 8, 4, 58);
    p.fillStyle = '#c8c0b0'; p.fillRect(2, 2, 30, 8); p.fillRect(2, 62, 30, 6); p.fillStyle = '#8a8274'; p.fillRect(2, 9, 30, 1); p.fillRect(2, 67, 30, 1);
  }, '#202020');
  TILES.altar = obj(40, 40, -6, -8, al => {
    al.fillStyle = '#5a5a66'; al.fillRect(4, 14, 30, 22); al.fillStyle = '#8a8a96'; al.fillRect(2, 8, 34, 8);
    al.fillStyle = '#d0a840'; al.fillRect(14, 20, 10, 10); al.fillStyle = '#fff0a0'; al.fillRect(17, 23, 4, 4);
    al.fillStyle = '#f0f0ff'; al.fillRect(10, 2, 3, 6); al.fillRect(26, 2, 3, 6); al.fillStyle = '#ffd040'; al.fillRect(10, 0, 3, 2); al.fillRect(26, 0, 3, 2);
  }, '#18181c');
}

// Spell icon (used in hotbar & spell list)
const SPELL_ICON = {};
function buildSpellIcons() {
  for (const id in SPELLS) {
    const s = SPELLS[id], c = mkCanvas(32, 32), x = c.getContext('2d');
    const g = x.createRadialGradient(16, 16, 2, 16, 16, 20); g.addColorStop(0, s.color); g.addColorStop(1, '#101018');
    x.fillStyle = g; x.fillRect(0, 0, 32, 32);
    x.strokeStyle = '#000'; x.lineWidth = 2; x.strokeRect(1, 1, 30, 30);
    x.fillStyle = '#fff'; x.font = 'bold 13px Verdana'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.strokeStyle = '#000'; x.lineWidth = 3;
    const lbl = s.name.split(' ').map(w => w[0]).join('').slice(0, 2);
    x.strokeText(lbl, 16, 17); x.fillText(lbl, 16, 17);
    SPELL_ICON[id] = c.toDataURL();
  }
}

function buildArt() { buildTiles(); buildMonsterSprites(); buildIcons(); buildSpellIcons(); }
