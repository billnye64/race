# Apex Rush — simple racing game

An endless top-down highway racer: dodge traffic, survive as long as you can, and beat your best distance. Built with plain canvas JavaScript (no game engine) and served by a small Express server.

## Play

- **← / →** or **A / D** — steer (touch buttons on mobile)
- **Space** — start / restart
- **P** or **Esc** — pause
- **M** — mute sound

Speed and traffic density ramp up with distance; the run ends on the first collision. Your best distance is stored in `localStorage`.

## Develop

```bash
npm install
npm run dev      # Vite dev server
npm test         # unit tests for the game logic (node:test)
npm run build    # bundles the client into dist/
npm start        # Express on 0.0.0.0:$PORT (default 3000) serving dist/
```

`/api/health` returns a small JSON health payload.

## Layout

- `index.html`, `src/main.js`, `src/style.css` — the game (canvas rendering, loop, input, HUD)
- `src/logic.js` — pure game math (speed curve, lane geometry, collision tests) so it can be unit tested
- `server/index.js` — Express static server with SPA fallback
- `test/logic.test.js` — `node:test` coverage of the logic module
