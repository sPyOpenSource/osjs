# Racing checks (development only)

- `window.__game.state` reads player position, lateral offset, world heading and world X.
- `window.__game.setDrivingState(position, speed, heading)` places the player for a curve check, clearing steering and track rejoin.
- `[data-scene-ready="1"]` on the race canvas wrapper indicates a rendered scene.

These hooks are unavailable in production.