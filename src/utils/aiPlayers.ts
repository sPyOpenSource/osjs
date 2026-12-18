import { Faction, Officer } from '../types';
import { DiplomacyState, getRelationScore, hasAlliance, hasTradePact } from './diplomacy';
import { NEARBY_CITY_RADIUS, getNearbyCitiesForOrigin } from './cityPolitics';
import { applySeasonalOfficerModifiers, getSeasonalTacticalPreview, SeasonId } from './seasons';
import { clampAttackingTroops } from './warTroops';

export interface AiCityNode {
  id: string;
  name: string;
  x: number;
  y: number;
  theater?: string;
  tier?: 'metropolis' | 'city';
  basePopulation: number;
}

export interface AiCityEconomy {
  prosperity: number;
  defense: number;
  grain: number;
  population: number;
}

export type AiWeatherId =
  | 'sunny'
  | 'rainy'
  | 'heavy_rain'
  | 'windy'
  | 'foggy'
  | 'dense_fog'
  | 'snow';

export type AiTurnPlan =
  | {
      action: 'attack';
      factionId: string;
      originCityId: string;
      targetCityId: string;
      defenderFactionId: string;
      attackingOfficer: Officer | null;
      defendingOfficer: Officer | null;
      dispatchTroops: number;
      estimatedWinChance: number;
      reason: string;
    }
  | {
      action: 'fortify';
      factionId: string;
      cityId: string;
      officer: Officer | null;
      defenseGain: number;
      troopGain: number;
      grainGain: number;
      reason: string;
    }
  | {
      action: 'none';
      factionId: string;
      reason: string;
    };

export interface AiVsAiBattleResult {
  attWins: boolean;
  successRate: number;
  nextOriginTroops: number;
  nextTargetTroops: number;
  nextTargetDefense: number;
}

const MIN_ATTACK_GARRISON = 4000;
const MIN_REAR_GUARD_RESERVE = 2500;
const MIN_SAFE_WIN_CHANCE = 38;
const MAX_GARRISON_CAP = 80000;

function scoreOfficerForRole(
  officer: Officer,
  role: 'attack' | 'defend',
  options: {
    cityName?: string;
    seasonId?: SeasonId;
    weatherId?: AiWeatherId;
  } = {},
): number {
  const effective = options.seasonId
    ? applySeasonalOfficerModifiers(officer, options.seasonId)
    : officer;
  const { leadership, force, intelligence } = effective.stats;

  if (role === 'defend') {
    let score = leadership * 0.45 + intelligence * 0.3 + force * 0.25;
    if (
      options.cityName &&
      (officer.homeCity === options.cityName || officer.origin?.includes(options.cityName))
    ) {
      score += 15;
    }
    return score;
  }

  let score = leadership * 0.4 + force * 0.35 + intelligence * 0.25;
  if (
    (options.weatherId === 'heavy_rain' ||
      options.weatherId === 'dense_fog' ||
      options.weatherId === 'foggy') &&
    intelligence >= 80
  ) {
    score += 12;
  }
  return score;
}

/**
 * Pick the tactically strongest commander for an AI faction, factoring in
 * seasonal modifiers, weather stratagems, and local garrison familiarity.
 */
export function selectAiCommander(
  officers: readonly Officer[],
  factionId: string,
  role: 'attack' | 'defend',
  options: {
    cityName?: string;
    seasonId?: SeasonId;
    weatherId?: AiWeatherId;
  } = {},
): Officer | null {
  if (!factionId || factionId === 'ronin') return null;
  const candidates = officers.filter(o => o.factionId === factionId);
  if (candidates.length === 0) return null;

  let best = candidates[0];
  let bestScore = scoreOfficerForRole(best, role, options);
  for (let i = 1; i < candidates.length; i++) {
    const score = scoreOfficerForRole(candidates[i], role, options);
    if (score > bestScore) {
      best = candidates[i];
      bestScore = score;
    }
  }
  return best;
}

/**
 * Compute how many troops an AI should commit to an expedition while leaving a
 * defensive rear guard in the staging city when possible.
 */
