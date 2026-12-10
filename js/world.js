'use strict';
// Maps are generated deterministically so every peer builds the identical map locally.
const BLOCKING = { wall: 1, tree: 1, rock: 1, bush: 1, pillar: 1, altar: 1 };
const DIRS8 = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]];

function makeMap(W, H, name) {
  return { name, W, H, floor: new Array(W * H).fill('grass'), fv: new Array(W * H).fill(0), obj: new Array(W * H).fill(null), walk: new Uint8Array(W * H), gates: [], spawn: [0, 0], torches: [] };
}
function finalizeMap(m) {
  for (let i = 0; i < m.W * m.H; i++) m.walk[i] = BLOCKING[m.obj[i]] ? 0 : 1;
  return m;
}

function buildRook() {
  const W = 25, H = 17, m = makeMap(W, H, 'Rookguard'), r = rng(1337), cx = 12, cy = 8;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    m.fv[i] = r() < 0.1 ? 3 : Math.floor(r() * 3);
    const onH = Math.abs(y - cy) <= 0 || (Math.abs(y - cy) === 1 && r() < 0.35);
    const onV = Math.abs(x - cx) <= 0 || (Math.abs(x - cx) === 1 && r() < 0.35);
    const center = Math.abs(x - cx) <= 2 && Math.abs(y - cy) <= 1;
    if (onH || onV || center) m.floor[i] = 'dirt';
    const border = x === 0 || y === 0 || x === W - 1 || y === H - 1;
    if (border) {
      const gate = ((y === 0 || y === H - 1) && Math.abs(x - cx) <= 1) || ((x === 0 || x === W - 1) && Math.abs(y - cy) <= 1);
      if (gate) { m.floor[i] = 'dirt'; m.gates.push([x, y]); }
      else m.obj[i] = (y === 0 || y === H - 1 || x === 0 || x === W - 1) && r() < 0.35 ? 'tree' : 'wall';
    }
  }
  // scatter obstacles, keeping roads and the central clearing free
  let placed = 0, tries = 0;
  while (placed < 30 && tries < 500) {
    tries++;
    const x = 2 + Math.floor(r() * (W - 4)), y = 2 + Math.floor(r() * (H - 4)), i = y * W + x;
    if (Math.abs(x - cx) <= 4 && Math.abs(y - cy) <= 2) continue;
    if (Math.abs(x - cx) <= 1 || Math.abs(y - cy) <= 1) continue;
    if (m.obj[i]) continue;
    // keep a free ring around each obstacle so the field never gets sealed off
    let near = 0; for (const [dx, dy] of DIRS8) if (m.obj[(y + dy) * W + x + dx]) near++;
    if (near > 1) continue;
    const k = r();
    m.obj[i] = k < 0.5 ? 'tree' : k < 0.75 ? 'bush' : 'rock';
    placed++;
  }
  m.spawn = [cx, cy];
  return finalizeMap(m);
}

function buildTemple() {
  const W = 15, H = 10, m = makeMap(W, H, 'Temple'), cx = 7, cy = 5;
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

const MAPS = {};
function buildMaps() { MAPS.rook = buildRook(); MAPS.temple = buildTemple(); }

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
