# Architecture

## Files

| File | Role |
|---|---|
| `index.html` | DOM: title screen, game screen (canvas, top bar, hotbar, chat, side panel), modal panels. Loads PeerJS 1.5.4 from unpkg. |
| `style.css` | All styling. |
| `js/data.js` | Pure data and formulas: constants, `BAL`, classes, generated gear, spells, cost and damage formulas, monsters (`MON_DEFS` → `MONS` via `buildMonsters()`), zones and waves, `rng()`. No DOM. |
| `js/sprites.js` | Procedural art: `art()` turns 16×16 strings plus a palette into canvases with an auto outline. Player sprites (outfit plus weapon/shield overlays, cached), monster sprites, item icons, zone `THEMES` and tiles, decorations, spell icons. `buildArt()`. |
| `js/world.js` | Deterministic maps: `buildArena(zone, seed)` per zone, `buildTemple()`, `MAPS`, BFS pathfinding `bfsStep()`. |
| `js/host.js` | `Host`: the whole authoritative simulation (players, waves, monster AI, combat, loot, spells, lobby actions), save and migration, snapshot/meta encoding. Also `newSave`, `newChar`, `migrateSave`, `shopList`, `unlockedZones`. |
| `js/net.js` | `Net`: PeerJS host/join, ICE servers (STUN plus Metered TURN), send/broadcast, upload-rate meter. `startHostLoop()` runs a Web Worker timer at 50ms so the host keeps simulating while its tab is in the background. |
| `js/render.js` | `V`: the client view state. `Client` applies snapshots and meta. `R` is the canvas renderer with interpolated movement, row-sorted objects and creatures, effects, names and bars. |
| `js/ui.js` | `UI`: input (keys and clicks, sent as intents), side panel, hotbar, chat log, modal panels (Character, Spells, Bag, Shop, Hunts), class picker. |
| `js/main.js` | `Main`: title screen, save slots, host/continue/join, export/import save. |
| `js/sim.js` and `sim.html` | Balance simulator: the real `Host` run headless with bots (see BALANCE.md). Not part of the bundle. |
| `tools/build.ps1` | Generates `RookguardHunts.html` (everything inlined). |
| `tools/serve.ps1` | A tiny static HTTP server for local testing (`-Root <path> -Port 8765`). |
| `RookguardHunts.html` | **Generated**: the single-file build. Commit it after every change. |

## Runtime model

- **Host.** The host's browser runs `Host.tick(dt)` every 50ms from the worker timer. The host is also a player, with player id `'host'`. Its own intents go straight to `Host.act('host', msg)` through `Net.send`.
- **Clients.**
  - A client connects over a PeerJS DataConnection (reliable, JSON) to the peer id `PEER_PREFIX + code` (`rookguard-hunts-XXXXX`).
  - It sends `{t:'hello', name}` and then only intents.
  - Its character is keyed by **name** in the host's save, so the same name gets the same character back.
- **Leaving and kicking** (handled in `net.js` before messages reach `Host.onMsg` / `Client.onMsg`):
  - On `pagehide` / `beforeunload` a client sends `{t:'bye'}` and the host removes it at once; the host broadcasts `{t:'bye'}` too, which shows clients the "Disconnected" screen. Don't destroy the peer in the handler, or the message is lost.
  - Clients send `{t:'hb'}` every 3s. `Net.meter` (host) drops any friend silent for 12s, for crashes and lost networks. WebRTC's own `close` event can take much longer or never fire.
  - `Host.kick(pid)` (host right-clicks a friend in the party list, then confirms) sends `{t:'kick'}`, then closes the connection; the client shows "You were kicked from the room". They can rejoin with the code (light security by design).
