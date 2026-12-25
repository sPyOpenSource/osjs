import { Enemy, LevelConfig, PlayerState, Weapon } from "../types";
import { getTerrainHeight, hasLineOfSightOpenWorld } from "./openWorldGenerator";

export const MAX_PITCH = 0.55; // ~31.5 deg up/down

export function getAimEyeY(player: PlayerState, isOpenWorld: boolean): number {
  const ground = isOpenWorld ? getTerrainHeight(player.x, player.y) : 0;
  return ground + (isOpenWorld ? 0.62 : 0.5);
}

export function getEnemyAimY(enemy: Enemy, isOpenWorld: boolean): number {
  const ground = isOpenWorld ? getTerrainHeight(enemy.x, enemy.y) : 0;
  if (enemy.type === "DRONE") return ground + 0.48;
  if (enemy.type === "CYBER_DEMON") return ground + 0.42;
  return ground + 0.34;
}

/**
 * Finds the closest live enemy directly under the player's 3D crosshair (yaw + pitch),
 * respecting effective weapon range and WebAssembly line-of-sight cover in Open World.
 */
export function findTargetUnderCrosshair(
  player: PlayerState,
  enemies: Enemy[],
  weapon: Weapon,
  level: LevelConfig
): { enemy: Enemy; index: number; depth: number } | null {
  const det = player.planeX * player.dirY - player.dirX * player.planeY;
  if (Math.abs(det) < 1e-6) return null;
  const invDet = 1.0 / det;

  const isOpenWorld = !!level.isOpenWorld;
  const effectiveRange = isOpenWorld ? weapon.range + 6 : weapon.range;
  const playerEyeY = getAimEyeY(player, isOpenWorld);
  const aimSlopeY = Math.tan(player.pitch ?? 0);

  let bestEnemy: Enemy | null = null;
  let bestIndex = -1;
  let minDepth = Infinity;

  for (let i = 0; i < enemies.length; i++) {
    const enemy = enemies[i];
    if (enemy.health <= 0) continue;

    const dx = enemy.x - player.x;
    const dy = enemy.y - player.y;

    const transformX = invDet * (player.dirY * dx - player.dirX * dy);
    const transformY = invDet * (-player.planeY * dx + player.planeX * dy);

    if (transformY <= 0.1 || transformY >= effectiveRange) continue;

    // Slight distance-aware angular allowance so close-range silhouettes match crosshair
    const radiusBoost = (enemy.type === "CYBER_DEMON" ? 0.42 : 0.24) / Math.max(0.8, transformY);
    const horizAlign = Math.abs(transformX / transformY);
    if (horizAlign > weapon.accuracy + radiusBoost) continue;

    // Check vertical pitch alignment against enemy center height
    const enemyY = getEnemyAimY(enemy, isOpenWorld);
    const targetSlopeY = (enemyY - playerEyeY) / transformY;
    const vertMargin =
      Math.max(0.14, weapon.accuracy * 1.15) +
      (enemy.type === "CYBER_DEMON" ? 0.34 : 0.24) / Math.max(0.8, transformY);
    if (Math.abs(targetSlopeY - aimSlopeY) > vertMargin) continue;

    if (isOpenWorld && !hasLineOfSightOpenWorld(player.x, player.y, enemy.x, enemy.y)) {
      continue;
    }

    if (transformY < minDepth) {
      minDepth = transformY;
      bestEnemy = enemy;
      bestIndex = i;
    }
  }

  if (!bestEnemy || bestIndex === -1) return null;
  return { enemy: bestEnemy, index: bestIndex, depth: minDepth };
}
