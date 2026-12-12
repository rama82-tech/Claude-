QUESTION:   Does the step-on-pad tycoon loop from ../zombie-tycoon read and play better in 3D
            (beam pads you can see from across the compound, machines you can walk around, a
            blackout you actually feel), or does the extra view just get in the way?
CORE VERB:  Same as the 2D prototype - stand on a glowing pad with enough cash to build it.
THROWAWAY:  yes. One file, low-poly shapes built from boxes/cylinders, no models, no audio but a beep.
HOW IT IS BUILT: index.html embeds the 2D prototype's simulation unchanged (waves, economy, pads, AI,
            balance constants) and replaces only the view with three.js r187. `build` step used to
            generate it is not kept: if the 2D sim changes, port the change here by hand or regenerate.
KEEP IF:    a player finds the next pad faster than in 2D (beams visible at range) and still aims
            well with the mouse-on-ground-plane aim; same economy signals as the 2D BRIEF.
KILL IF:    aiming or reading threats at the perspective angle is worse than the top-down 2D view
            (zombies hidden behind walls/machines), or the 3D art budget is what the project would
            have to keep paying for.
RESULT:     (pending human playtest). Pre-check done: headless-Chromium run with SwiftShader renders
            (73 draw calls, ~1.6k triangles at start), pad purchase / machines / gates / blackout all
            work, no page errors. Needs a real GPU look for frame rate and for how the camera angle
            (50 deg fov, 520 up / 340 back) feels.
CONTROLS:   WASD move, mouse aim (ray onto the ground), hold to fire, R reload, F3 debug HUD.
