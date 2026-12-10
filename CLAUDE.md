# Rookguard Hunts — agent guide

Rookguard Hunts is a browser co-op game for up to 4 friends, inspired by Tibia: an incremental, wave-survival RPG.
- Play is peer-to-peer. One player's browser hosts the world and saves it every 10 seconds; friends join with a 5-character room code.
- The game is made for one group of friends, so keep security light and favour simplicity.
- It is vanilla JS and Canvas 2D: no framework, no build step, no package.json.

Read before changing anything:
- [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md): what the game is and the rules every feature follows.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): code layout, host/client model, network protocol and save format.
- [docs/BALANCE.md](docs/BALANCE.md): balance philosophy, the knobs, the simulator, and current numbers.

## Workflow (do this for every change)

1. Edit files in `js/`, `style.css` and `index.html`. Never edit `RookguardHunts.html` by hand: it is generated.
2. If the change touches balance (stats, costs, waves, loot, spells), run the simulator and compare against the targets in docs/BALANCE.md.
3. Test in a browser.
   - Serve the files over HTTP; `file://` does not work for the multiplayer code.
   - Run `powershell -File tools/serve.ps1 -Root (Get-Location).Path -Port 8765` in the background, then open `http://localhost:8765/`.
   - Check the browser console for errors.
4. Rebuild the single-file bundle with `powershell -File tools/build.ps1`.
5. Update the docs this change affects, especially the numbers tables in BALANCE.md and the content lists in GAME_DESIGN.md.
6. Commit, then `git push origin main`.
   - The owner wants **every update pushed without asking**. GitHub Pages serves `main` from the repo root.
   - On the owner's machine git is at `C:\Program Files\Git\cmd\git.exe`.

There is no Node or Python on the owner's machine. Run JS through the browser, for example the simulator page.

## Hard constraints

- **Load order matters.** All scripts are plain globals, loaded in this order: `data, sprites, world, host, net, render, ui, main`. The bundle script inlines them in the same order.
  - `world.js` uses `THEMES` from `sprites.js`.
  - `rng()` lives in `data.js`.
- **The host is authoritative.** Clients only send intents such as `{t:'dir'}`, `{t:'cast'}` or `{t:'buy'}`. Game logic belongs in `Host`, never in the client or UI.
- **Bandwidth is precious.** Friends who can't connect directly go through a Metered TURN relay with a 500 MB/month quota.
  - Snapshots are delta-encoded at 10/s; see ARCHITECTURE.md.
  - Don't add per-tick data to snapshots without measuring. The host's sidebar shows the upload rate.
  - The TURN credentials are in `js/net.js` on purpose, by the owner's choice.
- **Saves are forward-compatible.**
  - When you rename or remove item, spell or zone ids, add a mapping to `MIGRATE_ITEMS`, extend `migrateSave()` in `host.js`, and bump `save.v`.
  - Never break existing saves in localStorage key `rookguard_save_v1`. The key name stays the same even though the format is now v2.
- **Maps are deterministic.** Every peer builds identical maps from fixed seeds, so maps are never sent over the network. Keep `buildMaps()` deterministic.
- **The simulator runs the real host code headless** (`Host.headless = true`). Keep `Host` free of DOM and network calls outside the `headless` guards.
- **Art.** All art is generated in code from 16×16 pixel strings plus palettes; there are no image files. Use original art only, in the Tibia-like oblique top-down style: objects drawn 8px up-left, 32px tiles. Don't copy real Tibia assets or names of specific Tibia characters.

## Quick map

| Want to change… | Look at |
|---|---|
| Stats, costs, curves | `BAL` at the top of `js/data.js` |
| Classes | `VOCS` in `js/data.js` |
| Items and gear tiers | `GEAR` (generated as `<family><tier>`, e.g. `sword3`), uniques and potions in `ITEMS` (`js/data.js`) |
| Spells | `SPELLS` (`js/data.js`); spell behaviour in `Host.cast` (`js/host.js`); ally targeting `Host.allyOf / mostWounded` |
| Runes | `RUNES`, `runeRange` (`js/data.js`); `Host.useRune`, fields and walls in `Host.updateFields`; aiming in `UI.useRune` |
| Quests | `QUESTS` (`js/data.js`); `Host.startQuest / updateQuest / endQuest`; maps `q_*` in `buildMaps` (`js/world.js`) |
| Monsters | `MON_DEFS` (`js/data.js`); art in `MON_ART` / `MON_PAL` (`js/sprites.js`); AI in `Host.updateMonster` |
| Zones and waves | `ZONES`, `WAVE_TPL`, `WAVE_TIME` (`js/data.js`); arena generator `buildArena` (`js/world.js`); themes `THEMES` (`js/sprites.js`) |
| Generated zones 10–49 | `BANDS`, `GEN_ZONE_NAMES`, `upgradeMech` (`js/data.js`); tinted art via `tintDeep` (`js/sprites.js`); late growth `zoneStep` / `BAL.zoneLate`, `lateMul` |
| Wave flow and timers | `Host.startHunt / nextWave / updateWave / endRun` |
| Loot | `Host.killMon` |
| UI panels | `js/ui.js` (`pChar`, `pSpells`, `pBag`, `pShop`, `pHunt`) |
| Rendering | `js/render.js` (`R.draw`) |
| Networking | `js/net.js` (PeerJS), `Host.sendSnap`, `Client.applySnap` |
| Bot behaviour for the simulator | `js/sim.js` |

The project's [Memory](docs/MEMORY.md) file keeps decisions and history that aren't obvious from the code; read it too.
