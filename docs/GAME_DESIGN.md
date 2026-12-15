# Game design

## Pitch

Rookguard Hunts is Tibia-flavoured co-op wave survival with incremental progression.
- Up to 4 friends pick a vocation and meet in a temple (the lobby).
- When everyone is ready they enter a fixed-size arena. Monsters pour in from all four gates for 10 waves.
- Exp, gold and loot come back to the temple, where the party trains, shops and picks the next hunt.

## The owner's requirements (keep these true)

- **Tibia look and feel:**
  - Pixel sprites in an oblique top-down view: creatures and objects drawn 8px up-left, 32px tiles.
  - Tibia conventions: name and HP bar above each creature, floating damage numbers, a red square on the current target.
- **Peer-to-peer.** Only light security is needed, since this is for friends.
- **Saves.**
  - The host's browser autosaves every 10s.
  - The host can resume the save, and an interrupted hunt resumes from the last cleared wave.
  - Saves can be exported and imported as JSON. A browser keeps up to 5 worlds in save slots (e.g. the group world and a solo one).
- **Up to 4 players.** Balance for **4 players is the baseline**; smaller parties are scaled down.
- **Shared bag and gold, separate equipment.** The bag and party gold are shared by everyone; equipment is per character. Anyone can equip anything from the shared bag.
- **Monster targeting.** Monsters attack the **closest player first**, then switch to whoever builds the most threat. Damage dealt is threat, and a switch needs 15% more threat than the current target. Knights can taunt.
- **Kills reward everyone.** Every kill gives **full exp to every party member** and puts gold and loot in the shared bag.
- **Spending happens in the temple.** Between hunts, players spend exp on levels and skills, and the party's gold on spells, spell levels, gear and potions.
- **Four classes:** Knight, Paladin, Sorcerer, Druid. Monk is deliberately excluded.
- **Timed waves.** The next wave comes when the timer runs out, even if monsters are still alive.
- **There is always some progress available** after every run; see BALANCE.md.

## Core loop

1. **Temple (lobby).** Train, buy, equip and press Ready. The host picks the hunting ground and tier. When everyone is ready, there is a 3s countdown.
2. **Hunt.**
   - Ten waves; each one starts with a banner.
   - Monsters spawn at the four 3-wide gates (red pulsing arrows).
   - Each wave has a timer (`WAVE_TIME`: 28s for wave 1 rising to 58s, with 120s for the boss wave; early clocks were shortened because 2 players cleared them with 30s to spare). If the boss wave runs 3 minutes past its clock the hunt ends as a defeat.
     - **Cleared early:** a speed gold bonus (seconds left × zone gold), then a 3s break.
     - **Timer runs out:** the next wave spawns on top of the survivors, and unspawned monsters carry over.
   - Dead players come back at 50% HP/mana at the start of every wave.
   - If everyone is dead at the same moment, the run is lost.
   - The run is won when wave 10 (the boss wave) is fully cleared.
3. **Summary.** You **keep everything on defeat**. A win adds a completion bonus, unlocks the next tier, and on a tier-0 clear unlocks the next hunting ground. Then everyone returns to the temple.

## Characters

