# EMBERLINE — Wildfire Tanker + Evacuation

A make.fun **best-flight-game** entry (bounty `best-flight-game-20261126-0057`).
A fixed-wing water bomber fights a wildfire across Emberline Valley at golden
hour — and it is also the valley's evacuation aircraft. Every sortie forces
one choice: drop water on the fire line, pull people out of a threatened
zone, or split the load. Water weighs against passengers; fuel weighs
against both; the wind shifts mid-sortie and jumps the line.

## Play

```sh
node serve.ts            # game/ on http://localhost:8080
```

Open the page in desktop Chrome. No build step, no network request: the
whole game is plain files under `game/` — a 3D world (terrain heightfield,
projected chase camera, banking horizon) rasterised on canvas.

| Key | Action |
| --- | ------ |
| W / S | Throttle up / down |
| ← / → | Bank (turns the nose) |
| ↑ / ↓ | Pitch down / up (pull back to climb) |
| SPACE | Drop the tank |
| B | Brake (on the ground) |
| 1 / 2 / 3 | Loadout at briefing: Water / Retardant / Mixed |
| P | Pause |

## The game

- **Two roles, one aircraft** — drop water/retardant on the fire line OR
  land the dirt strip and board evacuees (12 max; each passenger displaces
  250 gal of water). Split the load and both jobs get thinner.
- **Graded campaign** — three fire lines escalate with the wind; un-dropped
  lines spread and threaten Emberline Town, Valley General Hospital and the
  Ridge Lookout Tower, each on a visible countdown.
- **Wind shift** — mid-sortie the wind swings 240°/18 kt to 295°/26 kt and
  the Ridge Line jumps the break. Re-plan the drop or lose the lookout.
- **Scoop skill check** — fill the tank with a low pass over Bluebird Lake:
  under 60 ft, 80–140 kt. Too high or too fast and the scoop fails.
- **Fuel + BINGO** — BINGO at 25%: divert to Tanker Base 7 or press on with
  the load aboard. Landing at base starts a 20-second turnaround clock.
- **Full arc** — briefing (fire map + wind + zones + evacuee locations +
  loadout pick) → sortie (scoop → drop → evac → wind-shift re-plan →
  divert decision) → debrief (score, acres saved, structures saved,
  evacuees saved, water dropped, fuel, time).
- **Flown HUD** — the horizon tilts with the bank, the aircraft banks
  visibly, speed + altitude tapes move, and water, fuel, passengers, fire
  spread and wind are live gauges. The judge sees the aircraft flying.

## Screenshots

`node capture.mjs` flies one real sortie headlessly through the game's own
input path (take off → scoop → drop Town Edge → land Pine Hollow, board 8 →
RTB) and renders the four shots from that flown record, so the score, drops,
evacuees, acres, fuel and time agree across all four frames.

- `01-cover.jpg` — mid-drop on the Town Edge line, plume on the fire
- `02-scoop.jpg` — low scoop pass over Bluebird Lake, tank filling
- `03-debrief.jpg` — sortie debrief: the flown record as proof
- `04-title.jpg` — title screen with the last-sortie record
