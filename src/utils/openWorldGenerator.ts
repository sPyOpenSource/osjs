import { EnemyType, PowerupItem, WorldObstacle, WorldPOI } from "../types";
import {
  checkCollisionWasm,
  getRoadFactorWasm,
  getTerrainHeightWasm,
  hasLineOfSightWasm,
  syncWorldToWasm,
} from "./wasmEngine";

export const OPEN_WORLD_SIZE = 80;
export const OPEN_WORLD_CENTER = OPEN_WORLD_SIZE / 2; // 40
export const OPEN_WORLD_PLAYABLE_RADIUS = 36.5;

// Deterministic PRNG (Mulberry32) so solo and co-op players share the exact same world
export function createSeededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const OPEN_WORLD_POIS: WorldPOI[] = [
  {
    id: "alpha_base",
    name: "Alpha Landing Pad",
    shortName: "BASE",
    x: 40,
    y: 40,
    radius: 4.5,
    type: "base",
    capturable: false,
    color: "#38bdf8",
  },
  {
    id: "north_relay",
    name: "North Relay Tower",
    shortName: "RELAY",
    x: 40,
    y: 14,
    radius: 4.2,
    type: "relay",
    capturable: true,
    color: "#f59e0b",
  },
  {
    id: "east_reactor",
    name: "East Reactor Depot",
    shortName: "REACTOR",
    x: 65,
    y: 38,
    radius: 4.5,
    type: "reactor",
    capturable: true,
    color: "#f59e0b",
  },
  {
    id: "south_ruins",
    name: "South Canyon Ruins",
    shortName: "RUINS",
    x: 42,
    y: 66,
    radius: 4.4,
    type: "ruins",
    capturable: true,
    color: "#f59e0b",
  },
  {
    id: "west_watchtower",
    name: "West Watchtower",
    shortName: "TOWER",
    x: 15,
    y: 42,
    radius: 4.2,
    type: "watchtower",
    capturable: true,
    color: "#f59e0b",
  },
];

// Smoothstep helper for blending flat pads and perimeter mountains
function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Deterministic rolling heightmap shared by terrain geometry, props, enemies, and camera.
 * Keeps POI pads flat so structures sit flush with zero floating, and raises mountain ridges
 * beyond the playable radius to form a natural outdoor perimeter.
 */
export function getTerrainHeight(x: number, y: number): number {
  const wasmH = getTerrainHeightWasm(x, y);
  if (wasmH !== null) return wasmH;
  // Multi-octave organic rolling hills (JS fallback before WASM initializes)
  const h1 = Math.sin(x * 0.085) * Math.cos(y * 0.075) * 1.15;
  const h2 = Math.sin(x * 0.16 + 1.3) * Math.sin(y * 0.14 + 0.7) * 0.45;
  const h3 = Math.cos((x + y) * 0.055) * 0.65;
  let height = (h1 + h2 + h3) * 0.85;

  // Flatten terrain smoothly around each POI pad so buildings & props ground cleanly
  for (const poi of OPEN_WORLD_POIS) {
    const dx = x - poi.x;
    const dy = y - poi.y;
    const dist = Math.hypot(dx, dy);
    const padInner = poi.radius + 2.2;
    const padOuter = poi.radius + 8.5;
    if (dist < padOuter) {
      const blend = smoothstep(padInner, padOuter, dist);
      height *= blend;
    }
  }

  // Slight basin flattening along main cross-roads between Base and outer POIs
  const onNSRoad = Math.abs(x - 40) < 3.2 && y > 12 && y < 68;
  const onEWRoad = Math.abs(y - 40) < 3.2 && x > 13 && x < 67;
  if (onNSRoad || onEWRoad) {
    height *= 0.35;
  }

  // Natural mountain ridge perimeter rising sharply past the playable frontier
  const dCenter = Math.hypot(x - OPEN_WORLD_CENTER, y - OPEN_WORLD_CENTER);
  if (dCenter > OPEN_WORLD_PLAYABLE_RADIUS - 2) {
    const ridgeFactor = smoothstep(OPEN_WORLD_PLAYABLE_RADIUS - 2, OPEN_WORLD_PLAYABLE_RADIUS + 26, dCenter);
    const peakNoise =
      Math.abs(Math.sin(x * 0.11 + Math.cos(y * 0.09) * 1.4)) * 9.0 +
      Math.abs(Math.cos(y * 0.13 - x * 0.05)) * 5.5 +
      4.0;
    const farRange = smoothstep(OPEN_WORLD_PLAYABLE_RADIUS + 22, 115, dCenter) * 16.0;
    height += ridgeFactor * peakNoise + farRange;
  }

  return Math.max(-0.5, height);
}

