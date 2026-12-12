'use strict';
// Maps are generated deterministically so every peer builds the identical map locally.
const BLOCKING = { wall: 1, tree: 1, rock: 1, bush: 1, pillar: 1, altar: 1, deadtree: 1, barrel: 1, crate: 1, cactus: 1, ruin: 1, crystal: 1,
  icecrystal: 1, voidcrystal: 1, grave: 1, obelisk: 1 };
const DIRS8 = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]];

function makeMap(W, H, name, theme) {
  return { name, theme, W, H, floor: new Array(W * H).fill(theme + '_f'), fv: new Array(W * H).fill(0), obj: new Array(W * H).fill(null), walk: new Uint8Array(W * H), gates: [], spawn: [0, 0], torches: [] };
}
const isPool = f => f && f.endsWith('_w');
function finalizeMap(m) {
  for (let i = 0; i < m.W * m.H; i++) m.walk[i] = BLOCKING[m.obj[i]] || isPool(m.floor[i]) ? 0 : 1;
  return m;
}
// every walkable tile reachable from the centre?
function connected(m) {
  finalizeMap(m);
  const seen = new Uint8Array(m.W * m.H), s = m.spawn[1] * m.W + m.spawn[0], q = [s]; seen[s] = 1;
  while (q.length) { const c = q.pop(), cx = c % m.W, cy = (c / m.W) | 0; for (const [dx, dy] of DIRS8) { const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= m.W || ny >= m.H) continue; const ni = ny * m.W + nx; if (!seen[ni] && m.walk[ni]) { seen[ni] = 1; q.push(ni); } } }
  for (let i = 0; i < m.W * m.H; i++) if (m.walk[i] && !seen[i]) return false;
  return true;
}

// Fixed-size arena: a solid wall ring with a 3-wide gate in the middle of each side (monsters spawn there),
// dirt roads joining the gates, a few pools and themed obstacles.
function buildArena(zone, seed) {
  const W = 25, H = 17, th = THEMES[zone.theme], m = makeMap(W, H, zone.name, zone.theme), r = rng(seed), cx = 12, cy = 8;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    m.fv[i] = r() < 0.1 ? 3 : Math.floor(r() * 3);
    const onH = Math.abs(y - cy) <= 0 || (Math.abs(y - cy) === 1 && r() < 0.35);
    const onV = Math.abs(x - cx) <= 0 || (Math.abs(x - cx) === 1 && r() < 0.35);
    const center = Math.abs(x - cx) <= 2 && Math.abs(y - cy) <= 1;
    if (onH || onV || center) m.floor[i] = zone.theme + '_p';
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) {
      const gate = ((y === 0 || y === H - 1) && Math.abs(x - cx) <= 1) || ((x === 0 || x === W - 1) && Math.abs(y - cy) <= 1);
      if (gate) { m.floor[i] = zone.theme + '_p'; m.gates.push([x, y]); }
      else m.obj[i] = 'wall';
    }
  }
  // torches flank each gate so spawn points are easy to spot
  m.torches = [[cx - 2, 0], [cx + 2, 0], [cx - 2, H - 1], [cx + 2, H - 1], [0, cy - 2], [0, cy + 2], [W - 1, cy - 2], [W - 1, cy + 2]];
  m.spawn = [cx, cy];
  const free = (x, y) => x > 1 && y > 1 && x < W - 2 && y < H - 2 && !(Math.abs(x - cx) <= 4 && Math.abs(y - cy) <= 2) && Math.abs(x - cx) > 1 && Math.abs(y - cy) > 1;
  // pools: 2 small blobs
  for (let p = 0, tries = 0; p < 2 && tries < 60; tries++) {
    const x0 = 3 + Math.floor(r() * (W - 7)), y0 = 3 + Math.floor(r() * (H - 7)), cells = [];
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 3; dx++) if (!(r() < 0.25 && (dx === 0 || dx === 2))) cells.push([x0 + dx, y0 + dy]);
    if (!cells.every(([x, y]) => free(x, y) && !m.obj[y * W + x])) continue;
    const old = cells.map(([x, y]) => m.floor[y * W + x]);
    cells.forEach(([x, y]) => m.floor[y * W + x] = zone.theme + '_w');
    if (!connected(m)) { cells.forEach(([x, y], k) => m.floor[y * W + x] = old[k]); continue; }
    p++;
  }
  // obstacles, keeping roads and the central clearing free and the field connected
  let placed = 0, tries = 0;
  while (placed < 26 && tries < 600) {
    tries++;
    const x = 2 + Math.floor(r() * (W - 4)), y = 2 + Math.floor(r() * (H - 4)), i = y * W + x;
    if (!free(x, y) || m.obj[i] || isPool(m.floor[i])) continue;
    let near = 0; for (const [dx, dy] of DIRS8) { const j = (y + dy) * W + x + dx; if (m.obj[j] || isPool(m.floor[j])) near++; }
    if (near > 1) continue;
    m.obj[i] = th.deco[Math.floor(r() * th.deco.length)];
    if (!connected(m)) { m.obj[i] = null; continue; }
    placed++;
  }
  return finalizeMap(m);
}

