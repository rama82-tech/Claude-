# Your own models (for example from Meshy)

Drop GLB files here (`.glb`, embedded textures). Godot imports them the next time the project opens.

## A zombie or other enemy

Save it as `enemy.glb`. Every spawned zombie then uses it instead of `assets/zombie/zombie.glb`.

- It is scaled to stand 1.8 m tall, feet on the ground, facing +Z (Godot's glTF forward).
- Animation clips are matched by name, case-insensitive:
  idle, walk, run, attack / bite, hit / damage, death / die.
  With Meshy, rig and animate the model and export it as GLB with the animations included.
- With no clips it still works. It slides along without animating.

## A prop or building

Copy `props.cfg.example` to `props.cfg` and add one section per model:

```ini
[watchtower]
file="watchtower.glb"     ; the file in this folder
zone="hq"                 ; hq, store, yard, park or hwy (anything else: the crossroads centre)
offset=Vector2(6, -4)     ; metres east / south of the zone centre
height=7.0                ; scale to this height in metres (leave out to keep the exported size)
rotation=90.0             ; degrees about the vertical
collide=true              ; box collider; the zombies path around it
```

| zone  | place                         | centre (x, z) |
|-------|-------------------------------|---------------|
| hq    | survivor HQ (fire, terminal)  | (0, 0)        |
| store | night shop, north-west        | (-48, -52)    |
| yard  | industrial yard, north-east   | (50, -48)     |
| park  | park, south-west              | (-48, 50)     |
| hwy   | highway wrecks, south-east    | (50, 50)      |

Keep big buildings off the roads (x = 0 and z = 0 lines). The zombies come in along them.
