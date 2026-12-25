import wasmUrl from "../wasm/engine.wasm?url";
import { Enemy, WorldObstacle, WorldPOI } from "../types";

// Memory layout constants matching src/wasm/engine.wat
const OBSTACLES_OFFSET = 0; // max 512 * 20 bytes
const MAX_OBSTACLES = 512;
const POIS_OFFSET = 10240; // max 16 * 12 bytes
const MAX_POIS = 16;
const ENEMIES_OFFSET = 12288; // max 64 * 32 bytes
const MAX_ENEMIES = 64;
const TERRAIN_POS_OFFSET = 16384; // max 16384 * 3 * f32
const TERRAIN_COL_OFFSET = 229376; // max 16384 * 3 * f32

interface WasmExports {
  memory: WebAssembly.Memory;
  setObstacleCount: (n: number) => void;
  setPoiCount: (n: number) => void;
  setWorldParams: (center: number, radius: number) => void;
  checkCollision: (x: number, y: number, entityRadius: number) => number;
  hasLineOfSight: (x1: number, y1: number, x2: number, y2: number) => number;
  getTerrainHeight: (x: number, y: number) => number;
  getRoadFactor: (x: number, y: number) => number;
  generateTerrainBatch: (size: number, segs: number) => void;
  stepEnemies: (count: number, playerX: number, playerY: number, aggroRange: number) => number;
}

let wasmExports: WasmExports | null = null;
let initPromise: Promise<boolean> | null = null;
let worldDataSynced = false;
let pendingSync: { obstacles: WorldObstacle[]; pois: WorldPOI[]; center: number; playableRadius: number } | null = null;

function flushPendingSync(): void {
  if (!wasmExports || !pendingSync || worldDataSynced) return;
  const { obstacles, pois, center, playableRadius } = pendingSync;
  const buf = wasmExports.memory.buffer;
  const i32 = new Int32Array(buf);
  const f32 = new Float32Array(buf);

  wasmExports.setWorldParams(center, playableRadius);

  const obsCount = Math.min(obstacles.length, MAX_OBSTACLES);
  for (let i = 0; i < obsCount; i++) {
    const obs = obstacles[i];
    const base = (OBSTACLES_OFFSET + i * 20) >> 2;
    if (obs.kind === "cylinder") {
      i32[base] = 0;
      f32[base + 1] = obs.x;
      f32[base + 2] = obs.y;
      f32[base + 3] = obs.radius ?? 0.5;
      f32[base + 4] = 0;
    } else {
      i32[base] = 1;
      f32[base + 1] = obs.x;
      f32[base + 2] = obs.y;
      f32[base + 3] = obs.halfW ?? 0.5;
      f32[base + 4] = obs.halfD ?? 0.5;
    }
  }
  wasmExports.setObstacleCount(obsCount);

  const poiCount = Math.min(pois.length, MAX_POIS);
  for (let i = 0; i < poiCount; i++) {
    const poi = pois[i];
    const base = (POIS_OFFSET + i * 12) >> 2;
    f32[base] = poi.x;
    f32[base + 1] = poi.y;
    f32[base + 2] = poi.radius;
  }
  wasmExports.setPoiCount(poiCount);
  worldDataSynced = true;
}

export function initWasmEngine(): Promise<boolean> {
  if (wasmExports) return Promise.resolve(true);
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      if (typeof WebAssembly === "undefined") return false;
      let instance: WebAssembly.Instance;
      const response = await fetch(wasmUrl);
      if (typeof WebAssembly.instantiateStreaming === "function") {
        try {
          const result = await WebAssembly.instantiateStreaming(response.clone());
          instance = result.instance;
        } catch {
          const bytes = await response.arrayBuffer();
          const result = await WebAssembly.instantiate(bytes);
          instance = result.instance;
        }
      } else {
        const bytes = await response.arrayBuffer();
        const result = await WebAssembly.instantiate(bytes);
        instance = result.instance;
      }

      wasmExports = instance.exports as unknown as WasmExports;
      flushPendingSync();
      return true;
    } catch {
      return false;
    }
  })();

  return initPromise;
}

export function isWasmReady(): boolean {
  return wasmExports !== null;
}

