# Balance

All tunable numbers live in `js/data.js`:
- `BAL`: the curves.
- `MON_DEFS`: monster stats, relative to their zone's baseline.
- `WAVE_TPL` and `WAVE_TIME`: wave composition and timers.
- `GEAR`: item stats per tier.
- `SPELLS`: power, cost, cooldown and price.

## Goals (from research on incremental and RPG progression)

1. **Always progress available.** After every run, win or lose, each player can buy at least one upgrade. You keep all exp, gold and loot on defeat. *Metric: runs where a player had no affordable upgrade, which should be about 0.*
2. **Short time between upgrades.** Runs last about 3–6 minutes, and each visit to the temple typically buys 3–15 upgrades per player.
3. **Flow, no walls.** A new zone usually beats the party once or twice. After one farming run in the previous zone it is cleared. Each zone takes about 15–40 minutes for a party of 4.
4. **Grinding isn't the answer.**
   - Income (exp and gold) multiplies by about 3× per zone (`BAL.zone.exp`).
   - Training costs grow polynomially (`a + b·L²`), so staying in an old zone gives fewer levels per run and pushes the party forward.
   - Polynomial costs also mean skills and levels **keep pace** with exponential monster growth. Exponential costs created a hard wall at Dragon's Roost (see the history below).
5. **Endless endgame.** Infinite tiers per zone: monster HP ×(1+0.6t), damage ×(1+0.35t), exp and gold ×(1+0.5t), loot ×(1+0.2t).
6. **Early danger.** Even solo, wave 1 should be able to kill a fresh character. The owner explicitly complained that wave 1 felt too safe.

Sources: Eric Guan, *Idle Game Design Principles*; Game Developer, *The Math of Idle Games* I–III and *Balancing tips: Idle Idol*; Sam Novak, *Progression curves in game design*; Game Developer, *Power progression in games*; Raiden Studio, *Designing rewarding progression in MMORPGs*; gamedesignskills.com, *Game progression*; howtomakeanrpg.com, *Power progression*.

## The knobs (current values)