function buildTemple() {
  const W = 15, H = 10, m = makeMap(W, H, 'Temple', 'temple'), cx = 7, cy = 5;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    m.floor[i] = 'stone'; m.fv[i] = (x + y * 3) % 4;
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) m.obj[i] = 'wall';
    if (x === cx && y > 1 && y < H - 1) m.floor[i] = 'carpet';
  }
  for (const [x, y] of [[3, 3], [11, 3], [3, 7], [11, 7]]) m.obj[y * W + x] = 'pillar';
  m.obj[1 * W + cx] = 'altar';
  m.torches = [[3, 0], [11, 0], [0, 4], [14, 4]];
  m.spawn = [cx, cy];
  return finalizeMap(m);
}

// Quest maps. Spots that quest logic needs (sentinel posts, altars) are cleared of obstacles and pools.
function clearSpots(m, spots, theme) {
  for (const [x, y] of spots) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const i = (y + dy) * m.W + x + dx;
    if (m.obj[i] && m.obj[i] !== 'wall') m.obj[i] = null;
    if (isPool(m.floor[i])) m.floor[i] = theme + '_p';
  }
  return finalizeMap(m);
}
function buildChamber() {
  // sealed room: no gates, the party starts on the left, the demons sleep on the right
  const W = 19, H = 11, m = makeMap(W, H, 'Annihilation Chamber', 'hell');
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; m.fv[i] = (x * 7 + y * 3) % 4;
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) m.obj[i] = 'wall';
    else if (x <= 3) m.obj[i] = 'wall'; // the party is chained against this wall (Host: QUESTS.annihilation.rooted)
    else if (x === 4) m.floor[i] = 'hell_p';
  }
  for (const [x, y] of [[11, 3], [11, 7]]) m.obj[y * W + x] = 'obelisk';
  m.torches = [[4, 0], [9, 0], [14, 0], [4, H - 1], [9, H - 1], [14, H - 1]];
  m.spawn = [4, 5];
  m.pspots = [[4, 5], [4, 4], [4, 6], [4, 3]]; // chained spots, knights first (the middle)
  m.mspots = [[15, 2], [16, 5], [15, 8], [13, 4], [13, 6], [17, 3], [17, 7], [12, 5]];
  return finalizeMap(m);
}
const MAPS = {};
function buildMaps() {
  ZONES.forEach((z, i) => { MAPS[z.id] = buildArena(z, 1337 + i * 101); });
  MAPS.temple = buildTemple();
  MAPS.q_dojo = buildArena({ name: 'Ronin Dojo', theme: 'fort' }, 4242);
  const hall = buildArena({ name: 'Hall of Mirrors', theme: 'crypt' }, 5151);
  hall.mspots = [[6, 4], [18, 4], [6, 12], [18, 12]];
  MAPS.q_hall = clearSpots(hall, hall.mspots, 'crypt');
  const vault = buildArena({ name: 'The Horned Vault', theme: 'hell' }, 6161);
  vault.altars = [[3, 3], [21, 13], [21, 3], [3, 13]];
  MAPS.q_vault = clearSpots(vault, vault.altars, 'hell');
  MAPS.q_chamber = buildChamber();
  MAPS.q_storm = buildArena({ name: 'Eye of the Storm', theme: 'ice_2' }, 7171);
  MAPS.q_twins = clearSpots(buildArena({ name: 'Throne of the Twins', theme: 'desert_2' }, 7272), [[7, 8], [17, 8]], 'desert_2');
  MAPS.q_sanctum = buildArena({ name: 'The Sinking Sanctum', theme: 'crypt_1' }, 7373);
  MAPS.q_gauntlet = buildArena({ name: 'Gauntlet of Ages', theme: 'fort_3' }, 7474);
  const rit = buildArena({ name: 'Altar of Blood', theme: 'hell_0' }, 7575);
  rit.mspots = [[4, 3], [20, 3], [4, 13], [20, 13]];
  MAPS.q_ritual = clearSpots(rit, rit.mspots, 'hell_0');
  MAPS.q_ascend = buildArena({ name: 'The Ascension', theme: 'void_3' }, 7676);
}

// BFS: first step from (sx,sy) toward any tile satisfying goal(x,y). occ: Set of blocked indices.
function bfsStep(map, occ, sx, sy, goal, maxN = 900) {
  const W = map.W, H = map.H, prev = new Int32Array(W * H).fill(-1), start = sy * W + sx;
  prev[start] = start;
  const q = [start]; let qi = 0;
  while (qi < q.length && qi < maxN) {
    const cur = q[qi++], cx = cur % W, cy = (cur / W) | 0;
    for (const [dx, dy] of DIRS8) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      if (prev[ni] !== -1 || !map.walk[ni] || occ.has(ni)) continue;
      prev[ni] = cur;
      if (goal(nx, ny)) { let c = ni; while (prev[c] !== start) c = prev[c]; return [c % W, (c / W) | 0]; }
      q.push(ni);
    }
  }
  return null;
}
