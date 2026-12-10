# Balance notes

All tunable numbers live in `BAL` (and `MON_DEFS`, `WAVE_TPL`, `WAVE_TIME`) in `js/data.js`.

## Design rules (from research on incremental / RPG progression)

- **Every run pays out.** You keep all exp, gold and loot even after a defeat, so each run lets every player buy at least one upgrade.
- **Income grows by moving forward, not by grinding.**
  - Exp and gold per kill grow about 3× per hunting ground (`BAL.zone`).
  - Training costs grow polynomially (`a + b·L²`), so staying in an old zone gives fewer levels per run and nudges you onward.
  - Player power still keeps pace with the next zone's monsters.
- **No walls.** Monster HP (×2.3) and damage (×1.75) per zone are tuned so that the frontier zone is usually lost once or twice, then cleared after one farming run.
- **Endless endgame.** Every cleared tier unlocks the next one (HP ×(1+0.6t), damage ×(1+0.35t), rewards ×(1+0.5t)).
- **Balanced for 4 players.**
  - Waves are written for a party of 4 and scaled down for smaller parties: monster count ×(0.25 + 0.1875n), boss HP ×(0.4 + 0.15n).
  - Small parties get a little more exp per kill: ×(4/n)^0.35.
- **Timed waves.**
  - Each wave has a clock (40–58s; the boss wave gets 120s).
  - When the clock runs out, the next wave arrives on top of whatever is still alive.
  - Clearing early pays a speed bonus and gives a 3s breather.
  - Fallen players rejoin at the start of each wave.

## Simulator

Open `sim.html?players=4&hours=6` (optionally `&voc=knight`) through a local web server. It runs the real host code headless with bot players:
- Between runs, bots train, buy and equip.
- In a hunt, bots target monsters, kite, heal, taunt and use potions.

Results end up in `window.SIM.summary`.

Results with the current numbers:

| Party | Rookguard | Sewers | Orc Fortress | Swamp | Desert | Dragon's Roost | Runs with no upgrade available |
|---|---|---|---|---|---|---|---|
| 4 bots | 12–14 min | 32–70 min | 52–92 min | 71–104 min | 92–132 min | 175–212 min, then endless tiers | 0–1 of ~70 |
| 1 knight | 57 min | 109 min | slow but steady | | | | 2 of 34 |

Wave 1 on a fresh character:
- With 4 players, someone drops to about 45% HP.
- Solo, the knight dropped to 28% and 4% HP on the first two runs.