| Knob | Value | Meaning |
|---|---|---|
| `BAL.lvl` | `[20, 6, 2]` | Exp for level L→L+1 = 20 + 6·L² |
| `BAL.skill` | `[8, 2.2, 2]` | Melee, distance or shielding at value v: (8 + 2.2·(v−9)²) × class multiplier |
| `BAL.ml` | `[15, 6, 2]` | Magic level v: (15 + 6·(v+1)²) × class multiplier |
| `BAL.base` | hp 38, atk 10, exp 4, gold 2 | Zone-0 "1.0" monster (`MON_DEFS` scale it per monster) |
| `BAL.zone` | hp ×2.3, atk ×1.75, exp ×3.0, gold ×2.6 | Growth per zone for zones 1–9; armour = 1 + 2.5·zone (+1.5 per zone after 9) |
| `BAL.zoneLate` | lvl 1.024, atk 1.045, exp 1.09, gold 1.1, jump 1.8, hpJump 1.3 | Zones 10+ (`zoneStep`): HP × lvl × (sword tier growth), ×hpJump once at zone 10; exp × 1.09 and gold × 1.1 (both × jump at zone 10); atk eases from 1.75 to 1.045 (`zoneTaper` 1.5) |
| `BAL.gearLate` | 1.05 | Gear stat growth per tier from tier 11, eased the same way |
| `BAL.partyCount(n)` | 0.25 + 0.1875n | Monster count multiplier (1p: 44%, 2p: 63%, 3p: 81%, 4p: 100%) |
| `BAL.bossHp(n)` | 0.4 + 0.15n | Boss HP multiplier |
| `BAL.partyExp(n)` | (4/n)^0.35 | Exp per kill for small parties (1p: ×1.62) |
| `BAL.gearPrice` | 2.7 | Shop price multiplier per gear tier |
| `BAL.runePrice` | 1.9 | Rune price × 1.9^(hunting grounds opened − 1) up to zone 9, then × gold growth^0.9 (`runeCost`); base prices 5–60g in `RUNES` |
| `BAL.runePow` | 0.3 | Rune power +30% per hunting ground opened up to zone 9, then × monster HP growth^0.6 (`runeMul`) |
| `lateMul` / `lateHeal` | weapon atk ÷ tier-10 atk / √(level/450) | Late-game multiplier on damage spells and attack runes (weapon tier 11+) / on healing spells |
| `RUNE_EXHAUST` / `RUNE_RANGE` | 2 s / 7 | Shared rune cooldown and range |
| `SPELL_MAX` | 20 | Spell levels: +15% power each, cooldown −5% each up to level 10 |
| `BAL.speedBase/speedLv/speedCapLvl` | 2.6, 0.008, 200 | Player speed 2.6 → 4.2 tiles/s at level 201, then flat |
| `BAL.monSpeedZone/monSpeedCap` | 0.025, 16 | Monster speed +2.5% per zone, up to +40% |
| `BAL.teleReact/teleTile` | 0.45 s, 0.34 s | Telegraph windup = react + tile × tiles to escape (−15% by zone 10) |
| `BAL.mobSkillDmg` | 1.6 | Telegraphed mob skills vs the old instant AoE |
| `BAL.mechDmg` / `BAL.mechPct` | 1.0 / 0.33 | Boss and quest mechanics: zone atk × `BOSS_MECH.dmg` × mechDmg, plus 33% of the victim's max HP |
| `BAL.healMul` / `BAL.wardShare` | 0.75 / 0.5 | Self-heals only ×0.75 (heals on others full); Mana Ward soaks half of each hit |
| `BAL.totemPct` / `BAL.totemHp` | 0.6 / 0.008 | Doom Totem blast: 60% of everyone's max HP per totem left standing; each totem has 0.8% of its boss's HP |
| `BAL.stackPct` | 1.4 | Stack: everyone within 2 sqm of the marked player splits 140% of max HP (alone dead, 2 → 70%, 4 → 35%) |
| `BAL.spreadPct` | 0.25 | Spread circle: zone mechanic damage + 25% max HP to everyone inside it |
| `BAL.cageHp` | 0.035 | Cage HP as a share of its boss's HP; doom cages kill after 15–18s (parties of 3+) |
| `BAL.sweepLead` | 0.9 | Circling wave: seconds of warning per tile (one step every 0.3s, 24 steps) |
| `VOCS.knight.dmgTaken` | 0.9 | Knights take 10% less damage from everything |
| `VOCS.knight.threat` / `BAL.tauntLock` | 3 / 3s | Knights' damage counts 3× for threat; taunted monsters stay on the knight 3s unless they have no path to them |
| `Host.scaleN` | max(2, party) in quests | Quests scale monster counts and boss HP as for at least two players |
| `BAL.catchUp` | r < 1: min(2, max(1.1, 1 + 2.5 (1 − r)²)); r = 1: 1 | Exp multiplier from level / party top level |
| `BAL.runeDrop` | 0.015 | Chance per kill for 1-2 runes (bosses 50% for 2-4); was 0.04 / 2-5, too many |
| `RARITY` | u/r/e/l: ch 18/7/2/0.5%, ahead 0.5/1/2/3 tiers | Drop rarity per gear drop (bosses ×3 chance); stats = shop item `ahead` tiers on × `famTwist` (0.98–1.04); regen keeps 1 decimal |
| `SPELL_CD` / `SPELL_GROUP_CD` | 2–40 s / attack 2, heal 2, support 1 | Own cooldown per spell plus a shared group cooldown |
| `BAL.spellAtkMul` | 1.5 | All attack spells (on top of ×(new cd / old cd)^0.6 for spells whose cooldown went up) |
| `SPELL_MANA_PCT` | 3–15% | Knight spells cost max(flat cost, % of max mana) |
| `BAL.manaPerLv` / `manaPerLvMage` / `manaLv` / `manaExp` | 0.02 / 0.10 / 120 / 0.45 | Spell mana ×(1 + 0.02 (spell lv − 1)), sorcerers and druids 0.10; non-% spells also ×(level × mpLv / (30 × 120))^0.45 past level 120 |
| `BOOK_ML` | r 0.03 / e 0.05 / l 0.08 | Rare+ spellbooks: bonus magic level = share of `tierLevel(tier)` |
| `BOSS_MECH[].dmg` | 2.6–3.2 | Boss mechanic hit = zone atk × dmg × 0.8–1.2 |
| `GEAR_TIERS` | 50 | Tiers 7–10 extrapolate the last two tiers' growth (at least ×1.15); 11+ ease toward `gearLate`; prices follow gold income past tier 10 |
| `WAVE_TIME` | 28, 32, 36, 40, 45, 50, 52, 55, 58, 120 s | Per-wave clock (the last wave gives up 180s past its clock) |
| Loot | 45% junk, 3.5% potion, 2.2%·relHp·tierLoot gear | Gear tier = zone (12% chance +1); bosses: 2 gear (50% +1), unique 35% + 10%/tier, 3+3 potions |
| Speed bonus | seconds left × zoneGold × tierGold × 0.6 | When a wave is cleared before its timer |
| Win bonus | zoneGold × 80 × tierGold | Completion gold |