// Compute path-ness (0..1) so terrain textures/vertex colors show worn roads connecting outposts
export function getRoadFactor(x: number, y: number): number {
  const wasmRoad = getRoadFactorWasm(x, y);
  if (wasmRoad !== null) return wasmRoad;
  const dBase = Math.hypot(x - 40, y - 40);
  if (dBase < 5.5) return 1.0 - smoothstep(4.0, 5.5, dBase);

  let road = 0;
  if (y >= 13 && y <= 67) {
    const d = Math.abs(x - (40 + Math.sin(y * 0.08) * 1.1));
    road = Math.max(road, 1.0 - smoothstep(1.1, 2.8, d));
  }
  if (x >= 14 && x <= 66) {
    const d = Math.abs(y - (40 + Math.cos(x * 0.08) * 1.1));
    road = Math.max(road, 1.0 - smoothstep(1.1, 2.8, d));
  }
  return road;
}

export interface TreeInstanceData {
  x: number;
  y: number;
  scale: number;
  rotY: number;
  tint: number;
}

export interface RockInstanceData {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  rotX: number;
  rotY: number;
  tint: number;
  hasCollision: boolean;
}

export interface OpenWorldLayout {
  obstacles: WorldObstacle[];
  trees: TreeInstanceData[];
  rocks: RockInstanceData[];
}

let cachedLayout: OpenWorldLayout | null = null;

