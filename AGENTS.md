# Game architecture

- The game is built on three.js with the `3d-game` skill. Before any change to the game, its rendering or its performance, small fixes included, read that skill when it is in your skill list. Why: flicker, freezes and lag in a three.js scene have causes that the obvious fix misses.
- Player steering uses world-relative heading in `src/utils/playerSteering.ts`; road coordinates are for placement, not automatic turning. Why: bends must require manual steering.