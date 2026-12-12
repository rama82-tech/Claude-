# Sector 09 — Game guide

A third-person survival shooter set in a quarantined crossroads. You hold the HQ, the infected come in
waves, and you fund the defence with cash from kills. This guide describes the game as built in the
Godot project. Setup and the file layout are in the [README](../README.md); the characters are in
[CHARACTERS.md](CHARACTERS.md).

## Goal

Survive ten waves. Clearing wave 10 wins the night and opens **Endless** play. Tycoon mode (the
default) adds an escape: launch the helicopter for $5,000, then choose to leave or stay for
Endless Prestige.

## Controls

| Action | Input |
|---|---|
| Move | WASD |
| Sprint | Shift (uses stamina) |
| Fire | Left mouse |
| Aim | Right mouse |
| Switch weapon | 1 / 2 / 3 or mouse wheel |
| Shove | Space (knocks back the nearest infected) |
| Reload | R |
| Eat | Q |
| Use / shop / build | E |
| Flashlight | F |
| Day / night | T |
| Pause | Esc |

## The HQ and the gates

The HQ is a walled safe zone with four gates (North, East, South, West). Concrete walls are fixed; the
gates are where the infected break in. A barricade in a gate stops them and they chew through it
plank by plank. Barricades don't block you. Breachers do three times the damage to barricades.

Resting by the HQ fire heals you when no infected are within about 9 m.

## The zones

- **HQ:** safe zone, fire, supply terminal (classic mode) or the tycoon pads.
- **Store (NW):** a convenience store with beans and the machete.
- **Yard (NE):** the shotgun and shells.
- **Park (SW):** food and loot.
- **Highway (SE):** rations and the road out.

Kills outside the HQ walls pay a **Danger Bonus** (double cash).

## Economy

- Each kill drops a cash bill. Bills blink at 7 s and vanish at 10 s, so collect them quickly.
- A streak of kills without taking damage raises the payout by 5 % per kill, up to 1.5×.
- On a **Blood Moon** (wave 10 and every tenth wave after it) every kill pays double.
- Hunger drains from wave 3, faster from wave 5 and again from wave 9. Eat with Q. At zero hunger you take damage over time.

## Weapons and food

- **Pistol:** always available. Magazine of 12, reserve of 60 (cap 120).
- **Shotgun:** found in the yard. Eight pellets a shot, six shells a load, shells come in boxes.
- **Machete:** found in the store. A melee swing for 60 damage.
- **Beans:** heal 15 and add 35 food.
- **Rations:** heal 30 and add 70 food.

Pickups float over a glowing ring. Walk over one to take it. After each wave a little food drops around
the sector.

## Infected

| Kind | Health | Speed (m/s) | Cash | Damage to you | Damage to barricades |
|---|---|---|---|---|---|
| Walker | 100 | 1.0–1.6 | $10 | normal | normal |
| Runner | 55 | 3.6–4.4 | $20 | ×1.3 | normal |
| Breacher | 520 | 0.85–1.1 | $50 | ×2.2 | ×3 |
| Spitter | 70 | 1.7–2.2 | $35 | ×0.6 (acid) | normal |

Runners rush the nearest gate with no barricade. Spitters keep their distance and lob acid. Breachers
are the slow, tanky threat that wrecks gates and, in tycoon mode, machines.

## Waves

| Wave | Title | Infected | Notes |
|---|---|---|---|
| 1 | Warm-up | 10 walkers | one gate |
| 2 | Warm-up | 14 walkers | two gates |
| 3 | Flanking | 12 walkers, 4 runners | all gates, hunger starts |
| 4 | Flanking | 14 walkers, 8 runners | |
| 5 | The Siege | 16 walkers, 1 breacher | |
| 6 | The Blackout | 12 walkers, 6 runners, 2 spitters | lights fail |
| 7 | The Blackout | 14 walkers, 8 runners, 3 spitters, 1 breacher | lights fail |
| 8 | The Blackout | 16 walkers, 10 runners, 4 spitters, 1 breacher | lights fail |
| 9 | Last Light | 18 walkers, 10 runners, 4 spitters, 2 breachers | |
| 10 | Blood Moon | 24 walkers, 12 runners, 4 spitters, 3 breachers | every kill pays double |

Between waves there is a 25 s intermission. The first wave starts after 15 s. Use the break to build,
buy, and eat. The Blackout waves turn off street lamps, so use the flashlight. Endless waves (11 onward) keep
growing: more infected and breachers, with a Blackout every third wave and a Blood Moon every tenth.

## Tycoon mode

Turn it off with Settings > "Tycoon mode", or start with `-- --classic` for the old terminal shop.

Glowing **Drop-Pads** appear on the HQ floor. Stand on one for about half a second with enough cash to
build it. Each pad appears after the one before it:

| Order | Build | Cost | Effect |
|---|---|---|---|
| 1 | Scrap Press | $50 | $5 every 3 s |
| 2 | Field Kitchen | $100 | a can of food every 15 s |
| 3 | Gate barricades (×4) | $75 each | self-repairing (+5 HP/s between waves) |
| 4 | Ammo & Turret Foundry | $220 | sentries at every gate; free ammo inside the HQ |
| 5 | Zombie Bio-Processor | $400 | kills within 34 m of the HQ pay +$15 automatically |
| 6 | Convenience Store | $500 | greenhouse: no hunger, +20 % speed |
| 7 | Industrial Yard | $750 | refinery: press pays $50; Tesla coils at the gates |
| 8 | Overgrown Park | $1,000 | solar: no blackouts, sentries fire 1.6× faster |
| 9 | Highway Blockade | $1,500 | unlocks the helipad |
| 10 | Helicopter | $5,000 | escape, or Endless Prestige (2× income) |

**Repairs:** infected can smash machines. A wrecked machine pays nothing until you pay $25 on its repair
pad. A destroyed gate shows a $25 rebuild pad.

The panel on the left shows the number of pads built, passive income per second, and the split between
manual (kill) and automatic income.

## Tips

- Waves 1–3 are for manual kills. Automation takes over by wave 6.
- Keep the gates standing. A broken gate lets runners in fast.
- Shove runners off you before they reach a gate.
- Use the flashlight during Blackout waves, and eat before wave 3.

## Known gaps

- Tycoon balance comes from the HTML prototype and has not had a human playtest.
- Tesla coils, solar boost and machine models are checked by headless tests, not by a full play session.
