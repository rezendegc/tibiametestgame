# Project memory and decision log

Decisions, owner preferences and context that the code doesn't show. Add a dated line when something new is decided.

## Owner preferences

- **Push after every update** without asking: build the bundle, commit, `git push origin main`.
- Friends-only game: keep security minimal. The TURN credentials are embedded on purpose.
- Balance for **4 players** first. Solo should work but may be slower.
- Wave 1 must feel dangerous, even solo.
- The playfield border must be unmistakable. Mixed trees in the wall ring looked "weird", so it is now a solid wall with marked gates.
- Waves are **timed**: the next wave must not wait for the field to be cleared.
- Monk is not a class.

## Deployment

- Repo: https://github.com/rezendegc/tibiametestgame, branch `main`.
- GitHub Pages: deploy from `main` / root. The playable file is `RookguardHunts.html`, and `index.html` also works because it loads the `js/` files.
- Commits use the GitHub noreply identity. Never put the owner's personal email in commits or requests.

## Networking history

- 2026-12: plain PeerJS STUN failed for some friends, so a Metered TURN relay was added (500 MB/month free).
  - About 55 MB went in 30 minutes, so snapshots were cut about 10× with delta encoding at 10/s.
  - If the quota is still a problem: Cloudflare Realtime TURN (needs a Worker to mint credentials), or a Tailscale virtual LAN.
- PeerJS's public cloud broker is used for signalling: peer id `rookguard-hunts-<CODE>`.

## Timeline

- 2026-12-10: v1, Rookguard only: 4 classes, P2P, autosave, temple lobby, 10 waves.
- 2026-12-10: TURN relay, delta snapshots, GitHub repo.
- 2026-12-10: v2:
  - 6 hunting grounds with themes, monster abilities and bosses.
  - 7 generated gear tiers, high-level spells (spell level max 10).
  - Timed waves, party-size scaling (4p baseline), a clearer arena border.
  - Bot simulator, rebalance to polynomial costs, save migration v1→v2.
- 2026-12-10: AI-first docs (CLAUDE.md, docs/), plus tools/build.ps1 and tools/serve.ps1.
- 2026-12-10: v3, long-term content. The owner asked for runes that aren't broken, right-click ally targeting for ally spells, enough content that it's "not a 1-hour game", and hard optional quests "like katana, demon helmet, annihilator" with different mechanics.
  - 10 hunting grounds (about 8h for 4 players), gear tiers to 10, spell levels to 20, 12 late spells.
  - 12 runes (shared 2s cooldown, scale per opened zone), magic wall and fire fields.
  - 4 quests with unique rewards. The generic Tibia item names (Katana, Demon Helmet, Annihilator, Magic Plate Armor) were requested by the owner; quest monsters and bosses use original names.
- 2026-12-10: v4, boss mechanics (owner asked for "PokeXGames-style" timed floor telegraphs, invulnerable bosses with adds, predictable aggro swaps, tight windups, mob frontal/AoE skills, Tibia-like speed with a cap), the per-wave combat report, retargeting when no path, 2.5s summary screen.
- 2026-12-10: v5, expansion to level ~2000. Owner: "at least 50 hunting grounds and 10 quests", keep it balanced, use whatever system is needed, content must unlock in order.
  - Zones 10–49 are generated in four ages (tinted copies of the base themes and monsters, harder boss scripts, a unique per boss); 6 new quests with new twists (survive, twin kill window, sinking floor, boss rush, totems, final raid).
  - Decision: late-game growth is derived (HP follows player power, exp follows level³), not hand-written per zone; spells and runes get a weapon-tier multiplier so mages keep up. See BALANCE.md tuning history 11.
  - Existing saves: a cleared zone opens the next one on load (additive migration, no version bump).
