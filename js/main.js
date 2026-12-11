'use strict';
// ============================================================
// Title screen / boot
// ============================================================
const Main = {
  init() {
    buildArt(); buildMaps(); UI.init();
    const nm = localStorage.getItem(NAME_KEY) || '';
    $('tName').value = nm;
    const hash = (location.hash || '').replace('#', '').toUpperCase();
    if (/^[A-Z0-9]{5}$/.test(hash)) $('tCode').value = hash;
    this.slot = clamp(+localStorage.getItem(SLOT_KEY) || 1, 1, SAVE_SLOTS);
    this.showSaveInfo();
    $('tSlots').addEventListener('click', e => { const b = e.target.closest('[data-slot]'); if (!b) return; this.slot = +b.dataset.slot; localStorage.setItem(SLOT_KEY, this.slot); this.status(''); this.showSaveInfo(); });
    $('bNew').onclick = () => this.host(true);
    $('bContinue').onclick = () => this.host(false);
    $('bJoin').onclick = () => this.join();
    $('tCode').addEventListener('keydown', e => { if (e.key === 'Enter') this.join(); });
    $('bExport').onclick = () => this.exportSave();
    $('bImport').onclick = () => $('fImport').click();
    $('fImport').onchange = e => this.importSave(e.target.files[0]);
  },
  key() { return saveKeyFor(this.slot || 1); },
  loadSave(n) { try { const s = JSON.parse(localStorage.getItem(n ? saveKeyFor(n) : this.key())); return s && s.chars ? s : null; } catch (e) { return null; } },
  showSaveInfo() {
    const s = this.loadSave();
    let h = '';
    for (let n = 1; n <= SAVE_SLOTS; n++) {
      const o = this.loadSave(n), top = o ? Object.values(o.chars).filter(c => c.voc).sort((a, b) => b.level - a.level)[0] : null;
      h += '<button data-slot="' + n + '" class="' + (n === this.slot ? 'on' : '') + '" title="' + (o ? esc(Object.values(o.chars).map(c => c.name).join(', ')) : 'Empty slot') + '">Slot ' + n + '<small>' + (o ? esc(top ? top.name + ' ' + top.level : 'new world') : 'empty') + '</small></button>';
    }
    $('tSlots').innerHTML = h;
    $('bNew').textContent = s ? 'Host a new game in slot ' + this.slot : 'Host a new game';
    $('bContinue').hidden = !s;
    $('tSaveInfo').innerHTML = s ? 'Saved game: ' + Object.values(s.chars).map(c => esc(c.name) + (c.voc ? ' (' + VOCS[c.voc].name + ' ' + c.level + ')' : '')).join(', ') +
      ' · ' + s.gold + ' gold · ' + ZONES.filter(z => s.prog[z.id]).length + '/' + ZONES.length + ' hunting grounds open<br><small>last saved ' + new Date(s.updated).toLocaleString() + '</small>' : '';
  },
  name() {
    const n = $('tName').value.replace(/[^\w \-']/g, '').trim().slice(0, 16);
    if (!n) { this.status('Enter a character name first.', true); $('tName').focus(); return null; }
    localStorage.setItem(NAME_KEY, n); return n;
  },
  status(s, err) { $('tStatus').textContent = s; $('tStatus').className = err ? 'err' : ''; },
  busy(b) { for (const id of ['bNew', 'bContinue', 'bJoin']) $(id).disabled = b; },

  host(fresh) {
    const name = this.name(); if (!name) return;
    let save = this.loadSave();
    if (fresh && save && !confirm('Start a NEW game in slot ' + this.slot + '? This replaces the world saved in that slot (export it first if you want a backup, or pick an empty slot).')) return;
    if (fresh || !save) save = newSave(Net.randomCode());
    this.busy(true); this.status('Opening room…');
    Net.startHost(save.code, (ok, err) => {
      if (!ok) { Net.online = false; this.status(err, true); Net.code = 'SOLO'; }
      else save.code = Net.code;
      Host.init(save); Host.saveKey = this.key();
      Host.addPlayer('host', name);
      V.myId = 'host'; V.myName = name;
      Host.doSave();
      startHostLoop();
      this.enterGame();
      if (ok) UI.log('Room open! Tell your friends to join with code ' + Net.code + ' (click the code to copy it).', '#a0ffa0');
      else UI.log('Playing offline: ' + err, '#ffb040');
    });
  },
  join() {
    const name = this.name(); if (!name) return;
    const code = $('tCode').value.trim().toUpperCase();
    if (!/^[A-Z0-9]{5}$/.test(code)) { this.status('Room codes are 5 letters/numbers.', true); return; }
    this.busy(true); this.status('Connecting to room ' + code + '…');
    Net.join(code, (ok, err) => {
      if (!ok) { this.busy(false); this.status(err, true); return; }
      this.status('Connected! Waiting for the host…');
      Net.send({ t: 'hello', name });
    });
  },
  enterGame() {
    if (!$('app').hidden) return;
    $('title').hidden = true; $('app').hidden = false;
    R.init();
    UI.log('Welcome to Rookguard! WASD/arrows move · click or Space to target · 1-9 spells · Q/E potions (rebind them: right-click a slot in the Spells tab) · Shift+1-9 runes at the mouse · right-click a friend to pick your ally · Enter to chat.', '#ffe080');
  },
  exportSave() {
    const s = localStorage.getItem(this.key()); if (!s) { this.status('Slot ' + this.slot + ' is empty.', true); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([s], { type: 'application/json' }));
    a.download = 'rookguard-save-slot' + this.slot + '-' + new Date().toISOString().slice(0, 10) + '.json'; a.click();
  },
  importSave(f) {
    if (!f) return;
    f.text().then(t => {
      const s = JSON.parse(t); if (!s || !s.chars || !s.prog) throw new Error('bad');
      if (this.loadSave() && !confirm('Replace the world in slot ' + this.slot + ' with the imported one?')) return;
      localStorage.setItem(this.key(), JSON.stringify(s)); this.showSaveInfo(); this.status('Save imported into slot ' + this.slot + '. Press "Continue saved game".');
    }).catch(() => this.status('That file is not a Rookguard save.', true));
  },
};
addEventListener('load', () => Main.init());
