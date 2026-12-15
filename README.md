# Claude-

Small browser games.

| Game | Folder | What it is |
| --- | --- | --- |
| Coin Dash | `coin-dash/` | 2D canvas: catch coins, dodge rocks. Opens straight from the file. |
| Coin Dash 3D | `coin-dash-3d/` | three.js version played over a small 3D city. |
| Town Eater | `town-eater/` | three.js: you are a hole that eats a Polyfork town (buildings, streets, props and cars) piece by piece against bot holes, or with a friend on the same keyboard (Player 1: WASD or mouse, Player 2: arrow keys), with or without bots. On phones and tablets, drag anywhere to steer (two players split the screen left and right). Up to 4 people can also play online with a room code. Whoever eats the most of the town wins. Five maps: Suburbia, Countryside, Business Park, Downtown and Metropolis, each with its own time of day and weather (clear, rain, storm, snow or fog; day, sunset or night), which you can change in the menu. Street lamps and car lights come on after dark. The whole folder is about 2.4 MB. |

## Running

The 3D games load ES modules and models, so serve the repository over HTTP
rather than opening the files directly:

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000/coin-dash-3d/ or http://localhost:8000/town-eater/.
Town Eater is self-contained (its own three.js and compressed models), so it can also be served from inside `town-eater/`.

### Town Eater online

Pick **🌐 Online** under Players. One person hosts and gets a 5-letter room code; up to
three friends type it in and join (2 to 4 people, plus bots if the host wants them).
Browsers connect to each other directly (WebRTC through [PeerJS](https://peerjs.com)); the free
public PeerJS server is only used to find each other, so nothing needs to be installed or hosted.
The host's browser runs the game, so the host should keep the game tab in front.
To use your own PeerJS server instead, open the page with `?peer=yourserver.example:9000`.

### Town Eater without a server

`town-eater.zip` (about 1.1 MB) holds a single-file build, `Town Eater.html`, that
runs by double-clicking it: three.js is bundled in and every model is embedded.
Rebuild it after changing the game with:

```sh
npm i esbuild
node town-eater/tools/build-offline.mjs     # writes dist/town-eater/
cd dist && zip -r -9 ../town-eater.zip town-eater
```

## Credits

- Town Eater models: Polyfork (https://polyfork.dev), CC BY 4.0. Per-model credits in `town-eater/CREDITS.md`.
- Coin Dash 3D city models and sample map: Starter Kit City Builder by Kenney (MIT code, CC0 assets). See `coin-dash-3d/assets/city/LICENSE.txt`.
- [three.js](https://threejs.org) r160 (MIT), vendored in `coin-dash-3d/vendor/` and `town-eater/vendor/`.
- [PeerJS](https://peerjs.com) 1.5.5 (MIT), vendored in `town-eater/vendor/` for online play.
