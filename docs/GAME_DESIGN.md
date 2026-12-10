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
  - Saves can be exported and imported as JSON.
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
   - Each wave has a timer (`WAVE_TIME`: 40–58s, with 120s for the boss wave).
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

All classes also get Mend (self-heal, free) and Swiftness.
- Spells are bought with party gold.
- Spells level up to 20 (`SPELL_MAX`): +15% power per level; cooldown −5% per level until level 10. Levels 11–20 are the long gold sink.
- The hotbar keys 1–9, 0, -, = follow the spells' required level.
- **Ally targeting.** Right-click a friend on the map (or click their row in the Party panel) to select them as your ally: a green dashed box. Every ally spell (heals, Guardian, Aegis, Empower, Regrowth) and the healing runes go to that ally. With no ally, heals go to the most wounded party member in range (Empower: yourself). Right-click them again to clear.

## Telegraphed attacks and boss scripts (owner request, PokeXGames-style)

- **Every area attack is telegraphed.** A red warning appears on the floor and fills up from the middle; when it is full, everyone still on it is hit. Windups are short on purpose: `teleDelay(tiles)` = (0.45s + 0.34s per tile you must walk) × up to 15% faster in late zones, so there is time to escape, but barely.
- **Mob skills** (`aoe` + `MOB_SHAPE`): frontal cones (dragons, hellhounds), beams (banshee, star eye), circles on self or on the target. The monster stops while it winds up. They hit 1.3× harder than the old instant AoE because they can be dodged.
- **Boss scripts** (`BOSS_MECH`): each boss repeats a fixed sequence every `gap` seconds, so fights are learnable. Steps: nova, ring (hug the boss), cone, line, cross / x-cross, mark (a circle under **every** player, several times in a row, so everyone keeps moving), leap (onto the farthest player), combo.
- **Shield phases:** at fixed HP thresholds the boss turns invulnerable (golden bubble), calls adds and marks everyone until the adds die (or 20s).
- **Predictable aggro:** after every shield phase the boss forgets all threat and attacks the **closest** player; after every Leap it attacks the player it leapt at for 4s. Taunt still works afterwards.
- **Difficulty ramps:** Gorehorn has 2 simple steps and one shield phase; later bosses get marks, combos, leaps, shorter gaps and three phases.
- **Movement speed** grows with level like the classic MMO: 2.6 tiles/s + 0.008 per level, capped at level 201 (4.2 tiles/s), plus gear and Swiftness. Monsters get +2.5% speed per zone (cap +40%).
- **Pathing:** a monster that cannot reach its target switches to the nearest player it can reach instead of standing still.
- **Combat report:** after each wave (and at the end of a hunt or quest) the chat log shows, for every player, damage dealt, damage taken, healing on self and healing on others.

## Runes (`RUNES` in data.js)

Single-use items bought in the temple shop, used from the rune hotbar (Shift+1…). Aimed runes go on the tile under the mouse (or click a rune, then click a tile; right-click cancels).
- **Not broken by design:**
  - All runes share one 2s cooldown (`RUNE_EXHAUST`), separate from spell cooldowns, and range 7.
  - Power uses the same formula as spells (`spellPow`) but never levels; it grows +30% per opened hunting ground (`BAL.runePow`).
  - Prices grow ×1.9 per opened hunting ground (`BAL.runePrice`) and runes can't be sold, so they are a gold sink competing with gear and spells.
  - Each rune has a magic level and level requirement, and some are class-locked.
- **The runes:** Heavy Missile, Intense Healing, Fire Field, Great Fireball (3×3), Fire Bomb (3×3 burning fields for 8s), Explosion (cross, physical), Holy Missile (paladin), Ultimate Healing, Magic Wall (blocks one tile for 10s, not on gates), Frost Burst (slow), Paralyze (druid, 120 mana) and Sudden Death.
- Simulator: rune damage is 1–3% of a party's damage at a 5% gold budget, and 3–9% when bots spend 30% of their gold on runes, which also slows overall progress. Runes are a tactical tool, not a replacement for spells.

## Quests (`QUESTS`, `Host.startQuest / updateQuest / endQuest`)

Optional, hard, one-time challenges with a unique reward on the first clear (later clears only give gold). The host picks a quest in the Hunts panel instead of a zone. Each has its own map and one twist:

| Quest | Opens with | Twist | Reward |
|---|---|---|---|
| The Ronin's Trial | Old Sewers | Endless ronin; the Ronin Master arrives at 20s. **No healing at all** (spells, heal runes, health potions). 3 min. | Katana (fast sword, 0.75× attack interval) |
| The Mirror Sentinels | Mirewood Swamp | 4 sentinels immune to auto-attacks; a broken one rebuilds after 10s unless all 4 are down together. Dead players stay down. 4 min. | Magic Plate Armor |
| The Horned Vault | Sunscorch Ruins | One altar lights up per player; the seal charges only while every lit altar holds a living player and decays otherwise. Fallen players return after 15s. 5 min. | Demon Helmet |
| The Annihilation Chamber | Dragon's Roost | Sealed room, everything at once (6 demons and flames, boss-scaled HP). Deaths are permanent. 10 min. | Annihilator, Doom Bow, Hellfire Wand, Hellfire Rod (one each) |

Quest monsters give gold and exp but no loot. Simulated 4-bot parties need 1–3 tries per quest.

## Items

- **Generated gear:** 15 families × 11 tiers (`GEAR_TIERS`), with ids `<family><tier>` such as `sword0` to `sword10`. Tiers 7–10 (Frostforged, Shadow, Infernal, Void) belong to the four late zones.
  - Weapons: sword, axe, club, bow (tier 0 is a one-handed spear; tiers 1+ are two-handed bows), wand, rod.
  - Armour and accessories: helmet, armor, legs, boots, shield, robe, book, amulet, ring.
- **Where gear comes from:**
  - Tier t is sold once zone t is unlocked. The shop shows the newest two tiers; tier 10 only drops.
  - Monsters drop gear of the zone's tier, sometimes one tier higher.
- **Each boss** drops 2 gear pieces, potions, and a chance at a **unique** item: Gorehorn's Helm, Rat King's Ring, Warlord's Amulet, Hydra Scale Armor (poison immunity), Pharaoh's Ankh, Ashwing's Crown, Rimefang Mantle, Nightfall Ring, Hellheart, Eye of Hunger. Quest rewards are listed under Quests.
- **Creature products** (junk such as Rat Tail, Dragon Scale) exist only to be sold. There is a one-click "sell all".
- **Potions:** a health potion heals 60 + 5×level and a mana potion restores 50 + 4×level. Both cost 40g, come from the shared bag, and are used with Q and E.

## Hunting grounds (`ZONES`)

Each zone has 5 monster "slots" plus a boss. `WAVE_TPL` mixes the slots into 10 waves sized for 4 players.

| # | Zone | Theme | Monsters | Boss |
|---|---|---|---|---|
| 0 | Rookguard | meadow | rat, snake, cave rat, spider, bug, wolf, goblin (ranged), troll, skeleton, orc, minotaur | Gorehorn (stomp) |
| 1 | Old Sewers | sewer | sewer rat, rot grub (poison), acid slime (ignores armour), sewer bandit (ranged), ghoul (life drain) | The Rat King (summons rats, stomp) |
| 2 | Orc Fortress | fort | orc grunt, orc spearman (ranged), orc shaman (heals orcs), warg (fast), orc berserker | Warlord Grukk (stomp, summons) |
| 3 | Mirewood Swamp | swamp | swamp troll, poison spider, bog wisp (magic ranged), bog crocodile, mire witch (heals) | Hydra Matriarch (spit AoE, poison) |
| 4 | Sunscorch Ruins | desert | scorpion (poison), nomad (ranged), mummy (drain), ancient scarab (armour), sand wraith (magic) | The Sand Pharaoh (AoE, summons mummies) |
| 5 | Dragon's Roost | cave/lava | dragon hatchling, fire imp, lava golem, dragon (breath), dragon lord | Ashwing the Elder |
| 6 | Frostfang Glacier | ice | ice wolf, frost wisp, yeti, ice golem, frost witch | Rimefang |
| 7 | Nightfall Crypt | crypt | shade, bone knight, vampire (drain), banshee, necromancer (summons) | The Pale Count |
| 8 | Infernal Citadel | hell/lava | hellhound, fire devil, demon skeleton, brute, demon | Azgaroth |
| 9 | The Abyss | void | voidling, void worm, stalker, star eye, abyss dragon | The Nameless Hunger |

Level labels (`ZONES[].lvl`) come from simulator levels at the first clear. The full 10 zones take about 8 hours of play for a 4-player bot party, then endless tiers.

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