Derived monster stats (`buildMonsters`):
- hp = base.hp·2.3^z·rel.
- Melee hits are 45%–135% of base.atk·1.75^z·rel.
- exp = base.exp·3^z·relHp·(0.55 + 0.45·relAtk), ×1.15 for monsters with abilities.

## Simulator

Serve the repo (`tools/serve.ps1`) and open `http://localhost:8765/sim.html?players=4&hours=6`. Options:
- `&voc=knight` makes every bot the same class.
- `&vocs=druid,sorcerer` picks each bot's class in order (with `players=2` for a 2-player party).
- `&quests=1` lets bots try each open, unfinished quest every 5th lobby; `summary.quests` records open/done minutes, tries and levels.
- `&keep=1` stores the final state in `localStorage.sim_state`; `&resume=1` continues from it. Use these for long progressions in chunks (each chunk ends in the lobby).
- `&runes=0` disables runes; `&runeBudget=0.3` sets the share of gold bots spend per rune type (default 0.05). Per-run `rune` and `summary.runeDmgPct` give rune damage as % of the party's damage.
- Six game-hours take a few seconds.
- Results go to `window.SIM` (`summary`, `runs[]`, `lobbies[]`), and a JSON summary is printed on the page.
- In a hidden or background tab, use top-level navigation, not iframes, because timers get throttled.

How the bots (`js/sim.js`) play:
- **In the temple:**
  - Sell junk, equip any better item from the bag, sell leftover gear.
  - Stock potions, with up to 30% of gold.
  - Round-robin: each bot buys its cheapest useful spell, spell level or shop upgrade.
  - Spend exp greedily by cost ÷ weight (`SKILL_W`).
  - Push the newest zone at tier 0 (on the last zone, its newest tier). After 2 defeats at a spot, farm one run a step below.