export function getOpenWorldLayout(): OpenWorldLayout {
  if (cachedLayout) return cachedLayout;

  const rng = createSeededRandom(20491337);
  const obstacles: WorldObstacle[] = [];
  const trees: TreeInstanceData[] = [];
  const rocks: RockInstanceData[] = [];

  // 1. Alpha Landing Pad structural obstacles (corner pylons + supply crates)
  const baseCorners = [
    [-4.8, -4.8],
    [4.8, -4.8],
    [-4.8, 4.8],
    [4.8, 4.8],
  ];
  baseCorners.forEach(([ox, oy], i) => {
    obstacles.push({
      id: `base-pylon-${i}`,
      kind: "cylinder",
      x: 40 + ox,
      y: 40 + oy,
      radius: 0.45,
      height: 2.2,
    });
  });
  obstacles.push({ id: "base-crate-1", kind: "box", x: 36.2, y: 42.6, halfW: 0.65, halfD: 0.45, height: 0.9 });
  obstacles.push({ id: "base-crate-2", kind: "box", x: 43.8, y: 37.2, halfW: 0.6, halfD: 0.6, height: 1.0 });

  // 2. North Relay Tower (40, 14)
  obstacles.push({ id: "relay-core", kind: "box", x: 40, y: 12.2, halfW: 1.3, halfD: 1.3, height: 14 });
  obstacles.push({ id: "relay-bunker-l", kind: "box", x: 36.2, y: 15.8, halfW: 1.1, halfD: 0.4, height: 1.25 });
  obstacles.push({ id: "relay-bunker-r", kind: "box", x: 43.8, y: 15.8, halfW: 1.1, halfD: 0.4, height: 1.25 });

  // 3. East Reactor Depot (65, 38)
  obstacles.push({ id: "reactor-silo-1", kind: "cylinder", x: 67.2, y: 35.2, radius: 1.75, height: 6.5 });
  obstacles.push({ id: "reactor-silo-2", kind: "cylinder", x: 67.2, y: 40.8, radius: 1.75, height: 6.5 });
  obstacles.push({ id: "reactor-wall-1", kind: "box", x: 62.2, y: 35.4, halfW: 0.45, halfD: 1.3, height: 1.2 });
  obstacles.push({ id: "reactor-wall-2", kind: "box", x: 62.2, y: 40.6, halfW: 0.45, halfD: 1.3, height: 1.2 });

  // 4. South Canyon Ruins (42, 66)
  obstacles.push({ id: "ruins-pillar-1", kind: "box", x: 39.2, y: 64.2, halfW: 0.55, halfD: 0.55, height: 4.5 });
  obstacles.push({ id: "ruins-pillar-2", kind: "box", x: 44.8, y: 64.2, halfW: 0.55, halfD: 0.55, height: 4.5 });
  obstacles.push({ id: "ruins-pillar-3", kind: "box", x: 39.2, y: 68.4, halfW: 0.55, halfD: 0.55, height: 3.4 });
  obstacles.push({ id: "ruins-pillar-4", kind: "box", x: 44.8, y: 68.4, halfW: 0.55, halfD: 0.55, height: 2.6 });

  // 5. West Watchtower (15, 42)
  obstacles.push({ id: "tower-stilt-1", kind: "box", x: 13.4, y: 40.4, halfW: 0.4, halfD: 0.4, height: 5.5 });
  obstacles.push({ id: "tower-stilt-2", kind: "box", x: 13.4, y: 43.6, halfW: 0.4, halfD: 0.4, height: 5.5 });
  obstacles.push({ id: "tower-stilt-3", kind: "box", x: 16.6, y: 40.4, halfW: 0.4, halfD: 0.4, height: 5.5 });
  obstacles.push({ id: "tower-stilt-4", kind: "box", x: 16.6, y: 43.6, halfW: 0.4, halfD: 0.4, height: 5.5 });
  obstacles.push({ id: "tower-barricade", kind: "box", x: 18.8, y: 42.0, halfW: 0.35, halfD: 1.6, height: 1.15 });

  // Helper to ensure props don't block POIs or roads
  const isClearOfPoiAndRoads = (x: number, y: number, padExtra: number) => {
    for (const poi of OPEN_WORLD_POIS) {
      if (Math.hypot(x - poi.x, y - poi.y) < poi.radius + padExtra) return false;
    }
    if (getRoadFactor(x, y) > 0.2) return false;
    return true;
  };

  // 6. Scatter tactical boulders across playable basin + scenic outer slopes
  const rockTints = [0x64748b, 0x57534e, 0x6b7280, 0x78716c, 0x52525b];
  let rockAttempts = 0;
  while (rocks.length < 130 && rockAttempts < 900) {
    rockAttempts++;
    const isInner = rocks.length < 75;
    const angle = rng() * Math.PI * 2;
    const dist = isInner ? 8 + rng() * 27 : 37 + rng() * 28;
    const rx = OPEN_WORLD_CENTER + Math.cos(angle) * dist;
    const ry = OPEN_WORLD_CENTER + Math.sin(angle) * dist;

    if (isInner && !isClearOfPoiAndRoads(rx, ry, 2.2)) continue;
    const tooClose = rocks.some((r) => Math.hypot(rx - r.x, ry - r.y) < 2.2);
    if (tooClose) continue;

    const scaleBase = isInner ? 0.55 + rng() * 1.15 : 1.3 + rng() * 2.6;
    const rockData: RockInstanceData = {
      x: rx,
      y: ry,
      scaleX: scaleBase * (0.85 + rng() * 0.45),
      scaleY: scaleBase * (0.65 + rng() * 0.55),
      scaleZ: scaleBase * (0.85 + rng() * 0.45),
      rotX: rng() * 0.4,
      rotY: rng() * Math.PI * 2,
      tint: rockTints[Math.floor(rng() * rockTints.length)],
      hasCollision: isInner && scaleBase > 0.72,
    };
    rocks.push(rockData);

    if (rockData.hasCollision) {
      obstacles.push({
        id: `rock-${rocks.length}`,
        kind: "cylinder",
        x: rx,
        y: ry,
        radius: Math.max(rockData.scaleX, rockData.scaleZ) * 0.78,
        height: rockData.scaleY * 1.4,
      });
    }
  }

  // 7. Scatter frontier pine trees across playable zone & surrounding foothills
  const treeTints = [0x15803d, 0x166534, 0x1f6e4a, 0x2d6a4f, 0x3b6e52];
  let treeAttempts = 0;
  while (trees.length < 190 && treeAttempts < 1400) {
    treeAttempts++;
    const isInner = trees.length < 95;
    const angle = rng() * Math.PI * 2;
    const dist = isInner ? 9 + rng() * 26 : 36 + rng() * 22;
    const tx = OPEN_WORLD_CENTER + Math.cos(angle) * dist;
    const ty = OPEN_WORLD_CENTER + Math.sin(angle) * dist;

    if (isInner && !isClearOfPoiAndRoads(tx, ty, 2.8)) continue;
    if (trees.some((t) => Math.hypot(tx - t.x, ty - t.y) < 2.6)) continue;
    if (rocks.some((r) => Math.hypot(tx - r.x, ty - r.y) < 2.0)) continue;

    const scale = 0.8 + rng() * 0.9;
    trees.push({
      x: tx,
      y: ty,
      scale,
      rotY: rng() * Math.PI * 2,
      tint: treeTints[Math.floor(rng() * treeTints.length)],
    });

    if (isInner) {
      obstacles.push({
        id: `tree-${trees.length}`,
        kind: "cylinder",
        x: tx,
        y: ty,
        radius: 0.38 * scale,
        height: 4.5 * scale,
      });
    }
  }

  cachedLayout = { obstacles, trees, rocks };
  syncWorldToWasm(obstacles, OPEN_WORLD_POIS, OPEN_WORLD_CENTER, OPEN_WORLD_PLAYABLE_RADIUS);
  return cachedLayout;
}