- **Exp is a currency.** Spend it on Level, which raises HP, mana and speed, or on skills: Sword, Axe, Club, Distance, Shielding, Magic Level. Each class pays a different cost multiplier per skill (`VOCS[v].mult`; 1 means the class's main skill).
- **Damage formulas:**
  - Melee or distance auto attack: `atk × (skill+8)/16 + level×0.4`.
  - Wands and rods: base damage × (1 + ml×0.05 + level×0.01).
  - Spells: `spellPow` scales with level, the matching skill and weapon attack, or with magic level.
- **Defence:** armour reduces every hit, a shield's defence reduces melee hits (scaled by Shielding), and magic ranged attacks ignore half your armour.
- **Regeneration:** slow regen during hunts; in the temple you refill 15% per second.
- **Status effects:** poison is a DoT that Mend and Soothing Light cure. There are buffs for haste, guard (−40% damage) and mana ward (damage drains mana first).

| Class | Role | Main skills | Signature spells |
|---|---|---|---|
| Knight | Tank and melee | sword/axe/club, shielding | Crushing Blow, Challenge (taunt), Whirlwind, Iron Skin, Berserk (lvl 20), Annihilation (35) |
| Paladin | Ranged and support | distance, some ML | Holy Shot, Blessed Touch (ally heal), Arrow Rain, Divine Caldera (20), Ethereal Spear (30), Salvation (40) |
| Sorcerer | Area damage, glass cannon | magic level | Fire Bolt, Arc Lightning (chain), Mana Ward, Inferno, Meteor (18), Thunderstorm (30), Rage of the Skies (45) |
| Druid | Healer and control | magic level | Ice Shard, Soothing Light, Earthquake (slow), Grove Blessing (party heal), Avalanche (18), Terra Wave (30), Wrath of Nature (45) |

Late spells (2026-12-10 expansion), giving every class goals up to level ~100:

| Class | Lvl 15–25 (support) | Lvl 60 | Lvl 95 |
|---|---|---|---|
| Knight | Guardian (−40% damage on an ally, 'guard') | Ground Slam | Executioner |
| Paladin | Aegis (damage shield on an ally) | Divine Storm | Starfall |
| Sorcerer | Empower (ally +25% damage, 'power') | Hellstorm | Cataclysm |
| Druid | Regrowth (heal over time on an ally, lvl 15) | Lifebloom (party heal + cure) | Winter's Grasp |

Level 300 / 700 / 1200 spells (owner: "only skills up to 95 feels shallow"), bigger and slower versions of each role so the whole range to level ~2000+ keeps unlocking things:

| Class | Lvl 300 | Lvl 700 | Lvl 1200 |
|---|---|---|---|
| Knight | Blade Storm (2 sqm) | Unyielding (−40% damage, own 40s cooldown, so it fills the gaps between Iron Skins) | Sundering Blow (single target) |
| Paladin | Sanctified Volley (3 sqm on target) | Radiant Mending (party heal + cure, 5 sqm) | Judgement (single target) |
| Sorcerer | Chain Storm (5-target chain) | Supernova (4 sqm on target) | Singularity (6 sqm) |
| Druid | Thornburst (3 sqm on target, slow) | Verdant Sanctuary (party heal + cure, 6 sqm) | Fury of the Wilds (6 sqm, slow) |

They are about as strong per cast as the level-95 spells at the same spell level, scaled for their longer cooldowns. A fresh one is weaker than a maxed old one, so the build choice matters.

All classes also get Mend (self-heal, free) and Swiftness.
- **Builds (owner request):** the Spells tab starts with your build: up to 12 spells (`BAR_MAX`) on the hotkeys 1–9, 0, -, =. Click a learned spell in the list to add it, click it in the build to remove it, drag to reorder (also from the list onto the build). Only spells in the build can be cast. Stored per character as `char.bar`; without one, the build is every known spell by required level. New spells join a chosen build while it has room. Changeable any time, even mid-hunt.
- **Custom hotkeys (owner request):** right-click any slot in the Spells tab (the 12 build slots, the 2 potion slots, the 10 rune slots) and press a key. Shift / Ctrl / Alt combos work; Esc cancels, Backspace clears. Movement (WASD, arrows), Enter, Esc, Space, Tab and the menu keys (C, B, I, K, H, R) are refused. A key does one thing: binding it takes it off any other slot. Defaults: 1–9, 0, -, = for spells, Q / E for potions, Shift+1…0 for runes. Stored per browser in `localStorage.rookguard_keys` (client only, nothing goes over the network). Rune slots follow the runes you own and can use, in rune order.
- **Host gear control (owner request):** in Equipment & Bag, the host sees every character in the save (online first, then by level; a scrollable list) and can click any of their equipped items to put it in the shared bag, even when that friend is offline, so gear isn't stuck on someone who isn't playing. Guests see only the party members in the room.
- **Hotbar cooldowns:** each spell slot darkens from the bottom while it cools down and counts down the seconds left in whole seconds (whichever is longer: its own cooldown or the shared attack/heal/support cooldown).
- **Knights take 10% less damage** from everything (`VOCS.knight.dmgTaken`), and mages pay 2.2× for shielding (was 1.8×). Owner report: a level-15 druid with a good helmet and shield out-tanked the knight. Measured: early on a druid's self-heal (two heal spells, ~78% of max HP per second at level 15) outweighs the knight's 2× HP, so a druid can face-tank weak mobs; from level ~150 the knight survives 3× more hits and the druid's healing can't keep up with real hits. The change keeps the early druid strong as a healer but makes the knight the better wall at every level.
- Spells are bought with party gold.
- Spells level up to 20 (`SPELL_MAX`): +15% power per level; cooldown −5% per level until level 11 (half the base cooldown). Levels 12–20 are the long gold sink. Mend and the first attack spell of each class start at 3s (`STARTER_CD`), reaching the shared 2s attack/heal cooldown when levelled. The hotbar counts cooldowns down in whole seconds.
- **Cooldowns, Tibia-style (owner request):** every spell has its own cooldown (`SPELL_CD`: basic attacks 2s, the strongest AoEs 30–40s) **and** a shared group cooldown (`SPELL_GROUP_CD`): attack 2s, heal 2s, support 1s. So you can't fire two attack spells at once, or heal yourself and a friend in the same moment. Spells whose cooldown went up hit harder per cast, and all attack spells ×`BAL.spellAtkMul` (1.5) to make up for the lost spell chaining.
- **Knight spell costs** are a share of max mana with the old flat cost as the minimum (`SPELL_MANA_PCT`: Crushing Blow 3% … Executioner's Strike 15%).
- **Mana costs grow (owner: "mana should still matter late"):** every spell costs +2% per spell level (`BAL.manaPerLv`, +38% at level 20); sorcerers and druids +10% (`BAL.manaPerLvMage`, 2.9× at level 20). Spells without a share-of-max-mana cost also scale with character level past level 120: × (level × the vocation's mana per level ÷ (30 × 120))^0.45 (`BAL.manaLv`, `BAL.manaExp`). Costs grow much slower than the mana pool, so extra mana from gear and books really means more casts, while big spells still take a real share late (a level-1500 sorcerer's Singularity costs about 8% of max mana instead of under 1%).
- **Self-healing** is ×`BAL.healMul` (0.75) and Mana Ward soaks only half of each hit (`BAL.wardShare`), because druids were tankier than knights. Heals, shields and heal-over-time cast on **other** players keep full strength (owner: healing friends was fine).
- **Battle Cry** (knight, level 150): pulls the 3 closest **ranged** monsters within 7 sqm onto the knight (4 at spell level 5, 5 at level 10). 16s cooldown.
- **Item rarity:** dropped gear can roll Uncommon (18%), Rare (7%), Epic (2%) or Legendary (0.5%), with bosses ×3. Drops are rare and split between players, so a rarity item matches the shop item further on: Uncommon half a hunting ground ahead, Rare 1, Epic 2, Legendary 3 (`R.ahead`; interpolated between tiers, extrapolated past the last). Each family has a fixed −2%..+4% twist for variety. HP/mana regen under 100 keeps one decimal (e.g. +2.4); other stats are whole numbers, at least +1 over the shop item.
- **Spellbook magic level:** Rare, Epic and Legendary spellbooks add +3% / +5% / +8% of a typical magic level for their tier (`BOOK_ML`, `TIER_LV`: roughly the party level at that hunting ground's first clear; mages' magic level runs about equal to their level). E.g. tier 9: +17 / +28 / +45; tier 40: +57 / +95 / +151. Bonus magic level (`effML`) counts for spell power, wand damage, mana regen and rune requirements, and shows as "+N" next to magic level in the Character panel.
- **Catch-up exp:** each member's share of kill exp is ×`BAL.catchUp(r)`, where r = ∛(total exp earned ÷ the party's top total exp earned), about level ÷ top level (owner: based on total exp so nobody can stay "behind" by spending exp on skills instead of levels): 2× when far behind, 1.4× at 60%, and at least 1.1× all the way up to the leader's level (1× once level with them). Friends who join late always gain on the leader and catch up eventually.
- **Targeting:** left- or right-click a monster to attack it; Tab targets the closest monster, Space cycles the 4 closest. Click a friend (map or party list) to make them your ally: ally spells and healing runes **always** go to them while they're alive and in range (too far = the cast fails, it never falls back to you). Right-click yourself to clear. Without an ally, they go to the most wounded friend in range.
- **Rune drops:** 1.5% of kills (`BAL.runeDrop`) drop 1-2 runes; bosses drop 2-4 half the time. The rune is random from those with level requirement ≤ 8 + zone × 6.
- **Hunts panel tabs:** *For your level* (default: the 3 highest open grounds whose minimum level is at or below the party's average level, plus the newest open one, the selected one and the next locked one), one tab per 10 grounds (only groups with an open ground), and *Quests*. An active run and a selected quest are always shown at the top.
- **Character panel tooltips:** hover any level or skill row to see what it improves for your vocation and its training cost (`skillHelp` in data.js).
- The hotbar keys 1–9, 0, -, = follow your build (see Builds above).
- **Ally targeting.** Right-click a friend on the map (or click their row in the Party panel) to select them as your ally: a green dashed box. Every ally spell (heals, Guardian, Aegis, Empower, Regrowth) and the healing runes go to that ally. With no ally, heals go to the most wounded party member in range (Empower: yourself). Right-click them again to clear.

## Telegraphed attacks and boss scripts (owner request, PokeXGames-style)

- **Every area attack is telegraphed.** A red warning appears on the floor and fills up from the middle; when it is full, everyone still on it is hit. Windups are short on purpose: `teleDelay(tiles)` = (0.45s + 0.34s per tile you must walk) × up to 15% faster in late zones, so there is time to escape, but barely.
- **Mob skills** (`aoe` + `MOB_SHAPE`): frontal cones (dragons, hellhounds), beams (banshee, star eye), circles on self or on the target. The monster stops while it winds up. They hit 1.3× harder than the old instant AoE because they can be dodged.
- **Boss scripts** (`BOSS_MECH`): each boss repeats a fixed sequence every `gap` seconds, so fights are learnable. Steps: nova, ring (hug the boss), cone, line, cross / x-cross, mark (a circle under **every** player, several times in a row, so everyone keeps moving), leap (onto the farthest player), combo.
- **Shield phases:** at fixed HP thresholds the boss turns invulnerable (golden bubble), calls adds and marks everyone until the adds die (or 20s).
- **Predictable aggro:** after every shield phase the boss forgets all threat and attacks the **closest** player; after every Leap it attacks the player it leapt at for 4s. Taunt still works afterwards.
- **Threat and taunts (owner: mages' area spells stole everything back from the knight):** threat is damage dealt (+1 per hit); **knights generate 3×** (`VOCS.knight.threat`). A monster with no threat goes for the closest player, and switches target only when someone has 15% more threat than its current target. **Challenge** hits every monster within 3 sqm (4 at spell level 5, 5 at level 10; `tauntR`), sets the knight's threat to 1.5× the top threat + 60 × spell level, and **locks** them on the knight for 3s (`BAL.tauntLock`), so a big area spell right after can't pull them back. Battle Cry locks the ranged monsters it pulls the same way. **The lock breaks** for a monster that has no path to the knight (e.g. the knight is boxed in by other monsters) and can't shoot them: it goes for the nearest player it can reach, so a taunt can't park a crowd doing nothing.
- **Difficulty ramps:** Gorehorn has 2 simple steps and one shield phase; later bosses get marks, combos, leaps, shorter gaps and three phases.
- **Movement speed** grows with level like the classic MMO: 2.6 tiles/s + 0.008 per level, capped at level 201 (4.2 tiles/s), plus gear and Swiftness. Monsters get +2.5% speed per zone (cap +40%).
- **Pathing:** a monster that cannot reach its target switches to the nearest player it can reach instead of standing still.
- **Damage that must be dodged (owner request):** boss and quest mechanics hit for zone damage **plus 33% of the victim's max HP** (`BAL.mechPct`), so three hits kill anyone at any level. Mob skills are ×`BAL.mobSkillDmg` (1.6).
- **Extra boss mechanics (owner request, some in the style of raid games like Throne and Liberty):**
    - **Blind:** every screen goes black except a small circle around your own character for 3–3.5s. The boss waits until sight returns before its next attack.
    - **Circling wave (`sweep`):** one or two spokes of radius r rotate around the boss, one step every 0.3s. Each tile is warned `BAL.sweepLead` (0.9s) before it is hit, and each arm hits a tile only once per sweep, so step into the tiles it just passed (or leave its radius). The boss stands still meanwhile.
    - **Cage:** a random player who is **not** the boss's target is caged (needs 2+ alive). They can't move or act, but the cage shields them from all damage. Friends free them by breaking the cage (`BAL.cageHp` = 3.5% of the boss's HP). **Doom cage** (Hunger, the Blood Priest, the Ascended and generated bosses from the third age): in parties of 3+ the prisoner dies if not freed in 15–18s. A cage crumbles on its own as soon as nobody else alive is free to break it, and a plain (not doom) cage after 20s at most (`BAL.cageMax`; owner report: caged with the friend gone, the fight never ended).
    - **Doom Totems:** 2–3 totems (each `BAL.totemHp` = 0.8% of boss HP) rise at least 3 sqm from the boss with a countdown (15–16s). Each one left standing explodes over the whole arena for 60% of everyone's max HP (`BAL.totemPct`): one hurts, two kill.
    - **Stack (share the blow):** one player gets a blue square (2 sqm) for 6s. When it lands, everyone inside splits 140% of max HP (`BAL.stackPct`): alone it kills, two take 70% each, four take 35%. Not used when only one player is alive.
    - **Spread:** everyone gets an orange circle for 4s; each circle hits everyone in it for zone damage + 25% max HP, so overlapping friends are hit twice.
    - **Who has them:** Hydra (wave), Pharaoh (blind, wave), Ashwing (totems, stack), Rimefang (cage, spread), the Pale Count (blind, cage, stack), Azgaroth (totems, two-armed wave, spread), the Nameless Hunger (doom cage, totems, stack). Quest bosses: Sanctum Lord (blind, spread), Blood Priest (two-armed wave, doom cage), the Ascended (all of them). Generated bosses copy their base boss and add the wave (second age on) and a cage (third age on; doom cage from the fourth). (`EXTRA_MECH`, `upgradeMech` in data.js.)
- **Combat report:** after each wave (and at the end of a hunt or quest) the chat log shows, for every player, damage dealt, damage taken, healing on self and healing on others.

## Runes (`RUNES` in data.js)

Single-use items bought in the temple shop, used from the rune hotbar (Shift+1…). Aimed runes go on the tile under the mouse (or click a rune, then click a tile; right-click cancels).
- **Not broken by design:**
  - All runes share one 2s cooldown (`RUNE_EXHAUST`), separate from spell cooldowns, and range 7.
  - Power uses the same formula as spells (`spellPow`) but never levels; it grows +30% per opened hunting ground (`BAL.runePow`) up to zone 9, then with monster HP^0.6 (`runeMul`). Attack runes also get the weapon-tier multiplier (`lateMul`, see Items).
  - Prices grow ×1.9 per opened hunting ground (`BAL.runePrice`) up to zone 9, then with gold income^0.9 (`runeCost`). Runes can't be sold, so they are a gold sink competing with gear and spells.
  - Each rune has a magic level and level requirement, and some are class-locked.
- **The runes:** Heavy Missile, Intense Healing, Fire Field, Great Fireball (3×3), Fire Bomb (3×3 burning fields for 8s), Explosion (cross, physical), Holy Missile (paladin), Ultimate Healing, Magic Wall (blocks one tile for 10s, not on gates), Frost Burst (slow), Paralyze (druid, 120 mana) and Sudden Death.
- Simulator: rune damage is 1–3% of a party's damage at a 5% gold budget, and 3–9% when bots spend 30% of their gold on runes, which also slows overall progress. Runes are a tactical tool, not a replacement for spells.

## Quests (`QUESTS`, `Host.startQuest / updateQuest / endQuest`)

Optional, hard, one-time challenges with a unique reward on the first clear (later clears only give gold). The host picks a quest in the Hunts panel instead of a zone. Each has its own map and one twist:

| Quest | Opens with | Twist | Reward |
|---|---|---|---|
| The Ronin's Trial | Old Sewers | Endless ronin; the Ronin Master arrives at 20s. **No healing at all** (spells, heal runes, health potions, and Mana Ward, which turned mana potions into healing). Ronin are fast (2.8, master 2.9 tiles/s). 3 min. | Katana (fast sword, 0.75× attack interval) |
| The Mirror Sentinels | Mirewood Swamp | 4 sentinels immune to auto-attacks; a broken one rebuilds after 10s unless all 4 are down together. Dead players stay down. 4 min. | Magic Plate Armor |
| The Horned Vault | Sunscorch Ruins | One altar lights up per player; the seal charges only while every lit altar holds a living player and decays otherwise. Fallen players return after 15s. 5 min. | Demon Helmet |
| The Annihilation Chamber | Dragon's Roost | The party is chained in a line against the wall (knights in the middle) and **nobody can move** (`QUESTS.annihilation.rooted`): 6 demons and their flames attack at once, so tank, heal and kill (boss-scaled HP). Deaths are permanent. 10 min. | Annihilator (axe), Annihilation Blade (sword), Annihilation Maul (club), Doom Bow, Hellfire Wand, Hellfire Rod (one each; a save that cleared it before gets the blade and maul on its next clear, `OLD_REWARD`) |
| The Eye of the Storm | Fallen Bastion (#12) | **Survive** 100s: lightning marks under every player every 2.4s, 3-wide storm lines sweep a random row or column every 5s, storm spirits trickle in. Nothing to kill. | Stormweave Boots (+20% speed) |
| The Twin Kings | Plaguefire Pits (#18) | Solar and Lunar King, each with its own script. A fallen king is raised by his twin after 12s at half HP, so both must die within 12s of each other. 7 min. | Crown of the Twin Kings |
| The Sinking Sanctum | Bonedust Wastes (#24) | Every 20s the outer ring of floor sinks (3s floor warning). Sunken floor burns 12% max HP per second. Kill the Lord (two shield phases) before the ground runs out (5 rings at most). 5 min. | Abyssal Plate |
| The Gauntlet of Ages | Golden Cisterns (#31) | Boss rush: echoes of Gorehorn, Grukk, the Pharaoh, Rimefang and Azgaroth with third-age scripts, one at a time, with a 6s breather between. 10 min. | Champion's Amulet |
| The Blood Ritual | Sunforge Inferno (#38) | The Blood Priest is invulnerable while any of the 4 Blood Totems stands; totems heal him and rise again 30s after breaking. 8 min. | Bloodmoon Blade, Bow, Wand and Rod |
| The Ascension | Frozen Starfall (#46) | Final raid boss: four shield phases with void adds and every mechanic in the game. Deaths are permanent. 12 min. | Ring and Amulet of Ascension |

Quests 5–10 open with generated hunting grounds (`open: 'z12'` and so on; `#n` is the zone index) and use the monster strength of the zone after it.

- **Quests are group trials:** monster counts and boss HP scale as for at least **two** players (`Host.scaleN`), so a solo player faces a duo's trial. Owner report: a level-15 druid finished the Ronin trial solo too easily (Mana Ward + mana potions as healing, solo scaling, and kiting with Swiftness).
- Quest rewards are fixed unique items, always the same (the Katana is never a random rarity). Uniques glow teal in the bag; rarity items have a coloured border (legendary is orange).

Quest monsters give gold and exp but no loot. Simulated 4-bot parties need 1–3 tries per quest.

## Items

- **Generated gear:** 15 families × 50 tiers (`GEAR_TIERS`, one per hunting ground), with ids `<family><tier>` such as `sword0` to `sword49`. Tiers 7+ get generated names (`TIER_PREFIX`: Frostforged, Shadow, Infernal, Void, Mythril … Timeless) and hue-wheel colours.
  - Stats: tiers 7–10 extrapolate the hand-written growth; from tier 11 the growth eases toward `BAL.gearLate` (×1.05) per tier. Prices past tier 10 follow the zones' gold income.
  - **Late multiplier (`lateMul`):** with a tier 11+ weapon, damage spells and attack runes are multiplied by the weapon's attack relative to tier 10, so mages keep pace with knights and with monster HP. Healing spells use `lateHeal` (√(level/450)) instead.
  - Weapons: sword, axe, club, bow (tier 0 is a one-handed spear; tiers 1+ are two-handed bows), wand, rod.
  - Armour and accessories: helmet, armor, legs, boots, shield, robe, book, amulet, ring.
- **Where gear comes from:**
  - Tier t is sold once zone t is unlocked. The shop shows the newest two tiers; tier 49 only drops.
  - Monsters drop gear of the zone's tier, sometimes one tier higher.
- **Each boss** drops 2 gear pieces, potions, and a chance at a **unique** item: Gorehorn's Helm, Rat King's Ring, Warlord's Amulet, Hydra Scale Armor (poison immunity), Pharaoh's Ankh, Ashwing's Crown, Rimefang Mantle, Nightfall Ring, Hellheart, Eye of Hunger. Each generated boss has its own unique (`u_<boss>`: the slot's gear one tier up, +25%, plus damage, speed or HP). Quest rewards are listed under Quests.
- **Creature products** (junk such as Rat Tail, Dragon Scale) exist only to be sold. There is a one-click "sell all".
- **Potions:** a health potion heals 60 + 5×level and a mana potion restores 50 + 4×level. Both cost 40g, come from the shared bag, and are used with Q and E.

## Hunting grounds (`ZONES`)

Each zone has 5 monster "slots" plus a boss. `WAVE_TPL` mixes the slots into 10 waves sized for 4 players.

| # | Zone | Theme | Monsters | Boss |
|---|---|---|---|---|
| 0 | Rookguard | meadow | rat, snake, cave rat, spider, bug, wolf, goblin (ranged), troll, skeleton, orc, minotaur | Gorehorn (stomp) |
| 1 | Old Sewers | sewer | sewer rat, rot grub (poison), acid slime (ignores armour; splits into copies like the classic slime: an original splits up to 3 times, copies don't split, at most 6 alive), sewer bandit (ranged), ghoul (life drain) | The Rat King (summons rats, stomp) |
| 2 | Orc Fortress | fort | orc grunt, orc spearman (ranged), orc shaman (heals orcs), warg (fast), orc berserker | Warlord Grukk (stomp, summons) |
| 3 | Mirewood Swamp | swamp | swamp troll, poison spider, bog wisp (magic ranged), bog crocodile, mire witch (heals) | Hydra Matriarch (spit AoE, poison) |
| 4 | Sunscorch Ruins | desert | scorpion (poison), nomad (ranged), mummy (drain), ancient scarab (armour), sand wraith (magic) | The Sand Pharaoh (AoE, summons mummies) |
| 5 | Dragon's Roost | cave/lava | dragon hatchling, fire imp, lava golem, dragon (breath), dragon lord | Ashwing the Elder |
| 6 | Frostfang Glacier | ice | ice wolf, frost wisp, yeti, ice golem, frost witch | Rimefang |
| 7 | Nightfall Crypt | crypt | shade, bone knight, vampire (drain), banshee, necromancer (summons) | The Pale Count |
| 8 | Infernal Citadel | hell/lava | hellhound, fire devil, demon skeleton, brute, demon | Azgaroth |
| 9 | The Abyss | void | voidling, void worm, stalker, star eye, abyss dragon | The Nameless Hunger |
| 10–49 | generated (`BANDS` in data.js) | tinted base themes | stronger, recoloured versions of the matching base zone's monsters | the base boss with a harder script |

**Zones 10–49** are four "ages" of ten zones (ids `z10`…`z49`); each age walks the ten base themes again:

| Age | Prefix, tint | Zones |
|---|---|---|
| 0 (10–19) | Corrupted, purple | Blighted Meadows, Rotting Undercity, Fallen Bastion, Witchrot Fen, Cursed Dunes, Shadowflame Depths, Frostblight Peaks, Desecrated Ossuary, Plaguefire Pits, Corrupted Nexus |
| 1 (20–29) | Ashen, grey | Ashfall Plains, Cinder Drains, Burnt Stronghold, Greywater Bog, Bonedust Wastes, Smoldering Caverns, Pale Tundra, Ash Crypts, Cinderwaste, The Grey Nowhere |
| 2 (30–39) | Radiant, gold | Sunspire Fields, Golden Cisterns, Gilded Bulwark, Glimmering Marsh, Golden Necropolis, Crystal Furnace, Aurora Glacier, Halls of Dawn, Sunforge Inferno, Celestial Breach |
| 3 (40–49) | Voidborn, black | Starless Downs, Nether Sluice, Hollow Keep, Drowned Expanse, Eclipsed Sands, Magma Rift, Frozen Starfall, Tomb of Nothing, Riftburn Throne, The Final Dark |

- Monster ids are `<base>_<age>`, e.g. `dragon_2` is the Radiant Dragon. Sprites and themes are the base ones, tinted (`tintDeep` in sprites.js).
- Boss scripts get harder each age (`upgradeMech`): shorter gaps (2.6s minimum), harder hits, three shield phases with one more add, more and bigger marks, cross and x-cross combos from age 1, and ring-plus-marks combos in age 3.
- The Dragon's Roost-themed zones (15, 25, 35, 45) are the walls of each age, as zone 5 is early on.
- The Hunts panel lists the selected zone and the three newest in full, older ones on one line each, and only the next locked zone and quest.

Level labels (`ZONES[].lvl`) come from simulator levels at the first clear; zones 10+ use `lvlAtZone` (600 × 1.033^(z−10)). A 4-player bot party clears the first 10 zones in about 9–10 hours and all 50 in about 28 hours (level ~2100), then endless tiers.

- **Monster abilities** (fields in `MON_DEFS`): `ranged`, `poison`, `heal`, `aoe` (at self or target), `summon` (summoned monsters give 30% exp and no loot), `drain`, `pierce`.
- **Arena:**
  - 25×17 with a solid themed wall ring, 3-wide gates mid-side (with torches), and dirt roads joining them.
  - 2 blocking pools (water, bog or lava) and themed obstacles.
  - The generator guarantees every walkable tile is reachable.
  - The inner edge is shaded and the gates are marked, so the field boundary is obvious. This was an explicit owner request.
- **Tiers:** every zone has infinite tiers. Clearing tier t unlocks t+1, which is the endgame.

## Ideas not built yet

- PvE events or daily modifiers, achievements, crafting, pets.
- A trade or "give item" UI. Today the shared bag covers giving items to friends.
- Mobile controls.
- A Cloudflare TURN alternative, to escape the Metered quota.
