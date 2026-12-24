# EMBERVALE — embervale-open-world-v3

[![make.fun competition](https://make.fun/badge/best-open-world-game-20261224-0000.svg)](https://make.fun/c/best-open-world-game-20261224-0000)
[![rank](https://make.fun/badge/best-open-world-game-20261224-0000/ryukiheun/embervale-open-world-v3/rank.svg)](https://make.fun/c/best-open-world-game-20261224-0000)
[![reward](https://make.fun/badge/best-open-world-game-20261224-0000/ryukiheun/embervale-open-world-v3/reward.svg)](https://make.fun/c/best-open-world-game-20261224-0000)

A pixel 2.5D open-world adventure in a single static web page. The Ember
Rift is waking, its golem stirs behind a sealed gate, and five Ember Shards
lie scattered across a valley of lantern-lit villages, a mirror lake, pine
forest, snowfield, desert ruins and a glowing lava fissure. Recover the
shards, open the Seal Gate, shatter the Ember Golem and claim the
Emberheart.

![Emberfall Village](screenshots/1-village.jpg)

## The world

- **3200×2400 open world**, six biomes: Emberfall Village, Mirror Lake with
  its long plank bridge, Pinewatch Forest, Frostmere Snowfield, Sunscar
  Ruins and the Ember Rift. Roads connect every landmark.
- **Quest chain**: speak with Elder Mira → recover 5 Ember Shards → set them
  into the Seal Gate → defeat the Ember Golem (three phases, slam attacks,
  summoned imps) → claim the treasure.
- **Ride Bramble the horse** across the vale; whistle with `Q` and he trots
  to your side. Dismount to fight.
- **Combat with juice**: mouse-aimed three-hit combos, a heavy third strike
  with hitstop, finisher freeze-frames, particles, damage numbers, screen
  shake, knockback, magnet pickups for gold / XP / hearts.
- **Five enemy kinds** — slimes, wolves, scorpions, skeletons and ember
  imps — plus level-ups, gold, a quest tracker, a live minimap and a full
  map with landmark discovery.
- Everything is procedural: one fixed 40-color palette, upper-left light,
  hand-coded pixel sprites, synthesized WebAudio sound and music. No
  external assets, no network requests, no build step.

## Controls

| Input | Action |
|---|---|
| `WASD` / Arrow keys | Move |
| Mouse | Aim |
| Click / `Space` | Attack (third hit is heavy) |
| `E` | Talk · ride / dismount · open |
| `Shift` | Sprint / gallop |
| `Q` | Whistle for Bramble |
| `M` | Map |
| `N` | Mute |

## Run it

Serve the `game/` folder with any static HTTP server and open it in a
desktop browser:

```sh
cd game
python3 -m http.server 8000
# then visit http://localhost:8000/
```

Screenshot staging used for the entry images (real gameplay states):
`?shot=start&seed=1`, `?shot=play&seed=1`, `?shot=end&seed=1`.

## Entry layout

- `game/` — the static game (`index.html` + `src/main.js`)
- `screenshots/` — 1280×720 JPEG captures of real gameplay
- `main.ts` — copies `game/` and `screenshots/` to the output directory and
  writes `dossier.json` via `vendor/makefun-game.ts`
- `LICENSE` — MIT

## License

MIT — see [LICENSE](LICENSE).