- **Intents** (handled in `Host.act`):
  - Movement and combat: `dir` (held direction), `target`, `cast`, `pot`, `rune` (`{r, x, y}`; target runes use the current target), `ally` (`{id}` or `id: null`).
  - Character: `class`, `spend`, `learn`, `upspell`, `bar` (`{t:'bar', v:[spell ids]}`: the spell build, validated by the host), `equip`, `unequip`, `unequipFor` (`{t:'unequipFor', c: name, s: slot}`, host only: takes an item off any saved character, online or offline, into the shared bag; the host's UI reads `Host.save.chars` directly, nothing extra goes over the network).
  - Shop and lobby: `buy`, `sell`, `sellJunk`, `ready`, `chat`.
  - Host only: `zone`, `tier`, `quest` (select or toggle a quest instead of a zone), `retreat`, `abandon`.
  - Lobby-only actions are rejected during a hunt.
- **Host → clients:**
  - **Snapshots** `{t:'s'}` at 10/s (`SNAP_EVERY`) as **deltas**:
    - `h`: a header (phase, map, zone, wave, wave state, timer and its max, monsters left, tier, countdown), sent only when it changed.
      - `fl`: fire fields and magic walls as `[x, y, 'f'|'w']`.
      - `q`, `qp`, `qa`, `qh`, `sk`: quest id, progress (a number for the first four quests, a short status string for the later ones), vault altars, whether all altars are held, and how many floor rings have sunk (Sinking Sanctum; clients shade them). Always present (0 when unused) because clients merge header keys.
    - `p`: player rows that changed. Layout: `[id, name, voc, level, x, y, hp, maxHp, mp, maxMp, dir, target, dead, speed, ready, weapon, shield, buffs]`. `buffs` is a string of `h`/`g`/`w`/`p`/`e`/`a`/`r` (haste, guard, ward, poison, empower, aegis shield, regrowth).
    - `m`: monster rows that changed. Layout: `[id, type, x, y, hp, maxHp, dir, speed, invulnerable]`.
    - Telegraphs cost no per-tick data: `fx {k:'tele', tl:[x,y,x,y...], d: windup, c}` is sent once and clients animate it; `fx {k:'boom', tl, c}` when it lands. The host keeps the authoritative list in `S.tele` (`Host.addTele / updateTele`).
    - `fx {k:'rep', s: title, r: [[name, dealt, taken, healedSelf, healedOthers]]}`: the wave/hunt combat report.
    - Boss mechanics, also sent once: `fx {k:'blind', d}` (clients black out the screen for d seconds), `fx {k:'pmark', id, r, d, c}` (a stack or spread square that follows player id for d seconds). Totems and cages are ordinary monsters (`MONS[type].object`) in the snapshot, so they cost nothing extra; cages are left out of `S.occ` (`noOcc`) so they sit on their prisoner.
    - `gp`/`gm`: ids of players or monsters that are gone.
    - `fx`: events (damage numbers, projectiles, areas, deaths, logs, banners, speech).
    - `me`: the receiving player's private data `[spellCooldowns, potionCd, allyId, runeCd]`.
    - `f: 1` marks a full keyframe, sent on map change, on join, and every 10s.
  - **Meta** `{t:'m'}`: characters in the room, bag, gold, progress, current run, selected zone and tier, room code, online flag, last save time.
    - Sent when something changed (`markMeta()`).
    - Throttled to 0.2s in the lobby and 1s during hunts.
- **Bandwidth:**
  - Measured at about 210 bytes per snapshot, or about 2.4 KB/s (≈8.5 MB/h) with 2 players and 15 monsters. Before delta encoding it was 10× more.
  - The host sidebar shows the live upload rate. The TURN relay quota is 500 MB/month (Metered free tier).
- **Rendering.**
  - Clients render positions interpolated toward the tile at creature speed.
  - Red damage numbers also spawn blood client-side, which saves sending blood events.
  - Maps are never sent: each peer runs `buildMaps()` with the same seeds.

## Connection details

- `Net.startHost` registers the room code from the save. If the id is taken it retries with a random code; after 12s it falls back to solo/offline.
- `Net.join` times out after 15s.
- ICE servers are Google STUN, Metered STUN, and Metered TURN over udp/tcp on ports 80 and 443 plus turns:443. The owner's credentials are in `net.js`.
- A free alternative that was discussed: Cloudflare Realtime TURN, 1 TB/month free. It needs short-lived credentials minted by a Worker, because the API key must not be public.

## Save format (`localStorage['rookguard_save_v1']`, `v: 2`)

Save slots (owner request: a solo world next to the group one): 5 slots on the title screen. Slot 1 is `rookguard_save_v1` (old saves stay there), slot n is `rookguard_save_v1_s<n>` (`saveKeyFor` in data.js). The chosen slot is remembered in `rookguard_slot`; `Host.saveKey` is set when hosting, so autosaves go to that slot. New game, continue, export and import all act on the selected slot.

Custom hotkeys live in `localStorage.rookguard_keys` (`{spell: [12], pot: [2], rune: [10]}` key combos such as `q`, `shift+1`, `ctrl+f`), per browser, never sent to the host.

```js
{ v: 2, code: 'TP8ET', gold, bag: { itemId: count },
  chars: { [name]: { name, voc, level, exp /*unspent*/, totalExp, skills: {sword,axe,club,dist,shield,ml},
                     equip: { head, neck, body, weapon, shield, legs, ring, feet }, spells: { id: level }, bar?: [spell ids] (the build; optional, older saves have none), kills, deaths } },
  prog: { [zoneId]: { maxTier, clears, best } },   // a key exists only when the zone is unlocked
  run: null | { zone, tier, wave },                // resume point of an interrupted hunt
  quests: { [questId]: { done, tries, got } },     // added 2026-12-10; got (2026-12-12) = reward ids already given; migrateSave adds {} when missing
  created, updated }
```

- Runes are ordinary bag items (`bag.r_sd = 12`). Quests are never resumed: an interrupted quest just ends.
- Quest maps (`q_dojo`, `q_hall`, `q_vault`, `q_chamber`) are built by `buildMaps()` from fixed seeds like the zones.

- `migrateSave()` turns v1 saves (Rookguard only, handmade item ids) into v2 using `MIGRATE_ITEMS`. Unknown items are dropped.
- The player's name is stored under `rookguard_name`.
- Export and import write and read this same JSON.

## Headless mode

When `Host.headless = true`:
- No `fx` events are queued.
- No snapshots or meta are sent, no localStorage writes happen, and no window listeners are added.
- `Host.hooks.{start, end, upgrade, quest}` let the simulator observe runs.

`sim.html` defines a stub `Net = {code, online}` and calls `buildMaps()` without `buildArt()`.