export function computeRecommendedExpeditionTroops({
  originTroops,
  targetTroops,
  targetDefense,
  isCounterAttack = false,
}: {
  originTroops: number;
  targetTroops: number;
  targetDefense: number;
  isCounterAttack?: boolean;
}): number {
  const available = Math.max(0, Math.floor(originTroops));
  if (available <= 0) return 0;

  const reserve =
    available > MIN_REAR_GUARD_RESERVE + 2000
      ? isCounterAttack
        ? 1500
        : MIN_REAR_GUARD_RESERVE
      : 0;
  const deployableCap = Math.max(0, available - reserve);
  if (deployableCap === 0) {
    return clampAttackingTroops(available, available);
  }

  const targetNeed = Math.round(
    Math.max(5000, targetTroops * 1.2 + Math.max(0, targetDefense - 40) * 90),
  );
  const desired = Math.max(Math.round(deployableCap * 0.6), targetNeed);
  return clampAttackingTroops(Math.min(deployableCap, desired), available);
}

function estimateBattleWinChance({
  attOfficer,
  defOfficer,
  defenderFactionId,
  dispatchTroops,
  targetTroops,
  targetDefense,
  seasonId,
  weatherId,
}: {
  attOfficer: Officer | null;
  defOfficer: Officer | null;
  defenderFactionId: string;
  dispatchTroops: number;
  targetTroops: number;
  targetDefense: number;
  seasonId?: SeasonId;
  weatherId?: AiWeatherId;
}): number {
  const attBase = attOfficer
    ? scoreOfficerForRole(attOfficer, 'attack', { seasonId, weatherId })
    : 60;
  const defBase = defOfficer
    ? scoreOfficerForRole(defOfficer, 'defend', { seasonId, weatherId })
    : defenderFactionId === 'ronin'
      ? 42
      : 60;

  const seasonPreview = seasonId ? getSeasonalTacticalPreview(seasonId, 1) : null;
  const seasonAttAdjust = seasonPreview
    ? seasonPreview.powerModifier + seasonPreview.siegeBonus - seasonPreview.defenseBonus
    : 0;

  const troopRatio = dispatchTroops / Math.max(1500, targetTroops);
  const ratioBonus = Math.max(-22, Math.min(24, (troopRatio - 1) * 20));

  const attEffective = Math.max(20, attBase + seasonAttAdjust + ratioBonus);
  const defEffective = Math.max(20, defBase * 0.68 + targetDefense * 0.42);
  const pct = Math.round((attEffective / Math.max(1, attEffective + defEffective)) * 100);
  return Math.max(8, Math.min(95, pct));
}

/**
 * Choose which AI faction acts next based on frontier troop readiness and turn
 * fairness (avoiding repeating the exact same faction consecutively when peers are ready).
 */
