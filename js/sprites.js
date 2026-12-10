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
  const c = mkCanvas(16 * sc + 2, rows.length * sc + 2), x = c.getContext('2d');
  rows.forEach((r, j) => {
    for (let i = 0; i < 16; i++) {
      const ch = r[i]; if (!ch || ch === '.') continue;
      const col = pal[ch]; if (!col) continue;
      x.fillStyle = col; x.fillRect(1 + i * sc, 1 + j * sc, sc, sc);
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
};
const MSPR = {};
function buildMonsters() {
  for (const t in MON_PAL) {
    const [tpl, pal] = MON_PAL[t];
    let rows; if (tpl.startsWith('human')) rows = humanRows(tpl.split(':')[1]); else rows = MON_ART[tpl];
    const sc = MONS[t].boss ? 3 : 2;
    const c = art(rows, pal, sc);
    MSPR[t] = { img: c, dead: darken(c, 'rgba(40,0,0,0.6)'), sc };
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
const ICON = {}, ICONC = {};
function buildIcons() {
  for (const id in ITEMS) {
    const [tpl, pal] = ITEMS[id].icon;
    ICONC[id] = art(ICON_ART[tpl], pal);
    ICON[id] = ICONC[id].toDataURL();
  }
  ICONC.gold = art(ICON_ART.coin, { g: '#a07010', Y: '#ffd040' });
  ICON.gold = ICONC.gold.toDataURL();
}

// ===================== Tiles & map objects =====================
function rng(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const TILES = {};
function speckle(x, r, base, cols, n) {
  x.fillStyle = base; x.fillRect(0, 0, T, T);
  for (let i = 0; i < n; i++) { x.fillStyle = cols[Math.floor(r() * cols.length)]; x.fillRect(Math.floor(r() * T), Math.floor(r() * T), r() < .3 ? 2 : 1, 1 + (r() < .4 ? 1 : 0)); }
}
function buildTiles() {
  const r = rng(77);
  TILES.grass = []; TILES.dirt = []; TILES.stone = []; TILES.carpet = [];
  for (let v = 0; v < 4; v++) {
    let c = mkCanvas(T, T), x = c.getContext('2d');
    speckle(x, r, '#3d7a2a', ['#4a8f34', '#346b22', '#559c3c', '#2e5e1e'], 70);
    if (v === 3) { x.fillStyle = '#f0e060'; x.fillRect(8, 9, 2, 2); x.fillStyle = '#ffffff'; x.fillRect(22, 20, 2, 2); x.fillStyle = '#e06060'; x.fillRect(14, 25, 2, 2); }
    TILES.grass.push(c);
    c = mkCanvas(T, T); x = c.getContext('2d');
    speckle(x, r, '#8a6b40', ['#9a7a4a', '#7a5c34', '#6a4e2a', '#a8885a'], 60);
    TILES.dirt.push(c);
    c = mkCanvas(T, T); x = c.getContext('2d');
    speckle(x, r, '#7a7a82', ['#86868e', '#6c6c74', '#909098'], 40);
    x.fillStyle = '#5a5a62'; x.fillRect(0, 31, 32, 1); x.fillRect(31, 0, 1, 32); x.fillRect(0, 15, 32, 1); x.fillRect(v % 2 ? 10 : 20, 0, 1, 15); x.fillRect(v % 2 ? 22 : 6, 16, 1, 15);
    x.fillStyle = '#9a9aa2'; x.fillRect(0, 0, 32, 1); x.fillRect(0, 16, 32, 1);
    TILES.stone.push(c);
  }
  const c = mkCanvas(T, T), x = c.getContext('2d');
  speckle(x, r, '#8a1e22', ['#9a2a2e', '#7a161a'], 30);
  x.fillStyle = '#d0a840'; x.fillRect(0, 0, 32, 2); x.fillRect(0, 30, 32, 2);
  TILES.carpet.push(c);

  // ---- objects (drawn with up-left elevation like the classic 2D MMO look)
  const wall = mkCanvas(40, 40), w = wall.getContext('2d');
  w.fillStyle = '#4a4a52'; w.fillRect(8, 8, 32, 32);               // shadow side
  w.fillStyle = '#7c7c86'; w.fillRect(0, 0, 32, 32);               // top face
  w.fillStyle = '#5e5e68';
  for (let yy = 0; yy < 32; yy += 8) { w.fillRect(0, yy + 7, 32, 1); for (let xx = (yy / 8) % 2 ? 4 : 12; xx < 32; xx += 16) w.fillRect(xx, yy, 1, 8); }
  w.fillStyle = '#9a9aa4'; w.fillRect(0, 0, 32, 1); w.fillRect(0, 0, 1, 32);
  w.fillStyle = '#3a3a42'; for (let i = 0; i < 8; i++) { w.fillRect(32 + i, i, 1, 32 - i + 8 - 8); }
  w.fillStyle = '#2a2a30'; w.fillRect(31, 0, 1, 32); w.fillRect(0, 31, 32, 1);
  TILES.wall = wall;

  const tree = mkCanvas(64, 64), t = tree.getContext('2d');
  t.fillStyle = 'rgba(0,0,0,0.25)'; t.beginPath(); t.ellipse(44, 58, 16, 6, 0, 0, 7); t.fill();
  t.fillStyle = '#5a3a1a'; t.fillRect(38, 36, 10, 24); t.fillStyle = '#3e2610'; t.fillRect(44, 36, 4, 24); t.fillStyle = '#7a5428'; t.fillRect(39, 38, 2, 18);
  const blob = (cx, cy, rr, col) => { t.fillStyle = col; t.beginPath(); t.arc(cx, cy, rr, 0, 7); t.fill(); };
  const tr = rng(5);
  blob(40, 26, 20, '#1e4a14'); blob(30, 24, 14, '#1e4a14'); blob(50, 22, 13, '#1e4a14');
  blob(38, 23, 17, '#2e6a1e'); blob(29, 21, 11, '#2e6a1e'); blob(48, 19, 11, '#2e6a1e');
  blob(34, 17, 9, '#3e8a2a'); blob(44, 14, 7, '#3e8a2a');
  for (let i = 0; i < 40; i++) { t.fillStyle = tr() < .5 ? '#4f9e34' : '#245416'; t.fillRect(20 + tr() * 40 | 0, 6 + tr() * 34 | 0, 2, 2); }
  addOutline(tree, 'rgba(10,20,5,0.8)');
  TILES.tree = tree;

  const rock = mkCanvas(40, 40), k = rock.getContext('2d');
  k.fillStyle = 'rgba(0,0,0,0.25)'; k.beginPath(); k.ellipse(22, 34, 14, 5, 0, 0, 7); k.fill();
  k.fillStyle = '#6a6a70'; k.beginPath(); k.moveTo(6, 32); k.lineTo(10, 14); k.lineTo(20, 8); k.lineTo(31, 12); k.lineTo(36, 30); k.closePath(); k.fill();
  k.fillStyle = '#8a8a92'; k.beginPath(); k.moveTo(10, 16); k.lineTo(20, 9); k.lineTo(29, 13); k.lineTo(22, 20); k.lineTo(12, 22); k.closePath(); k.fill();
  k.fillStyle = '#4a4a50'; k.beginPath(); k.moveTo(36, 30); k.lineTo(31, 12); k.lineTo(26, 22); k.lineTo(24, 32); k.closePath(); k.fill();
  addOutline(rock, '#202024');
  TILES.rock = rock;

  const bush = mkCanvas(40, 40), b = bush.getContext('2d');
  b.fillStyle = 'rgba(0,0,0,0.25)'; b.beginPath(); b.ellipse(22, 34, 13, 5, 0, 0, 7); b.fill();
  const bb = (cx, cy, rr, col) => { b.fillStyle = col; b.beginPath(); b.arc(cx, cy, rr, 0, 7); b.fill(); };
  bb(20, 24, 11, '#1e5a1a'); bb(14, 22, 8, '#2a7024'); bb(25, 20, 8, '#2a7024'); bb(18, 17, 6, '#3a8a30');
  b.fillStyle = '#e03030'; [[12, 20], [22, 16], [27, 24], [17, 27]].forEach(([a, c2]) => b.fillRect(a, c2, 2, 2));
  addOutline(bush, '#0e2a0a');
  TILES.bush = bush;

  const pil = mkCanvas(40, 72), p = pil.getContext('2d');
  p.fillStyle = 'rgba(0,0,0,0.3)'; p.fillRect(10, 62, 28, 8);
  p.fillStyle = '#b8b0a0'; p.fillRect(6, 8, 22, 58); p.fillStyle = '#d8d0c0'; p.fillRect(8, 8, 6, 58); p.fillStyle = '#8a8274'; p.fillRect(24, 8, 4, 58);
  p.fillStyle = '#c8c0b0'; p.fillRect(2, 2, 30, 8); p.fillRect(2, 62, 30, 6); p.fillStyle = '#8a8274'; p.fillRect(2, 9, 30, 1); p.fillRect(2, 67, 30, 1);
  addOutline(pil, '#202020');
  TILES.pillar = pil;

  const alt = mkCanvas(40, 40), al = alt.getContext('2d');
  al.fillStyle = '#5a5a66'; al.fillRect(4, 14, 30, 22); al.fillStyle = '#8a8a96'; al.fillRect(2, 8, 34, 8);
  al.fillStyle = '#d0a840'; al.fillRect(14, 20, 10, 10); al.fillStyle = '#fff0a0'; al.fillRect(17, 23, 4, 4);
  al.fillStyle = '#f0f0ff'; al.fillRect(10, 2, 3, 6); al.fillRect(26, 2, 3, 6); al.fillStyle = '#ffd040'; al.fillRect(10, 0, 3, 2); al.fillRect(26, 0, 3, 2);
  addOutline(alt, '#18181c');
  TILES.altar = alt;

  const portal = mkCanvas(40, 40), po = portal.getContext('2d');
  po.fillStyle = '#3a3a48'; po.fillRect(4, 4, 32, 32);
  TILES.portal = portal;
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

function buildArt() { buildTiles(); buildMonsters(); buildIcons(); buildSpellIcons(); }
