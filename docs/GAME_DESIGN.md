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

All classes also get Mend (self-heal, free) and Swiftness.
- Spells are bought with party gold.
- Spells level up to 10: +15% power and −5% cooldown per level.
- The hotbar keys 1–9 follow the spells' required level.

## Items

- **Generated gear:** 15 families × 7 tiers, with ids `<family><tier>` such as `sword0` to `sword6`.
  - Weapons: sword, axe, club, bow (tier 0 is a one-handed spear; tiers 1+ are two-handed bows), wand, rod.
  - Armour and accessories: helmet, armor, legs, boots, shield, robe, book, amulet, ring.
- **Where gear comes from:**
  - Tier t is sold once zone t is unlocked. The shop shows the newest two tiers; tier 6 only drops.
  - Monsters drop gear of the zone's tier, sometimes one tier higher.
- **Each boss** drops 2 gear pieces, potions, and a chance at a **unique** item: Gorehorn's Helm, Rat King's Ring, Warlord's Amulet, Hydra Scale Armor (poison immunity), Pharaoh's Ankh, Ashwing's Crown.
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