export function selectNextAiFaction({
  rivals,
  cities,
  cityOwnership,
  cityTroops,
  lastActedFactionId,
  rng = Math.random,
}: {
  rivals: readonly string[];
  cities: readonly AiCityNode[];
  cityOwnership: Record<string, string>;
  cityTroops: Record<string, number>;
  lastActedFactionId?: string | null;
  rng?: () => number;
}): string | null {
  if (rivals.length === 0) return null;
  if (rivals.length === 1) return rivals[0];

  const scored = rivals.map(factionId => {
    const owned = cities.filter(c => (cityOwnership[c.id] || 'ronin') === factionId);
    const maxGarrison = owned.reduce(
      (max, c) => Math.max(max, cityTroops[c.id] ?? 0),
      0,
    );
    const totalCities = owned.length;
    const repeatPenalty = lastActedFactionId === factionId ? -60 : 0;
    const score =
      Math.min(40, maxGarrison / 1000) +
      Math.min(20, totalCities * 4) +
      repeatPenalty +
      rng() * 14;
    return { factionId, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0].factionId;
}

/**
 * Plan the smartest strategic action for an AI faction (or AI Autoplay):
 * - Respects military alliances (never attacks allies) and avoids friendly trade partners
 * - Prefers nearby/border targets, hostile rivals, and weak neutral cities
 * - Evaluates troop ratios and refuses suicidal offensives
 * - Falls back to fortifying & mustering troops at its weakest border city when consolidating
 */
export function planAiTurn({
  factionId,
  cityOwnership,
  cities,
  cityStats,
  cityTroops,
  officers,
  diplomacyState,
  seasonId,
  weatherId,
  protectedFactionIds = [],
  rng = Math.random,
}: {
  factionId: string;
  cityOwnership: Record<string, string>;
  cities: readonly AiCityNode[];
  cityStats: Record<string, AiCityEconomy>;
  cityTroops: Record<string, number>;
  officers: readonly Officer[];
  diplomacyState?: DiplomacyState;
  seasonId?: SeasonId;
  weatherId?: AiWeatherId;
  protectedFactionIds?: readonly string[];
  rng?: () => number;
}): AiTurnPlan {
  const owned = cities.filter(c => (cityOwnership[c.id] || 'ronin') === factionId);
  if (owned.length === 0) {
    return { action: 'none', factionId, reason: 'no_cities' };
  }

  const protectedSet = new Set(protectedFactionIds);
  const attOfficer = selectAiCommander(officers, factionId, 'attack', {
    seasonId,
    weatherId,
  });

  const nonOwned = cities.filter(c => (cityOwnership[c.id] || 'ronin') !== factionId);
  if (nonOwned.length === 0) {
    return { action: 'none', factionId, reason: 'all_conquered' };
  }

  let bestCandidate: {
    origin: AiCityNode;
    target: AiCityNode;
    defenderFactionId: string;
    defOfficer: Officer | null;
    dispatchTroops: number;
    winChance: number;
    score: number;
  } | null = null;

  for (const origin of owned) {
    const originTroops = cityTroops[origin.id] ?? 0;
    if (originTroops < MIN_ATTACK_GARRISON) continue;

    const nearbyIds = new Set(getNearbyCitiesForOrigin(origin.id, [...cities]).map(c => c.id));

    for (const target of nonOwned) {
      const defenderFactionId = cityOwnership[target.id] || 'ronin';
      if (protectedSet.has(defenderFactionId)) continue;

      // Never betray active military allies
      if (
        diplomacyState &&
        defenderFactionId !== 'ronin' &&
        hasAlliance(diplomacyState, factionId, defenderFactionId)
      ) {
        continue;
      }

      const dist = Math.hypot(origin.x - target.x, origin.y - target.y);
      const isNeighbor = nearbyIds.has(target.id) || dist <= NEARBY_CITY_RADIUS * 1.4;
      const targetTroops = cityTroops[target.id] ?? 5000;
      const targetDefense = cityStats[target.id]?.defense ?? 70;
      const defOfficer = selectAiCommander(officers, defenderFactionId, 'defend', {
        cityName: target.name,
        seasonId,
        weatherId,
      });

      const dispatchTroops = computeRecommendedExpeditionTroops({
        originTroops,
        targetTroops,
        targetDefense,
      });
      if (dispatchTroops <= 0) continue;

      const winChance = estimateBattleWinChance({
        attOfficer,
        defOfficer,
        defenderFactionId,
        dispatchTroops,
        targetTroops,
        targetDefense,
        seasonId,
        weatherId,
      });
      if (winChance < MIN_SAFE_WIN_CHANCE) continue;

      let diplomaticBonus = 0;
      if (defenderFactionId === 'ronin') {
        diplomaticBonus = 18;
      } else if (diplomacyState) {
        const rel = getRelationScore(diplomacyState, factionId, defenderFactionId);
        if (rel <= -45) diplomaticBonus += 20;
        else if (rel <= -15) diplomaticBonus += 10;
        else if (rel >= 30) diplomaticBonus -= 26;

        if (hasTradePact(diplomacyState, factionId, defenderFactionId)) {
          diplomaticBonus -= 28;
        }
      }

      const neighborBonus = isNeighbor ? 22 : -Math.max(0, (dist - NEARBY_CITY_RADIUS) * 1.8);
      const strategicValue = target.tier === 'metropolis' && winChance >= 52 ? 6 : 0;
      const vulnerabilityBonus = targetDefense < 65 ? 8 : 0;
      const garrisonResistancePenalty = targetTroops / 1500;

      const score =
        winChance * 0.9 +
        neighborBonus +
        diplomaticBonus +
        strategicValue +
        vulnerabilityBonus -
        garrisonResistancePenalty -
        dist * 0.8 +
        rng() * 4;

      if (!bestCandidate || score > bestCandidate.score) {
        bestCandidate = {
          origin,
          target,
          defenderFactionId,
          defOfficer,
          dispatchTroops,
          winChance,
          score,
        };
      }
    }
  }

  if (bestCandidate && bestCandidate.score > 10) {
    return {
      action: 'attack',
      factionId,
      originCityId: bestCandidate.origin.id,
      targetCityId: bestCandidate.target.id,
      defenderFactionId: bestCandidate.defenderFactionId,
      attackingOfficer: attOfficer,
      defendingOfficer: bestCandidate.defOfficer,
      dispatchTroops: bestCandidate.dispatchTroops,
      estimatedWinChance: bestCandidate.winChance,
      reason:
        bestCandidate.defenderFactionId === 'ronin'
          ? 'expand_frontier'
          : 'strategic_offensive',
    };
  }

  // No favorable offensive target: fortify & muster troops at weakest/most threatened city
  const weakestOwned = [...owned].sort((a, b) => {
    const scoreCity = (c: AiCityNode) =>
      (cityTroops[c.id] ?? 0) / 1000 + (cityStats[c.id]?.defense ?? 70) * 0.5;
    return scoreCity(a) - scoreCity(b);
  })[0];

  const currentTroops = cityTroops[weakestOwned.id] ?? 0;
  const troopGain = currentTroops < MAX_GARRISON_CAP ? Math.min(2500, MAX_GARRISON_CAP - currentTroops) : 0;
  const defOfficer = selectAiCommander(officers, factionId, 'defend', {
    cityName: weakestOwned.name,
    seasonId,
    weatherId,
  });

  return {
    action: 'fortify',
    factionId,
    cityId: weakestOwned.id,
    officer: defOfficer ?? attOfficer,
    defenseGain: 6,
    troopGain,
    grainGain: 180,
    reason: 'consolidate_garrison',
  };
}

/**
 * Resolve an AI-vs-AI battle using commander stats, committed vs defending troops,
 * city defenses, and seasonal/weather modifiers, returning realistic troop casualties.
 */
export function resolveAiVsAiBattle({
  attOfficer,
  defOfficer,
  defenderFactionId,
  originTroops,
  dispatchTroops,
  targetTroops,
  targetDefense,
  seasonId,
  weatherId,
  rng = Math.random,
}: {
  attOfficer: Officer | null;
  defOfficer: Officer | null;
  defenderFactionId: string;
  originTroops: number;
  dispatchTroops: number;
  targetTroops: number;
  targetDefense: number;
  seasonId?: SeasonId;
  weatherId?: AiWeatherId;
  rng?: () => number;
}): AiVsAiBattleResult {
  const successRate = estimateBattleWinChance({
    attOfficer,
    defOfficer,
    defenderFactionId,
    dispatchTroops,
    targetTroops,
    targetDefense,
    seasonId,
    weatherId,
  });

  const roll = rng() * 100;
  const attWins = roll <= successRate;

  const committed = Math.max(0, Math.min(originTroops, dispatchTroops));
  const rearGuard = Math.max(0, originTroops - committed);

  if (attWins) {
    const survivingAttackerForce = Math.max(
      2000,
      Math.round(committed * (0.65 + (successRate / 100) * 0.2)),
    );
    return {
      attWins: true,
      successRate,
      nextOriginTroops: Math.max(1500, rearGuard + Math.round(survivingAttackerForce * 0.3)),
      nextTargetTroops: Math.max(3000, Math.round(survivingAttackerForce * 0.7)),
      nextTargetDefense: Math.max(25, targetDefense - 8),
    };
  }

  const survivingAttackerReturn = Math.round(committed * 0.52);
  const survivingDefenders = Math.max(
    2000,
    Math.round(targetTroops * 0.76),
  );
  return {
    attWins: false,
    successRate,
    nextOriginTroops: rearGuard + survivingAttackerReturn,
    nextTargetTroops: survivingDefenders,
    nextTargetDefense: Math.min(100, targetDefense + 3),
  };
}

export function formatAiFactionLabel(factions: readonly Faction[], factionId: string): string {
  if (factionId === 'ronin') return '在野义军';
  return factions.find(f => f.id === factionId)?.name || factionId;
}
