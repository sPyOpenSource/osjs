export interface WarTroopCity {
  id: string;
  basePopulation: number;
}

export interface AttackerDeckCounts {
  barbarian: number;
  archer: number;
  giant: number;
  wall_breaker: number;
  hero: number;
  rage_spell: number;
  heal_spell: number;
}

export const TROOPS_PER_ATTACK_UNIT = 1000;
export const TROOPS_PER_DEFENDER_GUARD = 5000;

const PRESET_CITY_TROOPS: Record<string, number> = {
  chengdu: 35000,
  xuchang: 50000,
  rome: 38000,
  luoyang: 30000,
};

export function normalizeTroopCount(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/** A player may send any non-negative whole number no greater than the origin garrison. */
export function clampAttackingTroops(requested: number, available: number): number {
  return Math.min(normalizeTroopCount(requested), normalizeTroopCount(available));
}

export function createCityTroopLedger(cities: WarTroopCity[]): Record<string, number> {
  return Object.fromEntries(
    cities.map(city => [
      city.id,
      PRESET_CITY_TROOPS[city.id] ??
        Math.max(5000, Math.round((city.basePopulation * 0.16) / 1000) * 1000),
    ]),
  );
}

/**
 * One regular card represents up to 1,000 soldiers. Weighted largest-remainder
 * apportionment keeps every card count proportional while preserving the exact
 * number of deployable units. The commander and spells are separate from troops.
 */
export function createAttackerDeckCounts(
  attackingTroops: number,
  hasAttackingOfficer: boolean,
): AttackerDeckCounts {
  const troops = normalizeTroopCount(attackingTroops);
  const unitCount = Math.ceil(troops / TROOPS_PER_ATTACK_UNIT);
  const weights = [
    { id: 'barbarian' as const, weight: 0.4 },
    { id: 'archer' as const, weight: 0.3 },
    { id: 'giant' as const, weight: 0.2 },
    { id: 'wall_breaker' as const, weight: 0.1 },
  ];
  const allocations = weights.map(entry => {
    const exact = unitCount * entry.weight;
    return { ...entry, count: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });
  let unassigned = unitCount - allocations.reduce((sum, entry) => sum + entry.count, 0);
  const remainderOrder = [...allocations].sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; unassigned > 0; i += 1, unassigned -= 1) {
    remainderOrder[i % remainderOrder.length].count += 1;
  }
  const allocated = Object.fromEntries(allocations.map(entry => [entry.id, entry.count]));

  return {
    barbarian: allocated.barbarian ?? 0,
    archer: allocated.archer ?? 0,
    giant: allocated.giant ?? 0,
    wall_breaker: allocated.wall_breaker ?? 0,
    hero: troops > 0 && hasAttackingOfficer ? 1 : 0,
    rage_spell: troops > 0 ? Math.min(3, Math.max(1, Math.floor(troops / 15000))) : 0,
    heal_spell: troops >= 10000 ? 1 : 0,
  };
}

/** Each defending guard unit represents up to 5,000 soldiers from the target city. */
export function getDefenderGuardCount(defendingTroops: number): number {
  return Math.ceil(normalizeTroopCount(defendingTroops) / TROOPS_PER_DEFENDER_GUARD);
}

export const WAR_BASE_DISPATCH_COST = 120;
export const WAR_COST_PER_1000_TROOPS = 15;
export const WAR_DEFENSE_MOBILIZATION_BASE = 80;
export const WAR_DEFENSE_COST_PER_1000_TROOPS = 8;

export interface WarGoldCostInput {
  attackingTroops: number;
  defendingTroops?: number;
  isPlayerAttacker: boolean;
}

/**
 * Calculate the treasury gold cost for each war fought:
 * - Attacking expeditions pay base logistics + per-1,000 attacking troop provisions.
 * - Defensive battles pay a smaller mobilization upkeep scaled to defending garrison troops.
 */
export function calculateWarGoldCost({
  attackingTroops,
  defendingTroops = 0,
  isPlayerAttacker,
}: WarGoldCostInput): number {
  if (isPlayerAttacker) {
    const troops = normalizeTroopCount(attackingTroops);
    if (troops <= 0) return 0;
    return (
      WAR_BASE_DISPATCH_COST +
      Math.ceil(troops / TROOPS_PER_ATTACK_UNIT) * WAR_COST_PER_1000_TROOPS
    );
  }
  const garrison = normalizeTroopCount(defendingTroops);
  const engaged = garrison > 0 ? garrison : normalizeTroopCount(attackingTroops);
  if (engaged <= 0) return 0;
  return (
    WAR_DEFENSE_MOBILIZATION_BASE +
    Math.ceil(engaged / TROOPS_PER_ATTACK_UNIT) * WAR_DEFENSE_COST_PER_1000_TROOPS
  );
}