export function checkOpenWorldCollision(x: number, y: number, entityRadius = 0.32): boolean {
  const wasmHit = checkCollisionWasm(x, y, entityRadius);
  if (wasmHit !== null) return wasmHit;

  // Natural mountain perimeter boundary (JS fallback)
  const dCenter = Math.hypot(x - OPEN_WORLD_CENTER, y - OPEN_WORLD_CENTER);
  if (dCenter > OPEN_WORLD_PLAYABLE_RADIUS - entityRadius) {
    return true;
  }

  const { obstacles } = getOpenWorldLayout();
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (obs.kind === "cylinder") {
      const r = (obs.radius || 0.5) + entityRadius;
      const dx = x - obs.x;
      const dy = y - obs.y;
      if (dx * dx + dy * dy < r * r) return true;
    } else {
      const hw = (obs.halfW || 0.5) + entityRadius;
      const hd = (obs.halfD || 0.5) + entityRadius;
      if (Math.abs(x - obs.x) < hw && Math.abs(y - obs.y) < hd) return true;
    }
  }
  return false;
}

// Fast raymarch check so shots are blocked by solid bunkers, silos, and boulders
export function hasLineOfSightOpenWorld(x1: number, y1: number, x2: number, y2: number): boolean {
  const wasmLos = hasLineOfSightWasm(x1, y1, x2, y2);
  if (wasmLos !== null) return wasmLos;

  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.4) return true;

  const { obstacles } = getOpenWorldLayout();
  const steps = Math.min(48, Math.ceil(dist / 0.45));
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const px = x1 + dx * t;
    const py = y1 + dy * t;
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (obs.kind === "cylinder") {
        const r = obs.radius || 0.5;
        const odx = px - obs.x;
        const ody = py - obs.y;
        if (odx * odx + ody * ody < r * r) return false;
      } else {
        if (Math.abs(px - obs.x) < (obs.halfW || 0.5) && Math.abs(py - obs.y) < (obs.halfD || 0.5)) {
          return false;
        }
      }
    }
  }
  return true;
}

export function getOpenWorldZoneName(x: number, y: number): { name: string; activePoi: WorldPOI | null } {
  for (const poi of OPEN_WORLD_POIS) {
    if (Math.hypot(x - poi.x, y - poi.y) < poi.radius + 5.5) {
      return { name: poi.name, activePoi: poi };
    }
  }
  if (y < 26) return { name: "Northern Highlands", activePoi: null };
  if (y > 54) return { name: "Southern Canyon Basin", activePoi: null };
  if (x > 54) return { name: "Eastern Industrial Ridge", activePoi: null };
  if (x < 26) return { name: "Western Pine Frontier", activePoi: null };
  return { name: "Central Frontier Valley", activePoi: null };
}