- **In a hunt:**
  - Healers are targeted first.
  - The knight charges; the others kite when hurt.
  - Heal and use potions at thresholds; taunt; use area spells when 2+ monsters are in range.
  - Use runes and the ally spells (everyone's ally is the knight). In quests: skip dormant sentinels and spread damage, walk (BFS) to their vault altar, respect the no-healing rule.
- Bots are decent but not human, so treat the absolute times as approximate. The **shape** of the curve is what matters.

Metrics in `summary`:
- `firstClearMin`: minute of the first tier-0 clear per zone.
- `lobbiesWithoutUpgrade` and `maxDryStreak`: per player.
- `avgRunMin`.
- Final levels and gear.

Each run also logs `w1`: the lowest HP fraction any player reached during wave 1 (the danger check).

## Current results (2026-12-10, 50 zones, before the cooldown/healing round: see tuning history 12 for the newer, ~40% slower run)

Full progression, 4 bots, quests on, one 34-hour run (`hours=34&quests=1`). First tier-0 clear (minute, average party level):

| Zone | 9 | 10 | 12 | 15 | 18 | 20 | 25 | 28 | 30 | 35 | 37 | 40 | 45 | 48 | 49 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Minute | 566 | 679 | 839 | 1011 | 1155 | 1167 | 1262 | 1351 | 1365 | 1417 | 1511 | 1562 | 1652 | 1697 | 1704 |
| Level | 478 | 606 | 751 | 926 | 1070 | 1082 | 1197 | 1325 | 1348 | 1444 | 1641 | 1743 | 1956 | 2100 | 2123 |

- All 50 zones in about 28 game-hours (zones 10–49 take ~19h, about 28 min per zone), level ~2100 at the last clear. Afterwards endless tiers (levels 2800–3200 by 34h).
- Walls: each age's Roost-themed zone (15, 25, 35, 45) and a few others (12, 18, 28, 37) take 4–14 lost runs; in between, zones often fall in 1–2 runs.
- Quests (minute done): Ronin 48, Sentinels 89, Vault 102, Annihilation 155, Storm 722, Twins 1024, Sanctum 1225, Gauntlet 1391, Ritual 1513, Ascension 1675, each in 1–3 tries.
- Bots play nonstop and spend optimally, so real groups will take several times longer.

Zones 0–9 (older runs, 14h, 3 runs):

| Zone | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 |
|---|---|---|---|---|---|---|---|---|---|---|
| Minute | 12–14 | 34–40 | 47–60 | 66–82 | 88–111 | 139–169 | 163–196 | 213–262 | 332–408 | 436–559 |
| Party levels | 4–5 | 8–12 | 12–17 | 19–25 | 32–43 | 62–83 | 82–109 | 130–174 | 248–316 | 358–495 |

- The whole map takes about 7.5–9 hours, then endless tiers (levels ~700–870 at 14h). Average run 3.7–3.8 min; max dry streak 1 for every bot; up to 5 lobbies without an upgrade out of ~190.
- Quests: Ronin cleared at minute 41–51, Sentinels 68–83, Vault 85–103, Annihilation 122–142, each in 1–3 tries. That is about 20–35 minutes after each one opens.
- Runes: 1–3% of party damage at a 5% gold budget. At a 30% budget, 3–9% of damage, and the first clears come a little later (Roost 190 vs 151 min), so buying runes heavily is not a shortcut.
- Older (6 zones): 1 knight bot, 3h: Rookguard at 57 min, Sewers at 109; level 18 at 3h; 2 of 34 runs with no upgrade.

Wave-1 danger on a fresh character:
- With 4 players, the lowest player reaches about 44% HP; the first run is lost around wave 7.
- Solo, the knight dropped to 28% and 4% on its first runs.

## Tuning history (why things are the way they are)

1. **Exponential costs** (`45·1.105^L`, skills `·1.085^v`) and a **weak zone 0**.
   - A level-1 party reached the boss wave on its first run, and every zone fell in about 30 minutes.
   - Fix: stronger zone-0 base, steeper monster growth.
2. **Steeper monsters with exponential costs.**
   - The early game was good, but Dragon's Roost **was never cleared in 6h**.
   - Damage scales *linearly* with skill while the costs were exponential, so players' power fell behind the monsters' exponential growth.
   - Fix: switch to **polynomial costs** and soften zone growth to hp 2.3 and atk 1.75.
3. **Polynomial costs.** Smooth pacing (zones every ~20 min), and an upgrade was available after almost every run. Final structure.
4. **Wave 1 too easy (owner feedback).** Raised wave 1 from 12 to 16 monsters (4p) and wave 2 to 12+6.
5. **Solo about 4× slower.** Added `partyExp`.
6. **The Rat King boss blocked the Sewers for up to 1h.** Reduced him to 2 summons every 11s (was 3 every 9s), hp ×36 (was ×42), atk ×2.2.
7. **Long-term expansion (owner: "not a 1-hour game").** Added zones 6–9, gear tiers 7–10, spell levels to 20, 12 late spells, runes and 4 quests. The map now takes about 8h for 4 players instead of about 3h.
8. **Runes.** At first prices scaled ×2.3 per zone and runes never grew, so they cost 1–6% of a run's gold each and did almost nothing late (0% of damage in the sim). Now prices are ×1.9 per zone, with cheaper bases, and power grows +30% per zone. A shared 2s cooldown keeps them from replacing spells.
10. **Telegraphs and boss scripts.** Bots dodge (`dodge=0` turns it off, `react=` sets reaction time, default 0.3s). With dodging, pacing barely changed (Rookguard 19 min, Abyss 519 min) and bosses now cause most wave-10 losses. Without dodging, progress is clearly slower (Desert at 184 vs 128 min), so the mechanics matter but are not a wall.
9. **Quest-only bugs found by the sim.** Vault bots got stuck on obstacles (greedy movement; now BFS). Retreat during a quest used the hunt ending (now `endQuest`). Stale quest header keys stayed on clients after a quest (now always sent).
11. **50 zones to level ~2000 (owner request).** All costs are quadratic, so level and skills grow like (total exp)^(1/3).
    - First try, early growth tapering to late values: exp kept growing ~2–2.5× per zone for zones 10–13, bots hit level 2000 by zone 14 and skills went into the thousands.
    - Key insight: for steady pacing, exp per kill must grow like the cube of the level growth per zone (×1.09–1.1). The level each zone *needs* is set by monster HP ÷ player power, and player power ≈ level × weapon tier. So late HP growth is `lvl × sword-tier growth` and exp/gold grow by a flat step.
    - Mages only scale with level and magic level, so they fell behind weapon users; spells and attack runes now get `lateMul` (weapon tier).
    - `lvl` 1.033 → zones too easy (first-try wins); 1.04 → overshoot (needed level 2700+); 1.026 → level 2600 at zone 49; 1.02 → trivial mid-game; **1.024 with exp 1.09** lands at level ~2100 with walls spread through the ages.
    - The Blood Ritual failed 9 times in a row (totems too tanky): totem HP 6 → 4, respawn 25 → 30s, priest HP 60 → 45.

12. **Owner feedback round: faster early waves, Tibia cooldowns, weaker healing, deadly mechanics, splitting slimes.**
    - Group cooldowns were the big change: with no spell chaining, zone 8 went from ~370 to ~600 min. Ablation (10h runs): mob skill ×2.0 → 1.3 made no difference; removing group cooldowns brought pacing back. Fix: attack spells ×1.5 (×1.7 gave little more).
    - Flat mechanic damage ×2.2 one-shot mages late (a zone-18 boss hit 25–37k vs 15–17k HP), and the run stalled at zone 20 by 36h. Mechanics now deal +33% of max HP instead (40% still walled zone 9).
    - Shortening every wave clock made later waves stack in hard zones (losses in waves 2–3 at zone 7); only the early clocks are shorter now.
    - The sim found an endless hunt: one knight vs 6 slimes that kept re-splitting on the boss wave (no clock). Fixed with the split limits and the 180s give-up on the last wave.
    - Result (40h, quests on): all 50 zones at ~2384 min (40h; level ~2400), all 10 quests done. Zone 9 (The Nameless Hunger) is the biggest wall: zone 8 at 497 min, zone 9 at 946. Deaths: knight 326, druid 426, paladin 411, sorcerer 523, so the knight is now the tankiest.
13. **Self-heal-only nerf, Battle Cry, item rarity.** Heals on others back to full strength; rarity drops added. 40h run: all 50 zones at ~2342 min (level ~2600-2900), zone 9 at 746 min, all 10 quests. Bots end in mostly rare/epic/legendary tier 47-49 gear.
14. **Heal group cooldown 1s → 2s, rune drops, catch-up exp.** Owner could still Mend and heal a friend at once. The 2s heal group slowed the bots: 40h run reached zone 44 (zone 9 at 939 min, run-to-run noise there is ±150 min), so a full clear is now ~44h. Accepted: the owner wants it hard.
15. **Rarity vs next tier.** Test: rarity item of tier t vs shop item of tier t+1. Before: in zones 1–10 uncommon was ~0.8×, rare ~0.9×, and rings ≤0.86× even at legendary (an older check claimed amulets were 2–4× better, but it measured their tiny armour, not HP). Late: 1.02/1.09/1.18/1.33×. Now early ≈ 0.93–1.03 / 1.0–1.18 / 1.08–1.29 / 1.22–1.66× by family, rings and amulets 1.03–1.40×. 40h sim: zone 47, all quests (pacing unchanged within noise).
16. **Rarity = tiers ahead.** Owner: drops are rare and split 4 ways, so a legendary should last ~3 hunting grounds, epic 2, rare 1. Checked: each matches the shop item that many tiers on at 0.98–1.09×. Late legendaries are weaker than before (was ~6 tiers ahead). 40h sim: zone 45, 9 quests, same pacing within noise.
17. **Boss mechanics, builds, late spells, knight tankiness, quest scaling.** New boss mechanics (blind, circling wave, cage / doom cage, Doom Totems, stack, spread); spell builds; 12 spells at levels 300/700/1200; knights take 10% less damage, mages pay 2.2× for shielding; quests scale as for at least two players; Mana Ward sealed in the Ronin trial.
    - First 40h run reached only zone 20–28. Causes: bots cast spells in price order, so the new low-level late spells replaced maxed level-20 ones (fixed: bots now rank by damage × monsters hit); stack was 1 sqm and often blocked by monsters (now 2 sqm, 6s, fixed 140% max HP split); totems were too tough to break in time (3% → 0.8% of boss HP, 12–14s → 15–16s, blast 70% + zone damage → 60% max HP); caged players could not dodge telegraphs (cages now shield their prisoner); the Nameless Hunger carried 5 extras that every generated boss copied (now 3).
    - A/B on the same machine, 40h, quests on: old code 48 zones and 10 quests (zone 9 at 781 min, zone 28 at 1903); new code 45 zones and 9 quests (zone 9 at 757, zone 28 at 1900, zone 35 at 2065), levels ~2170–2430. Slightly harder, as the owner wants. Deaths: knight 327, druid 391, paladin 390, sorcerer 531 (knight still the tankiest).
    - Druid vs knight (analytic, equal tier gear): at level 15 a druid self-heals ~78% of max HP/s against the knight's 16%, so it can face-tank weak early mobs; from level ~150 the knight survives ~3× more hits than the druid and outheals hits better. Kept the druid's early heal, added the knight's flat 10% reduction.
18. **Mana that matters, spellbook magic level.** Spell mana grows with spell level and (past level 120) with character level; Rare+ spellbooks add magic level (`effML`). 40h runs (4 bots, quests on) are noisy (walls at zones 9, 15, 18, 25): mana scaling off 37 zones; +4%/lv and exponent 0.85 only 18 zones (bots ran dry, zone 16 a 1-in-72 wall); +2%/lv and 0.6: 35; **+2%/lv and 0.45: 29** (spell level alone: 29). Kept +2% / 0.45: a few zones slower over 40h, as the owner wants mana to matter and the game hard.
19. **Knight aggro.** Knights generate 3× threat, Challenge locks monsters on the knight for 3s (broken when a monster has no path to them) and grows to 4/5 sqm at spell level 5/10. 40h run: 38 zones, 9 quests (zone 9 at 755 min, 28 at 2029, 35 at 2272); deaths knight 351, druid 352, paladin 356, sorcerer 460 (sorcerer was 508–535): the knight now keeps monsters off the casters.
20. **Mage spells +5% mana per spell level** (owner: 2% made no difference). 40h run: 41 zones, 9 quests (zone 9 at 845, 28 at 2037, 35 at 2283), within run-to-run noise of the 2% run (38).
21. **Tried +10% mana per spell level for mages** (owner test, first reverted to 5%, then kept at 10% for the owner to play-test). 40h run: 28 zones, 7 quests (zone 9 at 1226, 18 at 1769, 25 at 2349); levels about 25% lower (sorcerer L1614 vs 2199). At L1614 a level-20 Cataclysm costs 7% of max mana, Inferno 0.9%.
22. **Annihilation Chamber rooted** (owner: "like the real one, you can't run, just tank"). Players are chained on fixed tiles (knights in the middle), the left of the room is wall; monsters unchanged. 8h run: opened at minute 120, cleared at 162 on the 3rd try (wipes after 12s, win in 28s) at levels 66–74, about the same as before (122–155).
23. **Catch-up from total exp** (owner: no exploit). The catch-up ratio is now ∛(total exp earned ÷ top total exp) instead of level ÷ top level, so spending exp on skills instead of levels no longer keeps someone at 2× exp. Same curve; for players who spend on levels the numbers barely change.
24. **2-player class check (owner: can druid + sorcerer beat the game?).** 100h runs, quests on, `?players=2&vocs=…`. **Druid + sorcerer:** beat all 50 zones at 73.6h (zone 9 at 23h, 25 at 50h, 49 at 73.6h after 391 tries), all 10 quests; long walls at zones 8–9 (about 140 tries each) and 44 / 49. **Knight + druid:** 49 of 50 zones in 100h (zone 9 at 37h, 25 at 84h, 30 at 94h), all 10 quests. The two-caster party is clearly faster: area spells clear waves much quicker than a knight. **Two sorcerers:** beat all 50 zones at 80.6h (zone 9 at 24h, 25 at 56h), all 10 quests; walls at 8–9 (170–183 tries), 15 (100) and 49 (288). Mages still lack a mid/late single-target spell (no change yet).
25. **Group cooldown fix** (owner: "my attack and heal are supposed to be 1s"). The shared attack/heal lock (2s) was longer than a levelled basic spell's own cooldown (1.1s at spell level 10), so spell levels never sped them up. The lock is now min(group, own cooldown). Two 40h runs (4 bots, 10% mage mana): 48 and 46 zones, 10 and 9 quests (was 28 / 7 at 10% mana), zone 9 at 762–771 min, 28 at 2012–2032. Back near the pre-mana-change pace.

Re-run the simulator after any change to costs, monster stats, waves, loot or spells, and update the tables above.