export function syncWorldToWasm(
  obstacles: WorldObstacle[],
  pois: WorldPOI[],
  center: number,
  playableRadius: number
): void {
  pendingSync = { obstacles, pois, center, playableRadius };
  worldDataSynced = false;
  flushPendingSync();
}

export function checkCollisionWasm(x: number, y: number, entityRadius: number): boolean | null {
  if (!wasmExports || !worldDataSynced) return null;
  return wasmExports.checkCollision(x, y, entityRadius) === 1;
}

export function hasLineOfSightWasm(x1: number, y1: number, x2: number, y2: number): boolean | null {
  if (!wasmExports || !worldDataSynced) return null;
  return wasmExports.hasLineOfSight(x1, y1, x2, y2) === 1;
}

export function getTerrainHeightWasm(x: number, y: number): number | null {
  if (!wasmExports || !worldDataSynced) return null;
  return wasmExports.getTerrainHeight(x, y);
}

export function getRoadFactorWasm(x: number, y: number): number | null {
  if (!wasmExports || !worldDataSynced) return null;
  return wasmExports.getRoadFactor(x, y);
}

/**
 * Generates terrain vertex positions and linear RGB biome vertex colors in a single
 * WebAssembly call inside linear memory and returns typed Float32Array copies ready
 * for THREE.BufferAttribute.
 */
export function generateTerrainBatchWasm(
  size: number,
  segs: number
): { positions: Float32Array; colors: Float32Array } | null {
  if (!wasmExports || !worldDataSynced) return null;
  const vertCount = (segs + 1) * (segs + 1);
  if (vertCount > 16384) return null;

  wasmExports.generateTerrainBatch(size, segs);

  const buf = wasmExports.memory.buffer;
  const floatLen = vertCount * 3;
  const positions = new Float32Array(buf, TERRAIN_POS_OFFSET, floatLen).slice();
  const colors = new Float32Array(buf, TERRAIN_COL_OFFSET, floatLen).slice();
  return { positions, colors };
}

/**
 * Steps all active enemies in one contiguous WebAssembly batch call.
 * Returns null if WASM is not yet initialized so caller can use JS fallback.
 */
export function stepEnemiesWasm(
  enemies: Enemy[],
  playerX: number,
  playerY: number,
  aggroRange: number
): { enemies: Enemy[]; totalDamage: number; hitCount: number } | null {
  if (!wasmExports || !worldDataSynced) return null;

  const count = Math.min(enemies.length, MAX_ENEMIES);
  const buf = wasmExports.memory.buffer;
  const f32 = new Float32Array(buf);
  const i32 = new Int32Array(buf);

  for (let i = 0; i < count; i++) {
    const e = enemies[i];
    const base = (ENEMIES_OFFSET + i * 32) >> 2;
    f32[base] = e.x;
    f32[base + 1] = e.y;
    f32[base + 2] = e.speed;
    f32[base + 3] = e.damage;
    f32[base + 4] = e.health;
    i32[base + 5] = e.state === "ATTACKING" ? 2 : e.state === "CHASING" ? 1 : 0;
    i32[base + 6] = e.stateTimer;
    i32[base + 7] = e.isHitFlash ? 1 : 0;
  }

  const totalDamage = wasmExports.stepEnemies(count, playerX, playerY, aggroRange);
  let hitCount = 0;
  let anyChanged = false;

  const updated = enemies.map((e, i) => {
    if (i >= count || e.health <= 0) return e;
    const base = (ENEMIES_OFFSET + i * 32) >> 2;
    const nx = f32[base];
    const ny = f32[base + 1];
    const stateCode = i32[base + 5];
    const nextState: Enemy["state"] =
      stateCode === 2 ? "ATTACKING" : stateCode === 1 ? "CHASING" : "IDLE";
    const nextTimer = i32[base + 6];
    const flags = i32[base + 7];
    if ((flags & 2) !== 0) hitCount++;

    if (
      nx !== e.x ||
      ny !== e.y ||
      nextState !== e.state ||
      nextTimer !== e.stateTimer ||
      e.isHitFlash
    ) {
      anyChanged = true;
      return {
        ...e,
        x: nx,
        y: ny,
        state: nextState,
        stateTimer: nextTimer,
        isHitFlash: false,
      };
    }
    return e;
  });

  return {
    enemies: anyChanged ? updated : enemies,
    totalDamage,
    hitCount,
  };
}
