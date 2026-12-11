# Sector 09 — character bible

Made with the `character-designer` skill: brief → silhouette → shape language → palette → model sheet.
The game is played from behind and above at 10–40 m, so **silhouette and motion** carry identity
long before any face or texture does.

## The lineup test (what was found, what was done)

Fill every character with black and stand them side by side. Before this pass the four infected were
one Blender body at four sizes: walker, runner and spitter were the *same silhouette* (only a green tint
told the spitter apart) and the breacher was just a big walker. They failed the test. `scripts/zombie_kit.gd`
now gives each kind a shape of its own, attached to the skeleton so it moves with every animation.

| Character | Role | Shape language | Silhouette hook | Motion |
|---|---|---|---|---|
| **The Last Survivor** | player | Rounded rectangles — sturdy, reliable | Tall backpack, pistol arm | Upright, deliberate, stops to aim |
| **Walker** | the baseline threat | Plain rectangle — the body everyone is compared to | None (that is the point) | Slow shamble, arms forward |
| **Runner** | flanker, 55 hp | Narrow wedge — fast, dangerous | 14° forward lean, 14 % slimmer | Sprint that weaves side to side |
| **Breacher** | siege, 520 hp, 3× wall damage | Square, massive — immovable | Door slab strapped to one arm, rubble hump on the back, 1.7× wide | Slow, head-down ram |
| **Spitter** | ranged, 70 hp | Circles — swollen, wrong | Bloated belly and throat sac, three bulbs down the spine | Keeps 12–30 m away, lobs acid |

Reading order at gameplay distance: **size** (breacher) → **bulbs** (spitter) → **lean** (runner) →
**plain** (walker). The survivor is the only one with a backpack and the only one standing straight.

## Palette (exact values, limited to 3–5 per character)

| Character | Colours |
|---|---|
| Survivor | jacket slate blue, olive trousers, tan pack (`#8c8a60`), brown boots, warm skin |
| Walker / runner | washed-out jacket (random from `Zombie.SHIRTS`), blue-grey jeans, sickly skin, dried blood |
| Breacher | same body, skin and shirt pushed red-brown (`albedo × (0.85, 0.6, 0.6)`), door slab `#4d3320`, rubble `#332e2b` |
| Spitter | skin lerped to acid green (`#5ba324`), sacs `#579924` with emission `#4de614` — the only glowing enemy |

Green glow is reserved for acid, so a green thing on screen always means "get out of the way".

## Construction notes

- Height 1.8 m = 7.5 heads. Zombies are scaled from the same rig: runner `0.95 × 0.97`, spitter `0.97`,
  breacher `1.7 × 1.5 × 1.7`. Do not scale a kind past these without re-running the lineup test.
- Parts mount to bones through `BoneFollow` (a node beside the skeleton, not a child of it).
  `forearm.L` carries the door slab, `chest` the hump and the spine bulbs, `neck` the throat sac.
- Every kind must stay readable with the colours removed — check with the black-silhouette lineup before
  adding detail.

## Do / don't

- **Do** give a new enemy one big silhouette change (a shape you can see in black), then a tint.
- **Do** keep faces simple: they are never visible beyond ~8 m, so identity lives in the body.
- **Don't** make two enemies the same height *and* the same width *and* the same posture.
- **Don't** use acid green on anything that is not acid.

## Still to do (not built)

- Expression sheet and a per-kind attack/idle pose sheet: the zombies have one face. The skill's
  "same-face syndrome" applies; a second head with a different hair/jaw per kind would be the next step.
- A proper turnaround image for the survivor (front/side/back/3-4) — the 3D model exists; a rendered sheet
  does not.
