'use strict';
// ============================================================
// DOM user interface: side panel, hotbar, chat, panels, input
// ============================================================
const $ = id => document.getElementById(id);
const HOTKEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='];
// Custom hotkeys (per browser, client-only): right-click a slot in the Spells tab to rebind it.
// Keys are combos like 'q', '1', 'shift+1', 'ctrl+f', 'f2'. Movement, menus and other fixed keys can't be used.
const KEYS_KEY = 'rookguard_keys';
const RESERVED_KEYS = { w: 'move', a: 'move', s: 'move', d: 'move', arrowup: 'move', arrowdown: 'move', arrowleft: 'move', arrowright: 'move',
  enter: 'chat', escape: 'cancel', space: 'cycle target', tab: 'closest target', c: 'Character', b: 'Bag', i: 'Bag', k: 'Spells', h: 'Hunts', r: 'Ready', backspace: 'clearing a hotkey', delete: 'clearing a hotkey' };
const DEFAULT_BINDS = () => ({ spell: HOTKEYS.slice(), pot: ['q', 'e'], rune: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map(d => 'shift+' + d) });
function keyCombo(e) {
  const c = e.code || '', base = /^Digit\d$/.test(c) ? c.slice(5) : /^Key[A-Z]$/.test(c) ? c.slice(3).toLowerCase() : /^Numpad\d$/.test(c) ? 'num' + c.slice(6)
    : c === 'Minus' ? '-' : c === 'Equal' ? '=' : c === 'Space' ? 'space' : e.key.toLowerCase();
  if (['shift', 'control', 'alt', 'meta'].includes(base)) return null;
  return (e.ctrlKey ? 'ctrl+' : '') + (e.altKey ? 'alt+' : '') + (e.shiftKey ? 'shift+' : '') + base;
}
function keyLabel(k) { if (!k) return ''; return k.replace('ctrl+', '^').replace('alt+', 'Alt+').replace('shift+', '⇧').replace(/^num/, 'N').replace(/(^|[⇧^+])([a-z])$/, (m, p, l) => p + l.toUpperCase()).replace(/f(\d+)$/, 'F$1'); }
const UI = {
  binds: null, binding: null,
  tab: null, sideT: 0, keys: new Set(), lastDir: '0,0', hotbar: [], runebar: [], banT: null, classShown: false, aim: null, mouseTile: null,

  init() {
    this.binds = this.loadBinds();
    document.addEventListener("contextmenu", e => { const el = e.target.closest && e.target.closest("[data-bind]"); if (!el) return; e.preventDefault(); const [g, i] = el.dataset.bind.split(":"); this.bindMsg = ""; this.bindStart(g, +i); });
    // ---- spell build: drag a bar slot to reorder, or drag a known spell from the list onto the bar
    document.addEventListener('dragstart', e => { const el = e.target.closest && e.target.closest('[data-drag]'); if (el) e.dataTransfer.setData('text/plain', el.dataset.drag); });
    document.addEventListener('dragover', e => { if (e.target.closest && e.target.closest('.build')) e.preventDefault(); });
    document.addEventListener('drop', e => {
      const bar = e.target.closest && e.target.closest('.build'); if (!bar) return; e.preventDefault();
      const C = myChar(); if (!C) return; const src = e.dataTransfer.getData('text/plain'); const id = src.split(':')[1]; if (!SPELLS[id] || !C.spells[id]) return;
      const slot = e.target.closest('.bslot'); const b = spellBar(C).filter(x => x !== id);
      let at = slot ? b.indexOf(slot.dataset.v) : b.length; if (at < 0) at = b.length;
      if (slot && spellBar(C).indexOf(id) >= 0 && spellBar(C).indexOf(id) < spellBar(C).indexOf(slot.dataset.v)) at++; // dragging right drops after the target
      b.splice(at, 0, id); Net.send({ t: 'bar', v: b.slice(0, BAR_MAX) });
    });
    // ---- clicks on anything with data-a send an action
    document.addEventListener('click', e => {
      const el = e.target.closest('[data-a]'); if (!el) return;
      const a = el.dataset.a, v = el.dataset.v, n = +(el.dataset.n || 1);
      if (a === 'tab') return this.open(v);
      if (a === 'btab') { this.btab = v; return this.renderPanel(); }
      if (a === 'htab') { this.htab = v; return this.renderPanel(); }
      if (a === 'close') return this.close();
      if (a === 'cast') return Net.send({ t: 'cast', s: v });
      if (a === 'barrm' || a === 'baradd') { const C = myChar(); if (!C) return; const b = spellBar(C).filter(x => x !== v);
        if (a === 'baradd') { if (spellBar(C).includes(v)) return Net.send({ t: 'bar', v: b }); if (b.length >= BAR_MAX) return this.log('Your build is full (' + BAR_MAX + ' spells). Remove one first.', '#ff9090'); b.push(v); }
        return Net.send({ t: 'bar', v: b }); }
      if (a === 'rune') return this.useRune(v, false);
      if (a === 'ally') return Net.send({ t: 'ally', id: V.priv.al === v ? null : v });
      if (a === 'quest') return Net.send({ t: 'quest', q: v });
      if (a === 'pot') return Net.send({ t: 'pot', i: v });
      if (a === 'unequipFor') return Net.send({ t: 'unequipFor', c: el.dataset.c, s: v });
      if (a === 'ready') return Net.send({ t: 'ready', v: !(me() && me().r) });
      if (a === 'class') { Net.send({ t: 'class', v }); $('classSel').hidden = true; return; }
      if (a === 'copy') { navigator.clipboard && navigator.clipboard.writeText(V.meta.code); this.log('Room code copied: ' + V.meta.code, '#a0ffa0'); return; }
      const msg = { t: a, n };
      if (a === 'spend' || a === 'learn' || a === 'upspell' || a === 'unequip') msg.s = v;
      else if (a === 'tier') msg.v = +v;
      else if (a === 'zone') { msg.z = +v; msg.v = +(el.dataset.t || 0); }
      else msg.i = v;
      Net.send(msg);
    });
    const cv = $('cv');
    cv.addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      if (this.aim) { const [x, y] = R.tileAt(e.offsetX, e.offsetY); Net.send({ t: 'rune', r: this.aim, x, y }); this.setAim(null); return; }
      this.clickMap(e, false);
    });
    // right-click: cancel rune aiming, otherwise the same as left-click (attack a monster / pick a friend as ally)
    cv.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (this.aim) return this.setAim(null);
      this.clickMap(e, true);
    });
    // host only: right-click a friend in the party list to kick them from the room
    $('sParty').addEventListener('contextmenu', e => {
      const el = e.target.closest('.pm[data-v]'); if (!el || !Net.isHost) return;
      e.preventDefault(); const p = V.ps.get(el.dataset.v); if (!p) return;
      if (confirm('Kick ' + p.n + ' from the room? Their character stays in your save and they can join again with the code.')) Host.kick(el.dataset.v);
    });
    cv.addEventListener('mousemove', e => { this.mouseTile = R.tileAt(e.offsetX, e.offsetY); this.overCanvas = true; });
    cv.addEventListener('mouseleave', () => { this.overCanvas = false; });
    addEventListener('keydown', e => this.key(e, true));
    addEventListener('keyup', e => this.key(e, false));
    addEventListener('blur', () => { this.keys.clear(); this.sendDir(); });
    $('chatIn').addEventListener('keydown', e => {
      if (e.key === 'Enter') { const s = e.target.value.trim(); if (s) Net.send({ t: 'chat', s }); e.target.value = ''; e.target.blur(); e.stopPropagation(); }
      else if (e.key === 'Escape') { e.target.blur(); e.stopPropagation(); }
    });
    $('panel').addEventListener('mousedown', e => { if (e.target === $('panel')) this.close(); });
    this.buildClassSel();
  },

  loadBinds() { const d = DEFAULT_BINDS(); try { const s = JSON.parse(localStorage.getItem(KEYS_KEY)); if (s) for (const g in d) if (Array.isArray(s[g])) d[g] = d[g].map((k, i) => typeof s[g][i] === 'string' ? s[g][i] : k); } catch (e) {} return d; },
  bindStart(grp, i) { this.binding = { grp, i }; this.renderPanel(); },
  bindKey(e) { // a key pressed while choosing a hotkey
    e.preventDefault(); e.stopPropagation();
    const b = this.binding, k = keyCombo(e); if (!k) return;
    if (k === 'escape') { this.binding = null; return this.renderPanel(); }
    if (k === 'backspace' || k === 'delete') { this.binds[b.grp][b.i] = ''; }
    else {
      const base = k.split('+').pop(), why = RESERVED_KEYS[base];
      if (why) { this.bindMsg = keyLabel(base) + ' is taken (' + why + '). Pick another key.'; return this.renderPanel(); }
      for (const g in this.binds) this.binds[g] = this.binds[g].map(x => x === k ? '' : x); // a key does one thing: take it off any other slot
      this.binds[b.grp][b.i] = k;
    }
    localStorage.setItem(KEYS_KEY, JSON.stringify(this.binds)); this.binding = null; this.bindMsg = '';
    this.renderHotbar(); this.renderPanel();
  },
  key(e, down) {
    if (down && this.binding) return this.bindKey(e);
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
    if ($('app').hidden) return;
    const k = e.key.toLowerCase();
    const mv = { w: 'u', arrowup: 'u', s: 'd', arrowdown: 'd', a: 'l', arrowleft: 'l', d: 'r', arrowright: 'r' }[k];
    if (mv) { e.preventDefault(); down ? this.keys.add(mv) : this.keys.delete(mv); this.sendDir(); return; }
    if (!down) return;
    if (k === 'enter') { e.preventDefault(); $('chatIn').focus(); return; }
    if (k === 'escape') { if (this.aim) this.setAim(null); else if (this.tab) this.close(); else Net.send({ t: 'target', id: null }); return; }
    if (k === ' ') { e.preventDefault(); this.cycleTarget(); return; }
    if (k === 'tab') { e.preventDefault(); this.targetClosest(); return; }
    // custom hotkeys: spells (build order), potions, runes (aimed at the tile under the mouse)
    const kc = keyCombo(e), B = this.binds;
    if (kc) {
      let i = B.spell.indexOf(kc);
      if (i >= 0) { e.preventDefault(); const id = this.hotbar[i]; if (id) Net.send({ t: 'cast', s: id }); return; }
      i = B.pot.indexOf(kc);
      if (i >= 0) { e.preventDefault(); return Net.send({ t: 'pot', i: ['health_potion', 'mana_potion'][i] }); }
      i = B.rune.indexOf(kc);
      if (i >= 0) { e.preventDefault(); const id = this.runebar[i]; if (id) this.useRune(id, true); return; }
    }
    if (k === 'c') return this.toggle('char');
    if (k === 'b' || k === 'i') return this.toggle('bag');
    if (k === 'k') return this.toggle('spells');
    if (k === 'h') return this.toggle('hunt');
    if (k === 'r' && V.ph === 'lobby') return Net.send({ t: 'ready', v: !(me() && me().r) });
  },
  sendDir() {
    const k = this.keys, dx = (k.has('r') ? 1 : 0) - (k.has('l') ? 1 : 0), dy = (k.has('d') ? 1 : 0) - (k.has('u') ? 1 : 0);
    const s = dx + ',' + dy; if (s === this.lastDir) return; this.lastDir = s;
    Net.send({ t: 'dir', d: [dx, dy] });
  },
  // Runes that need a spot (area, field, wall) use the tile under the mouse when you press the hotkey over the map;
  // clicked from the hotbar they enter aim mode: the next left click on the map places them (right-click or Esc cancels).
  useRune(id, fromKey) {
    const r = RUNES[id]; if (!r) return;
    const spot = r.kind === 'area' || r.kind === 'field' || r.kind === 'wall';
    if (fromKey && this.overCanvas && this.mouseTile && r.kind !== 'heal') { const [x, y] = this.mouseTile; return Net.send({ t: 'rune', r: id, x, y }); }
    if (spot) return this.setAim(this.aim === id ? null : id);
    Net.send({ t: 'rune', r: id });
  },
  setAim(id) { this.aim = id; $('cv').style.cursor = id ? 'crosshair' : ''; document.querySelectorAll('.hk.rn').forEach(el => el.classList.toggle('on', el.dataset.v === id)); },
  // Monster under the mouse: attack it. Friend: make them your ally (support spells and healing runes always go to them).
  // Yourself: clear the ally. Empty ground: left-click clears the target, right-click does nothing.
  clickMap(e, right) {
    const m = R.pick(e.offsetX, e.offsetY);
    if (m) return Net.send({ t: 'target', id: m.id });
    const p = R.pickPlayer(e.offsetX, e.offsetY);
    if (p && p.id !== V.myId) { if (p.id !== V.priv.al) Net.send({ t: 'ally', id: p.id }); return; }
    if (p && p.id === V.myId && right) { if (V.priv.al != null) Net.send({ t: 'ally', id: null }); return; }
    if (!right) Net.send({ t: 'target', id: null });
  },
  targetClosest() {
    const P = me(); if (!P) return;
    const list = [...V.ms.values()].filter(m => m.hp > 0).sort((a, b) => Math.hypot(a.x - P.x, a.y - P.y) - Math.hypot(b.x - P.x, b.y - P.y));
    if (list.length) Net.send({ t: 'target', id: list[0].id });
  },
  cycleTarget() {
    const P = me(); if (!P) return;
    const list = [...V.ms.values()].filter(m => m.hp > 0).sort((a, b) => Math.hypot(a.x - P.x, a.y - P.y) - Math.hypot(b.x - P.x, b.y - P.y));
    if (!list.length) return;
    const i = list.findIndex(m => m.id === P.tg);
    const next = i < 0 || i + 1 >= Math.min(list.length, 4) ? list[0] : list[i + 1];
    Net.send({ t: 'target', id: next.id });
  },

  // ---------------------------------------------------------- log & banner
  log(s, c = '#ddd', html = false) {
    const d = document.createElement('div'); d.style.color = c;
    const t = new Date(); const ts = String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0');
    d.innerHTML = '<span class="ts">' + ts + '</span> ' + (html ? s : esc(s));
    const L = $('log'); L.appendChild(d); while (L.children.length > 150) L.firstChild.remove(); L.scrollTop = L.scrollHeight;
  },
  // end-of-wave / end-of-hunt combat report: damage dealt, damage taken, healing on self and on others
  report(title, rows) {
    const n = v => v >= 1e9 ? (v / 1e9).toFixed(1) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e4 ? Math.round(v / 1e3) + 'k' : String(v);
    let h = '<b>' + esc(title) + '</b><table class="rep"><tr><th></th><th>dealt</th><th>taken</th><th>healed self</th><th>healed others</th></tr>';
    for (const [name, d, t, hs, ho] of rows) h += '<tr><td>' + esc(name) + '</td><td class="d">' + n(d) + '</td><td class="t">' + n(t) + '</td><td class="h">' + n(hs) + '</td><td class="h">' + n(ho) + '</td></tr>';
    this.log(h + '</table>', '#e0e0e0', true);
  },
  banner(s, sub) {
    const b = $('banner'); b.innerHTML = '<div>' + esc(s) + '</div>' + (sub ? '<small>' + esc(sub) + '</small>' : '');
    b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
    clearTimeout(this.banT); this.banT = setTimeout(() => b.classList.remove('show'), 3200);
  },

  // ---------------------------------------------------------- per-snapshot refresh (throttled)
  onSnap() {
    const now = performance.now(); if (now - this.sideT < 150) return; this.sideT = now;
    this.renderStat(); this.renderParty(); this.renderTop(); this.renderCtl(); this.updateHotbarCd();
  },
  onMeta() {
    this.renderStat(); this.renderEquip(); this.renderHotbar(); this.renderCtl();
    if (this.tab) this.renderPanel();
    const C = myChar();
    if (C && !C.voc && !this.classShown) { this.classShown = true; $('classSel').hidden = false; }
    if (C && C.voc) { $('classSel').hidden = true; }
  },
  bar(cls, v, m) { const r = m ? clamp(v / m, 0, 1) : 0; return '<div class="bar ' + cls + '"><i style="width:' + (r * 100).toFixed(1) + '%"></i><span>' + v + ' / ' + m + '</span></div>'; },
  renderStat() {
    const P = me(), C = myChar(); if (!P || !C) return;
    const voc = C.voc ? VOCS[C.voc].name : 'Choose a class';
    $('sStat').innerHTML = '<div class="nm">' + esc(C.name) + '</div><div class="sub">' + voc + ' · Level ' + C.level + '</div>' +
      this.bar('hp', P.hp, P.mhp) + this.bar('mp', P.mp, P.mmp) +
      '<div class="kv"><span>Exp to spend</span><b class="' + (C.exp > 0 ? 'glow' : '') + '">' + C.exp.toLocaleString() + '</b></div>' +
      '<div class="kv"><span><img src="' + ICON.gold + '" class="ico16"> Party gold</span><b>' + V.meta.gold.toLocaleString() + '</b></div>';
  },
  renderEquip() {
    const C = myChar(); if (!C) return;
    const layout = ['neck', 'head', null, 'weapon', 'body', 'shield', 'ring', 'legs', null, null, 'feet', null];
    $('sEquip').innerHTML = '<div class="eq">' + layout.map(s => {
      if (!s) return '<div class="slot empty"></div>';
      const id = C.equip[s];
      return id ? '<div class="slot" data-a="unequip" data-v="' + s + '" title="' + esc(ITEMS[id].name + ' — ' + itemDesc(ITEMS[id]) + ' (click to put in bag)') + '"><img src="' + ICON[id] + '"></div>'
        : '<div class="slot" title="' + SLOT_NAMES[s] + '"><span>' + SLOT_NAMES[s] + '</span></div>';
    }).join('') + '</div>';
  },
  renderParty() {
    const list = [...V.ps.values()];
    $('sParty').innerHTML = list.map(p => {
      const r = p.mhp ? p.hp / p.mhp : 0;
      const mine = p.id === V.myId;
      return '<div class="pm' + (mine ? ' me' : '') + (p.id === V.priv.al ? ' ally' : '') + '"' + (mine ? '' : ' data-a="ally" data-v="' + esc(p.id) + '" title="Click here (or click them on the map) to make them your ally: support spells and healing runes always go to them. Click again here to clear.' + (Net.isHost ? ' Right-click to kick them from the room.' : '') + '"') + '><div class="pn">' + (p.dd ? '☠ ' : '') + esc(p.n) +
        ' <small>' + (p.v ? VOCS[p.v].name + ' ' + p.l : '…choosing class') + '</small>' + (V.ph === 'lobby' ? (p.r ? '<span class="rdy">READY</span>' : '<span class="nrdy">not ready</span>') : '') + '</div>' +
        '<div class="mini"><i style="width:' + (r * 100) + '%;background:' + R.hpCol(r) + '"></i></div></div>';
    }).join('') + '<div class="hint">' + list.length + '/' + MAX_PLAYERS + ' in room</div>';
  },
  renderTop() {
    const s = V.snap; if (!s) return;
    let h = '';
    if (s.ph === 'lobby') {
      const ps = [...V.ps.values()], rd = ps.filter(p => p.r).length;
      const nxt = V.meta && V.meta.selQ ? 'Quest: ' + QUESTS[V.meta.selQ].name : V.meta ? ZONES[V.meta.selZ || 0].name + (V.meta.sel ? ' tier ' + V.meta.sel : '') : '';
      h = '<b>The Temple</b> · next: ' + esc(nxt) + ' · ' + rd + '/' + ps.length + ' ready' + (s.st ? ' · <span class="glow">Hunt starts in ' + s.st + '…</span>' : '');
    } else if (s.ph === 'hunt' && s.q) {
      const q = QUESTS[s.q], urgent = s.tm <= 20;
      const st = { ronin: s.qp ? 'Ronin Master hurt: ' + s.qp + '%' : 'The Ronin Master comes soon…', sentinels: 'Sentinels broken: ' + s.qp + '/4',
        vault: 'Seal: ' + s.qp + '% ' + (s.qh ? '<span class="glow">— holding!</span>' : '— stand on every lit altar!'), annihilation: 'Enemies left: ' + s.qp }[s.q] || esc(String(s.qp));
      h = '<b>' + q.name + '</b> · ' + st + ' · <span class="wtime' + (urgent ? ' urgent' : '') + '">' + Math.floor(s.tm / 60) + ':' + String(s.tm % 60).padStart(2, '0') + ' left</span>';
    } else if (s.ph === 'hunt') {
      const z = ZONES[s.z || 0], last = s.w >= s.wt && s.ws === 'fight', r = clamp(s.tm / Math.max(1, s.tmx), 0, 1);
      const urgent = s.ws === 'fight' && !last && s.tm <= 10;
      h = '<b>' + z.name + '</b>' + (s.tier ? ' · Tier ' + s.tier : '') + ' · Wave ' + Math.max(1, s.w) + '/' + s.wt + ' · ' +
        (s.ws === 'break' ? '<span class="glow">Wave ' + (s.w + 1) + ' in ' + s.tm + 's</span>' :
          'Monsters left: ' + s.left + ' · ' + (last ? '<span class="glow">Final wave — defeat them all!</span>' :
            '<span class="wtime' + (urgent ? ' urgent' : '') + '">Next wave in ' + s.tm + 's <i><u style="width:' + (r * 100) + '%"></u></i></span>'));
    } else h = '<b>Returning to the temple…</b>';
    $('topbar').innerHTML = h;
  },
  renderCtl() {
    const P = me(); if (!P || !V.meta) return;
    let h = '';
    if (V.ph === 'lobby') h += '<button class="big ' + (P.r ? 'on' : '') + '" data-a="ready">' + (P.r ? '✔ Ready!' : 'Ready (R)') + '</button>';
    h += '<div class="btns"><button data-a="tab" data-v="char">Character (C)</button><button data-a="tab" data-v="spells">Spells (K)</button>' +
      '<button data-a="tab" data-v="bag">Bag (B)</button><button data-a="tab" data-v="shop">Shop</button><button data-a="tab" data-v="hunt">Hunts (H)</button></div>';
    if (Net.isHost && V.ph === 'hunt') h += '<button data-a="retreat" class="warn">Retreat to temple</button>';
    h += '<div class="room">' + (V.meta.online ? 'Room code: <b data-a="copy" title="click to copy">' + esc(V.meta.code) + '</b>' : '<i>Offline / solo</i>') +
      (Net.isHost ? '<br><small>You are the host · autosave every 10s' + (V.meta.saved ? ' · last ' + new Date(V.meta.saved).toLocaleTimeString() : '') + '</small>' +
        (Net.conns.size ? '<br><small title="Data the game sends to all friends. Only traffic that goes through the TURN relay counts toward your relay quota.">Upload: ' +
          (Net.rate / 1024).toFixed(1) + ' KB/s (≈' + Math.round(Net.rate * 3600 / 1048576) + ' MB/h)</small>' : '')
        : '<br><small>Connected to host</small>') + '</div>';
    if (h !== this._ctl) { this._ctl = h; $('sCtl').innerHTML = h; }
  },
  renderHotbar() {
    const C = myChar(); if (!C || !C.voc) { $('hotbar').innerHTML = ''; return; }
    this.hotbar = spellBar(C);
    const bag = V.meta.bag;
    // runes the party owns that this character can use, in RUNES order (Shift+1..9)
    this.runebar = Object.keys(RUNES).filter(id => bag[id] && runeAllowed(id, C.voc) && effML(C) >= RUNES[id].ml && C.level >= RUNES[id].lvl).slice(0, 10);
    $('hotbar').innerHTML = this.hotbar.map((id, i) => '<div class="hk" data-a="cast" data-v="' + id + '" title="' + esc(SPELLS[id].name + ' (lv ' + C.spells[id] + ') — ' + spellMana(id, cstats(C).maxMp, C) + ' mana — ' + SPELLS[id].desc) + '">' +
      '<img src="' + SPELL_ICON[id] + '"><i class="cd" id="cd_' + id + '"></i><s class="cdt" id="cdt_' + id + '"></s><b>' + keyLabel(this.binds.spell[i]) + '</b></div>').join('') +
      '<div class="sep"></div>' +
      ['health_potion', 'mana_potion'].map((id, i) => '<div class="hk" data-a="pot" data-v="' + id + '" title="' + ITEMS[id].name + ' (shared bag)"><img src="' + ICON[id] + '"><i class="cd" id="cd_' + id + '"></i><b>' + keyLabel(this.binds.pot[i]) + '</b><em>' + (bag[id] || 0) + '</em></div>').join('') +
      (this.runebar.length ? '<div class="sep"></div>' + this.runebar.map((id, i) => '<div class="hk rn' + (this.aim === id ? ' on' : '') + '" data-a="rune" data-v="' + id + '" title="' +
        esc(RUNES[id].name + ' — ' + RUNES[id].desc + (this.binds.rune[i] ? ' Hotkey ' + keyLabel(this.binds.rune[i]) + ' uses it on the tile under the mouse.' : '')) + '"><img src="' + ICON[id] + '"><i class="cd rcd"></i><b>' + keyLabel(this.binds.rune[i]) + '</b><em>' + bag[id] + '</em></div>').join('') : '');
    this.updateHotbarCd();
  },
  // (renderHotbar rebuilds the bar, so it re-applies the cooldowns at once: no frame where everything looks ready)
  updateHotbarCd() {
    const P = me(), C = myChar(); if (!P || !C) return;
    for (const id of this.hotbar) {
      const el = $('cd_' + id); if (!el) continue;
      const own = V.priv.cd[id] || 0, grp = V.priv.cd['g_' + spellGroup(id)] || 0, rem = Math.max(own, grp), max = own >= grp ? spellCd(id, C.spells[id] || 1) : SPELL_GROUP_CD[spellGroup(id)];
      el.style.height = (rem > 0 ? clamp(rem / max, 0, 1) * 100 : 0) + '%';
      const t = $('cdt_' + id); if (t) t.textContent = rem > 0.05 ? Math.ceil(rem) : ''; // whole seconds: 3, 2, 1 // seconds left
      el.parentElement.classList.toggle('nomana', P.mp < spellMana(id, P.mm || cstats(C).maxMp, C));
    }
    for (const id of ['health_potion', 'mana_potion']) { const el = $('cd_' + id); if (el) el.style.height = (V.priv.pc > 0 ? V.priv.pc * 100 : 0) + '%'; }
    const rc = (V.priv.rc > 0 ? clamp(V.priv.rc / RUNE_EXHAUST, 0, 1) * 100 : 0) + '%';
    document.querySelectorAll('.rcd').forEach(el => el.style.height = rc);
  },

  // ---------------------------------------------------------- panels
  open(tab) { if (tab !== this.tab) this.binding = null; this.tab = tab; $('panel').hidden = false; this.renderPanel(); },
  close() { this.binding = null; this.tab = null; $('panel').hidden = true; },
  toggle(tab) { this.tab === tab ? this.close() : this.open(tab); },
  renderPanel() {
    const C = myChar(); if (!C || !V.meta) return;
    const tabs = { char: 'Character', spells: 'Spells', bag: 'Equipment & Bag', shop: 'Shop', hunt: 'Hunts' };
    $('pTabs').innerHTML = Object.keys(tabs).map(k => '<button data-a="tab" data-v="' + k + '" class="' + (k === this.tab ? 'on' : '') + '">' + tabs[k] + '</button>').join('');
    const lobby = V.ph === 'lobby';
    const note = lobby ? '' : '<div class="note">You are on a hunt — training, spell shopping and the shop open again back in the temple.</div>';
    let h = '';
    const body = $('pBody'), scroll = body.scrollTop;
    const inner = [...body.querySelectorAll('.shop, .pgear')].map(e => e.scrollTop); // the buy and sell lists scroll on their own
    if (!C.voc) h = '<p>Choose a class first.</p>';
    else if (this.tab === 'char') h = note + this.pChar(C, lobby);
    else if (this.tab === 'spells') h = note + this.pSpells(C, lobby);
    else if (this.tab === 'bag') h = this.pBag(C);
    else if (this.tab === 'shop') h = note + this.pShop(lobby);
    else if (this.tab === 'hunt') h = this.pHunt();
    body.innerHTML = h; body.scrollTop = scroll;
    if (this._ptab === this.tab) body.querySelectorAll('.shop, .pgear').forEach((e, i) => { if (inner[i]) e.scrollTop = inner[i]; });
    this._ptab = this.tab;
  },
  pChar(C, lobby) {
    const st = cstats(C), [a, b] = autoDmgRange(C), w = ITEMS[C.equip.weapon];
    const row = (label, val, cost, key) => '<tr title="' + esc(skillHelp(C, key)) + '"><td>' + label + ' <span class="qm">?</span></td><td class="val">' + val + '</td><td class="cost">' + cost.toLocaleString() + ' exp</td><td>' +
      '<button ' + (!lobby || C.exp < cost ? 'disabled' : '') + ' data-a="spend" data-v="' + key + '">+1</button>' +
      '<button ' + (!lobby || C.exp < cost ? 'disabled' : '') + ' data-a="spend" data-v="' + key + '" data-n="10">+10</button></td></tr>';
    let h = '<div class="cols"><div><h3>' + esc(C.name) + ' the ' + VOCS[C.voc].name + '</h3>' +
      '<div class="kv"><span>Exp to spend</span><b class="glow">' + C.exp.toLocaleString() + '</b></div>' +
      '<div class="kv"><span>Total exp earned</span><b>' + C.totalExp.toLocaleString() + '</b></div>' +
      '<div class="kv"><span>Kills / deaths</span><b>' + C.kills + ' / ' + C.deaths + '</b></div>' +
      '<table class="tr"><tr><th>Advance</th><th></th><th>Cost</th><th></th></tr>' + row('<b>Level</b>', C.level, levelCost(C.level), 'level');
    for (const s of SKILLS) h += row(SKILL_NAMES[s], C.skills[s] + (s === 'ml' && effML(C) > C.skills.ml ? ' <small class="glow">+' + (effML(C) - C.skills.ml) + '</small>' : ''), skillCost(C, s), s);
    h += '</table><p class="hint">Exp from every kill is shared by the whole party. Spend it on levels (HP, mana, speed, new spells) or train skills. ' +
      VOCS[C.voc].name + 's train ' + Object.keys(VOCS[C.voc].mult).filter(k => VOCS[C.voc].mult[k] === 1).map(k => SKILL_NAMES[k]).join(', ') + ' cheapest.</p></div>';
    h += '<div><h3>Stats</h3>' +
      [['Health', st.maxHp], ['Mana', st.maxMp], ['Armor', st.arm], ['Shield defense', st.def], ['Speed', st.speed.toFixed(2) + ' sqm/s'],
       ['Health regen', st.hpR.toFixed(1) + '/s'], ['Mana regen', st.mpR.toFixed(1) + '/s'],
       ['Auto attack', a + '-' + b + ' every ' + ATK_SPEED + 's'], ['Attack range', weaponRange(w) + ' sqm'],
       ['Weapon', w ? w.name + ' (' + ({ sword: 'Sword', axe: 'Axe', club: 'Club', dist: 'Distance', wand: 'Magic' }[w.kind]) + ')' : 'Fists (Club)']]
        .map(([k, v]) => '<div class="kv"><span>' + k + '</span><b>' + v + '</b></div>').join('') +
      '<p class="hint">Melee damage uses the skill matching your weapon (sword/axe/club), bows & spears use Distance, wands & rods scale with Magic Level. Shielding reduces melee hits when a shield is equipped.</p></div></div>';
    return h;
  },
  pSpells(C, lobby) {
    const gold = V.meta.gold;
    const ids = Object.keys(SPELLS).filter(id => spellAllowed(id, C.voc)).sort((a, b) => SPELLS[a].lvl - SPELLS[b].lvl);
    return '<p class="hint">Spells are bought and upgraded with <b>party gold</b> up to level ' + SPELL_MAX + '. Each level: +15% power; −5% cooldown per level up to level 11 (half the cooldown). ' +
      '<b>Right-click any slot below to change its hotkey</b> (not movement, chat or menu keys). Hotkeys follow your <b>build</b> (up to ' + BAR_MAX + ' spells, change it any time): click a learned spell below to add it, click it in the build to remove it, drag to reorder. Only spells in your build can be cast. <b>Click a friend</b> on the map (or in the party list) to make them your ally: support spells and healing runes <b>always</b> go to them. Right-click yourself to clear. Without an ally they go to the most wounded friend.</p>' + this.buildRow(C) +
      ids.map(id => {
        const s = SPELLS[id], lv = C.spells[id] || 0, rng2 = spellRange(id, C, Math.max(1, lv));
        let btn;
        if (!lv) btn = C.level < s.lvl ? '<button disabled>Needs level ' + s.lvl + '</button>' : '<button ' + (!lobby || gold < s.price ? 'disabled' : '') + ' data-a="learn" data-v="' + id + '">Learn · ' + s.price + 'g</button>';
        else if (lv >= SPELL_MAX) btn = '<button disabled>Max level</button>';
        else { const c = spellUpCost(id, lv); btn = '<button ' + (!lobby || gold < c ? 'disabled' : '') + ' data-a="upspell" data-v="' + id + '">Upgrade to ' + (lv + 1) + ' · ' + c + 'g</button>'; }
        const eff = rng2 ? (s.kind === 'shieldAlly' ? 'Absorbs ' : HEAL_KINDS.includes(s.kind) ? 'Heals ' : 'Damage ') + rng2[0] + '-' + rng2[1] : s.dur ? 'Duration ' + (s.dur + (Math.max(1, lv) - 1) * (s.durLv || 0)) + 's' : '';
        const inBar = this.hotbar.includes(id);
        return '<div class="spell' + (lv ? ' known' : '') + (inBar ? ' inbar' : '') + '"' + (lv ? ' data-a="baradd" data-v="' + id + '" draggable="true" data-drag="add:' + id + '" title="' + (inBar ? 'In your build — click to remove' : 'Click to add to your build') + '"' : '') + '><img src="' + SPELL_ICON[id] + '"><div class="sd"><b>' + s.name + '</b> ' + (lv ? '<span class="lv">Lv ' + lv + '/' + SPELL_MAX + '</span>' : '<span class="lv dim">not learned · req. level ' + s.lvl + '</span>') +
          '<div>' + s.desc + '</div><small>' + spellMana(id, cstats(C).maxMp, C) + ' mana' + (SPELL_MANA_PCT[id] ? ' (' + Math.round(SPELL_MANA_PCT[id] * 100) + '% of max, at least ' + s.mana + ')' : '') + ' · ' + spellCd(id, Math.max(1, lv)).toFixed(1) + 's cooldown (+' + SPELL_GROUP_CD[spellGroup(id)] + 's on all ' + spellGroup(id) + ' spells)' + (s.range ? ' · range ' + s.range : '') + (eff ? ' · ' + eff : '') + '</small></div>' + btn + '</div>';
      }).join('');
  },
  buildRow(C) {
    const bar = spellBar(C);
    const B = this.binds, on = (g, i) => this.binding && this.binding.grp === g && this.binding.i === i ? ' binding' : '';
    const kb = (g, i) => '<b>' + (on(g, i) ? '?' : keyLabel(B[g][i])) + '</b>';
    let h = '<div class="build"><span class="bt">Build ' + bar.length + '/' + BAR_MAX + '</span>';
    for (let i = 0; i < BAR_MAX; i++) {
      const id = bar[i];
      h += id ? '<div class="bslot' + on('spell', i) + '" data-a="barrm" data-v="' + id + '" data-bind="spell:' + i + '" draggable="true" data-drag="bar:' + id + '" title="' + esc(SPELLS[id].name + ' — click to remove, drag to reorder, right-click to set its hotkey') + '"><img src="' + SPELL_ICON[id] + '">' + kb('spell', i) + '</div>'
        : '<div class="bslot empty' + on('spell', i) + '" data-bind="spell:' + i + '" title="Right-click to set this slot\'s hotkey">' + kb('spell', i) + '</div>';
    }
    h += '</div><div class="build"><span class="bt">Potions &amp; runes</span>';
    ['health_potion', 'mana_potion'].forEach((id, i) => { h += '<div class="bslot' + on('pot', i) + '" data-bind="pot:' + i + '" title="' + ITEMS[id].name + ' — right-click to set its hotkey"><img src="' + ICON[id] + '">' + kb('pot', i) + '</div>'; });
    h += '<span class="bsep"></span>';
    for (let i = 0; i < B.rune.length; i++) {
      const id = this.runebar[i];
      h += '<div class="bslot' + (id ? '' : ' empty') + on('rune', i) + '" data-bind="rune:' + i + '" title="' + esc((id ? RUNES[id].name : 'Rune slot ' + (i + 1) + ' (runes you own and can use fill these in order)') + ' — right-click to set its hotkey') + '">' + (id ? '<img src="' + ICON[id] + '">' : '') + kb('rune', i) + '</div>';
    }
    h += '</div>';
    if (this.binding) h += '<p class="bindmsg">Press a key (Shift / Ctrl / Alt combos work) for this slot. Esc cancels, Backspace clears it.' + (this.bindMsg ? ' <b>' + esc(this.bindMsg) + '</b>' : '') + '</p>';
    return h;
  },
  itemCell(id, n, act, extra = '') {
    const it = ITEMS[id];
    return '<div class="cell' + (it.rare ? ' rare' : '') + '" ' + (it.rarity ? 'style="border-color:' + RARITY.find(R => R.key === it.rarity).color + '" ' : '') + (act ? 'data-a="' + act + '" data-v="' + id + '"' : '') + ' title="' + esc(it.name + ' — ' + itemDesc(it) + ' · sells for ' + it.value + 'g' + extra) + '"><img src="' + ICON[id] + '">' + (n > 1 ? '<em>' + n + '</em>' : '') + '</div>';
  },
  // bag and sell lists are split into tabs (late game has 100+ different items)
  bagTabs(ids) {
    const n = k => ids.filter(id => k === 'all' || itemCat(ITEMS[id]) === k).length, cur = this.btab || 'all';
    return '<div class="btabs">' + Object.keys(ITEM_CATS).map(k => '<button data-a="btab" data-v="' + k + '" class="' + (k === cur ? 'on' : '') + '">' + ITEM_CATS[k] + ' <small>' + n(k) + '</small></button>').join('') + '</div>';
  },
  inTab(id) { const c = this.btab || 'all'; return c === 'all' || itemCat(ITEMS[id]) === c; },
  pBag(C) {
    const bag = V.meta.bag, ids = Object.keys(bag).sort((a, b) => (ITEMS[a].junk ? 1 : 0) - (ITEMS[b].junk ? 1 : 0) || ITEMS[b].value - ITEMS[a].value);
    let h = '<div class="cols"><div><h3>Your equipment</h3><p class="hint">Click an equipped item to put it back in the shared bag.</p>' +
      SLOTS.map(s => { const id = C.equip[s]; return '<div class="eqrow">' + (id ? this.itemCell(id, 1, 'unequip').replace('data-v="' + id + '"', 'data-v="' + s + '"') : '<div class="cell"></div>') + '<span><small>' + SLOT_NAMES[s] + '</small><br>' + (id ? '<span style="color:' + (ITEMS[id].rarity ? RARITY.find(R => R.key === ITEMS[id].rarity).color : 'inherit') + '">' + ITEMS[id].name + '</span> <small>' + itemDesc(ITEMS[id]) + '</small>' : '<i class="dim">empty</i>') + '</span></div>'; }).join('') + '</div>';
    h += '<div><h3>Shared party bag</h3><p class="hint">Everyone in the party shares this bag and its gold. Click an item to equip it on yourself. Use potions with Q / E.</p>' + this.bagTabs(ids) + '<div class="grid">' +
      (ids.length ? ids.filter(id => this.inTab(id)).map(id => this.itemCell(id, bag[id], ITEMS[id].slot ? 'equip' : '', ITEMS[id].slot ? ' · click to equip' : '')).join('') : '<i class="dim">empty</i>') + '</div>';
    if (Net.isHost && typeof Host !== 'undefined' && Host.save) { // the host sees every saved character, online or not, and can take their gear off
      const on = new Set([...V.ps.values()].map(p => p.n)), all = Object.values(Host.save.chars).filter(c => c.voc && c !== C)
        .sort((a, b) => on.has(b.name) - on.has(a.name) || b.level - a.level);
      h += '<h3>Party <small>· every character in this save</small></h3><p class="hint">As the host, click anyone\'s item to put it in the shared bag, even when they are offline.</p><div class="pgear">' +
        (all.length ? all.map(c => '<div class="eqmini"><b>' + esc(c.name) + '</b> <small>' + VOCS[c.voc].name + ' ' + c.level + ' · ' + (on.has(c.name) ? '<span class="glow">online</span>' : 'offline') + '</small><div>' +
          SLOTS.map(s => c.equip[s] ? '<img class="click" data-a="unequipFor" data-c="' + esc(c.name) + '" data-v="' + s + '" title="' + esc(ITEMS[c.equip[s]].name + ' (' + SLOT_NAMES[s] + ') — click to put it in the shared bag') + '" src="' + ICON[c.equip[s]] + '">' : '').join('') + '</div></div>').join('')
          : '<i class="dim">nobody else yet</i>') + '</div></div></div>';
      return h;
    }
    h += '<h3>Party</h3>' + Object.values(V.meta.chars).filter(c => [...V.ps.values()].some(p => p.n === c.name) && c.voc).map(c =>
      '<div class="eqmini"><b>' + esc(c.name) + '</b> <small>' + VOCS[c.voc].name + ' ' + c.level + '</small><div>' + SLOTS.map(s => c.equip[s] ? '<img title="' + esc(ITEMS[c.equip[s]].name) + '" src="' + ICON[c.equip[s]] + '">' : '').join('') + '</div></div>').join('') + '</div></div>';
    return h;
  },
  pShop(lobby) {
    const bag = V.meta.bag, gold = V.meta.gold;
    const C = myChar();
    let h = '<div class="cols"><div><h3>Buy <small>· party gold: ' + gold.toLocaleString() + '</small></h3><p class="hint">Runes: any class can use one once it has the magic level. ' +
      'Shift+1..9 uses them on the tile under the mouse; clicking one on the hotbar lets you aim. Each use is a 2s rune cooldown. Rune prices rise as you open new hunting grounds; runes can\'t be sold.</p><div class="shop">' +
      shopList(V.meta).map(id => {
        const it = ITEMS[id], price = itemPrice(id, V.meta), r = RUNES[id];
        const can = !r || (C && runeAllowed(id, C.voc) && effML(C) >= r.ml && C.level >= r.lvl);
        return '<div class="srow' + (can ? '' : ' dim') + '">' + this.itemCell(id, 1, '') + '<span>' + it.name + (bag[id] ? ' <small>(have ' + bag[id] + ')</small>' : '') + '<br><small>' + itemDesc(it) + '</small></span><b>' + price.toLocaleString() + 'g</b>' +
          '<button ' + (!lobby || gold < price ? 'disabled' : '') + ' data-a="buy" data-v="' + id + '">Buy</button>' +
          (it.use || r ? '<button ' + (!lobby || gold < price * 10 ? 'disabled' : '') + ' data-a="buy" data-v="' + id + '" data-n="10">×10</button>' : '') +
          (r ? '<button ' + (!lobby || gold < price * 50 ? 'disabled' : '') + ' data-a="buy" data-v="' + id + '" data-n="50">×50</button>' : '') + '</div>';
      }).join('') + '</div></div>';
    const ids = Object.keys(bag).filter(id => ITEMS[id].value > 0).sort((a, b) => ITEMS[b].value * bag[b] - ITEMS[a].value * bag[a]);
    const junk = ids.filter(id => ITEMS[id].junk).reduce((s, id) => s + ITEMS[id].value * bag[id], 0);
    h += '<div><h3>Sell</h3><button ' + (!lobby || !junk ? 'disabled' : '') + ' data-a="sellJunk">Sell all creature products (' + junk + 'g)</button>' + this.bagTabs(ids) + '<div class="shop">' +
      ids.filter(id => this.inTab(id)).map(id => { const it = ITEMS[id]; return '<div class="srow">' + this.itemCell(id, bag[id], '') + '<span>' + it.name + ' <small>×' + bag[id] + '</small></span><b>' + it.value + 'g</b>' +
        '<button ' + (!lobby ? 'disabled' : '') + ' data-a="sell" data-v="' + id + '">Sell 1</button><button ' + (!lobby ? 'disabled' : '') + ' data-a="sell" data-v="' + id + '" data-n="9999">All</button></div>'; }).join('') + '</div></div></div>';
    return h;
  },
  pHunt() {
    const M = V.meta, run = M.run, selZ = M.selZ || 0, sel = M.sel || 0, host = Net.isHost, n = Math.max(1, V.ps.size);
    let h = '<p class="hint">' + (host ? 'You are the host: pick a hunting ground and tier, then everyone presses Ready.' : 'The host picks the hunting ground.') +
      ' Each wave has a <b>timer</b> — if it runs out, the next wave arrives on top of the survivors. Clear waves early for bonus gold.' +
      ' Waves are sized for 4 players; with ' + n + ' player' + (n > 1 ? 's' : '') + ' you face ' + Math.round(BAL.partyCount(n) * 100) + '% of the monsters.</p>';
    if (run) h += '<div class="note">Run in progress: ' + ZONES[ZONE_IDX[run.zone]].name + ' tier ' + run.tier + ', ' + run.wave + ' waves cleared — the next hunt there resumes from wave ' + (run.wave + 1) + '.' + (host ? ' <button data-a="abandon">Abandon run</button>' : '') + '</div>';
    // 50 hunting grounds in tabs: 'For you' (fits the party's level, plus the selected and newest), groups of 10, and quests
    const open = ZONES.filter(z => M.prog[z.id]).length, tab = this.htab || 'rec';
    const lvs = Object.values(M.chars).filter(c => c.voc && [...V.ps.values()].some(p => p.n === c.name)).map(c => c.level), avg = lvs.length ? lvs.reduce((a, b) => a + b) / lvs.length : 1;
    const minLv = z => parseInt(z.lvl, 10) || 1;
    const fit = ZONES.map((z, zi) => zi).filter(zi => M.prog[ZONES[zi].id] && minLv(ZONES[zi]) <= avg).slice(-3);
    const rec = new Set([...fit, open - 1, selZ]);
    const groups = []; for (let g = 0; g * 10 < open; g++) groups.push(g);
    const qOpen = QUEST_IDS.filter(id => M.prog[QUESTS[id].open]).length;
    h += '<div class="btabs"><button data-a="htab" data-v="rec" class="' + (tab === 'rec' ? 'on' : '') + '" title="Hunting grounds for the party\'s average level (' + Math.round(avg) + '), the newest one and the selected one">For your level</button>' +
      groups.map(g => '<button data-a="htab" data-v="g' + g + '" class="' + (tab === 'g' + g ? 'on' : '') + '">' + (g * 10 + 1) + '–' + Math.min(ZONES.length, g * 10 + 10) + ' <small>' + Math.min(10, open - g * 10) + ' open</small></button>').join('') +
      '<button data-a="htab" data-v="quests" class="' + (tab === 'quests' ? 'on' : '') + '">Quests <small>' + qOpen + '/' + QUEST_IDS.length + '</small></button></div>';
    const show = zi => tab === 'rec' ? rec.has(zi) || zi === open : tab[0] === 'g' ? Math.floor(zi / 10) === +tab.slice(1) : false;
    let lockedShown = false;
    ZONES.forEach((z, zi) => {
      if (!show(zi)) return;
      const pr = M.prog[z.id];
      if (!pr) {
        if (lockedShown) return; lockedShown = true;
        const more = ZONES.length - zi - 1;
        h += '<div class="zone locked"><h3>' + z.name + ' <small>· levels ' + z.lvl + '</small></h3><p>Locked — clear ' + ZONES[zi - 1].name + ' to open it.' + (more ? ' ' + more + ' more hunting grounds lie beyond.' : '') + '</p></div>'; return;
      }
      const on = zi === selZ && !M.selQ, full = on || tab === 'rec' || zi >= open - 3;
      h += '<div class="zone' + (on ? ' sel' : '') + (full ? '' : ' compact') + '"><h3>' + z.name + ' <small>· levels ' + z.lvl + ' · best wave ' + pr.best + '/' + WAVE_TPL.length + ' · cleared ' + pr.clears + '×</small></h3>' + (full ? '<p>' + z.desc + '</p>' : '') + '<div class="tiers">';
      for (let t = 0; t <= pr.maxTier; t++) {
        const m = tierMul(t);
        h += '<button class="' + (on && t === sel ? 'on' : '') + '" ' + (host ? 'data-a="zone" data-v="' + zi + '" data-t="' + t + '"' : 'disabled') + ' title="Monster HP ×' + m.hp.toFixed(1) + ', damage ×' + m.dmg.toFixed(2) + ', exp & gold ×' + m.exp.toFixed(1) + '">Tier ' + t + '</button>';
      }
      h += '</div>';
      if (on) h += '<ol class="waves">' + zoneWaves(zi).map((w, wi) => '<li>' + w.map(([t, c]) => (MONS[t].boss ? '<b class="boss">' + MONS[t].name + '</b>' : Math.max(1, Math.round(c * BAL.partyCount(n))) + '× ' + MONS[t].name)).join(', ') + ' <small class="dim">· ' + WAVE_TIME[wi] + 's</small></li>').join('') + '</ol>';
      h += '</div>';
    });
    if (tab !== 'quests' && M.selQ) h += '<p class="hint">Selected: quest <b>' + QUESTS[M.selQ].name + '</b> (see the Quests tab).</p>';
    if (tab === 'quests') h += '<h3 class="qhead">Quests <small>· optional, hard, one-time rewards</small></h3>';
    let qLocked = 0;
    if (tab === 'quests') for (const id of QUEST_IDS) {
      const q = QUESTS[id], st = (M.quests || {})[id] || { done: 0, tries: 0 }, open = !!M.prog[q.open], on = M.selQ === id;
      if (!open && qLocked++) continue; // only the next locked quest is listed
      const rew = q.reward.map(r => '<img class="ico16" src="' + ICON[r] + '" title="' + esc(ITEMS[r].name + ' — ' + itemDesc(ITEMS[r])) + '">').join('');
      if (!open) { h += '<div class="zone locked"><h3>' + q.name + ' ' + rew + '</h3><p>Locked — opens with ' + ZONES[ZONE_IDX[q.open]].name + '.</p></div>'; continue; }
      h += '<div class="zone quest' + (on ? ' sel' : '') + '"><h3>' + q.name + ' ' + rew + ' <small>· ' + (st.done ? '✔ completed ' + st.done + '× (repeat for gold)' : st.tries ? st.tries + ' attempts' : 'not attempted') + '</small></h3>' +
        '<p>' + q.desc + '</p><p class="rule">⚠ ' + q.rule + '</p><div class="tiers"><button class="' + (on ? 'on' : '') + '" ' + (host ? 'data-a="quest" data-v="' + id + '"' : 'disabled') + '>' +
        (on ? 'Selected — press Ready' : 'Select quest') + '</button> <small class="dim">' + Math.floor(q.limit / 60) + ' min limit · monsters like ' + ZONES[q.z].name + '</small></div></div>';
    }
    if (tab === 'quests' && qLocked > 1) h += '<p class="hint">' + (qLocked - 1) + ' more quests are hidden deeper in the world.</p>';
    h += '<p class="hint">Clearing tier 0 of a hunting ground unlocks the next one and its gear in the shop. Clearing any tier unlocks the next tier (stronger monsters, more exp, gold and loot). Monsters attack the closest player first, then whoever hurts them most (knights can taunt with Challenge).</p>';
    return h;
  },
  buildClassSel() {
    $('classGrid').innerHTML = Object.keys(VOCS).map(k => {
      const v = VOCS[k], spr = playerSprite(k, v.start.weapon, v.start.shield);
      return '<div class="cls" data-a="class" data-v="' + k + '"><img src="' + spr.img.toDataURL() + '"><h3 style="color:' + v.color + '">' + v.name + '</h3><p>' + v.desc + '</p>' +
        '<small>+' + v.hpLv + ' HP / +' + v.mpLv + ' mana per level</small></div>';
    }).join('');
  },
};
