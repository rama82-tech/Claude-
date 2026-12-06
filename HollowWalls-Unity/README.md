# Hollow Walls (Unity port)

Unity port of the Roblox game in `HollowWalls.rbxlx`: a walled town, eight villagers, one hidden killer.
Defend the wall from giants each night, search crime scenes, collect clues, accuse the killer (3 clues that
point at the same person), then kill the transformed boss by striking the glowing weak point on its back.
Wrong accusations make the next waves bigger.

## Run
1. Open this folder in Unity 2021.3+ (URP, built-in or Unity 6 all work; materials fall back automatically).
2. Project Settings > Player > Active Input Handling: **Input Manager (Old)** or **Both**.
3. Open any scene (an empty one is fine) and press Play. `HollowGame` bootstraps itself and builds everything from primitives.

Controls: WASD move, Space jump, mouse look, left click slash, Q dash, hold E to search scenes / press E to talk, N notebook.

## Layout
- `Assets/HollowWalls/Scripts/Logic` - engine-free rules (Mystery, Round, CombatMath, Config), ported 1:1 from the Luau.
- `Assets/HollowWalls/Scripts/World|Player|Game` - Unity side (world, figures, giants, villagers, player, HUD).
- `LogicTests` - `dotnet run --project LogicTests` runs 12k checks on the rules (no Unity needed).

Not verified in the Unity editor (none available here); the logic tests pass.