export function initOpenWorldEnemies(): { x: number; y: number; id: string; type: EnemyType }[] {
  const list: { x: number; y: number; id: string; type: EnemyType }[] = [];

  // Guard squads positioned around each capturable outpost
  OPEN_WORLD_POIS.filter((p) => p.capturable).forEach((poi, pIdx) => {
    const squadSize = poi.type === "reactor" || poi.type === "ruins" ? 4 : 3;
    for (let i = 0; i < squadSize; i++) {
      const ang = (i / squadSize) * Math.PI * 2 + pIdx * 0.7;
      const rad = poi.radius + 1.8 + (i % 2) * 1.4;
      let ex = poi.x + Math.cos(ang) * rad;
      let ey = poi.y + Math.sin(ang) * rad;
      if (checkOpenWorldCollision(ex, ey, 0.45)) {
        ex = poi.x + Math.cos(ang + 0.6) * (poi.radius + 0.5);
        ey = poi.y + Math.sin(ang + 0.6) * (poi.radius + 0.5);
      }

      let type: EnemyType = "DRONE";
      if (i === squadSize - 1 && (poi.type === "ruins" || poi.type === "reactor")) {
        type = "CYBER_DEMON";
      } else if (i % 2 === 1) {
        type = "SOLDIER";
      }

      list.push({
        id: `ow-${poi.id}-${i}-${Math.random().toString(36).substring(2, 6)}`,
        x: ex,
        y: ey,
        type,
      });
    }
  });

  // Roaming wilderness patrol drones & soldiers
  let roaming = 0;
  let attempts = 0;
  while (roaming < 8 && attempts < 120) {
    attempts++;
    const ang = Math.random() * Math.PI * 2;
    const dist = 12 + Math.random() * 20;
    const ex = OPEN_WORLD_CENTER + Math.cos(ang) * dist;
    const ey = OPEN_WORLD_CENTER + Math.sin(ang) * dist;
    if (!checkOpenWorldCollision(ex, ey, 0.45)) {
      list.push({
        id: `ow-patrol-${roaming}-${Math.random().toString(36).substring(2, 6)}`,
        x: ex,
        y: ey,
        type: Math.random() < 0.55 ? "DRONE" : "SOLDIER",
      });
      roaming++;
    }
  }

  return list;
}

export function spawnOpenWorldReinforcement(playerX: number, playerY: number): { x: number; y: number; id: string; type: EnemyType } | null {
  for (let i = 0; i < 30; i++) {
    const ang = Math.random() * Math.PI * 2;
    const dist = 15 + Math.random() * 14;
    const ex = playerX + Math.cos(ang) * dist;
    const ey = playerY + Math.sin(ang) * dist;
    if (!checkOpenWorldCollision(ex, ey, 0.45)) {
      const roll = Math.random();
      const type: EnemyType = roll < 0.45 ? "DRONE" : roll < 0.85 ? "SOLDIER" : "CYBER_DEMON";
      return {
        id: `ow-reinf-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        x: ex,
        y: ey,
        type,
      };
    }
  }
  return null;
}

export function initOpenWorldPowerups(): PowerupItem[] {
  const specs: { type: "HEALTH" | "AMMO" | "SHIELD"; emoji: string; color: string }[] = [
    { type: "HEALTH", emoji: "➕", color: "#10b981" },
    { type: "AMMO", emoji: "⚡", color: "#eab308" },
    { type: "SHIELD", emoji: "🛡️", color: "#3b82f6" },
  ];

  const items: PowerupItem[] = [];
  // Guaranteed starter supply cache on landing pad edge
  items.push({ id: "ow-pwr-base-ammo", x: 37.5, y: 37.5, ...specs[1] });
  items.push({ id: "ow-pwr-base-shield", x: 42.5, y: 42.5, ...specs[2] });

  // Supply caches around each outer POI
  OPEN_WORLD_POIS.filter((p) => p.capturable).forEach((poi, idx) => {
    const specA = specs[idx % 3];
    const specB = specs[(idx + 1) % 3];
    items.push({ id: `ow-pwr-${poi.id}-a`, x: poi.x - 2.4, y: poi.y + 1.8, ...specA });
    items.push({ id: `ow-pwr-${poi.id}-b`, x: poi.x + 2.4, y: poi.y - 1.8, ...specB });
  });

  // Scattered wilderness drops
  let count = 0;
  let attempts = 0;
  while (count < 6 && attempts < 100) {
    attempts++;
    const ang = Math.random() * Math.PI * 2;
    const dist = 10 + Math.random() * 22;
    const px = OPEN_WORLD_CENTER + Math.cos(ang) * dist;
    const py = OPEN_WORLD_CENTER + Math.sin(ang) * dist;
    if (!checkOpenWorldCollision(px, py, 0.5)) {
      const spec = specs[count % 3];
      items.push({
        id: `ow-pwr-wild-${count}-${Math.random().toString(36).substring(2, 5)}`,
        x: px,
        y: py,
        ...spec,
      });
      count++;
    }
  }

  return items;
}
