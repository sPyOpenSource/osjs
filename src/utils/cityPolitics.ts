import { Faction, Officer } from '../types';
import { resolveOfficerCityName } from './officerCity';

export interface CityControllerActionState {
  controllerId: string;
  activePlayerFactionId: string;
  bannerFactionId: string;
  isOwnCity: boolean;
  isUnowned: boolean;
  isEnemyCity: boolean;
  isLeader: boolean;
  ownFactionCityCount: number;
  isNeighborOfOwnFaction: boolean;
  cityHeadOfficerId: string | null;
  hasFactionHead: boolean;
  canClaim: boolean;
  canCoup: boolean;
  canDissolve: boolean;
}

/**
 * Determine whether the player's active faction controls the currently selected city.
 * Accepts either city id or display name for `currentCity`.
 */
export function doesFactionControlCity({
  cityOwnership,
  cities,
  currentCity,
  playerFactionId,
}: {
  cityOwnership: Record<string, string>;
  cities: { id: string; name?: string }[];
  currentCity: string;
  playerFactionId?: string;
}): boolean {
  if (!playerFactionId || playerFactionId === 'ronin' || !currentCity) {
    return false;
  }
  const matchedCity = cities.find(c => c.id === currentCity || c.name === currentCity);
  if (!matchedCity) {
    return false;
  }
  return (cityOwnership[matchedCity.id] || 'ronin') === playerFactionId;
}

/**
 * Determine whether a faction controls at least one city on the map.
 */
export function doesFactionControlAnyCity({
  cityOwnership,
  cities,
  playerFactionId,
}: {
  cityOwnership: Record<string, string>;
  cities: { id: string }[];
  playerFactionId?: string;
}): boolean {
  if (!playerFactionId || playerFactionId === 'ronin') {
    return false;
  }
  return cities.some(city => (cityOwnership[city.id] || 'ronin') === playerFactionId);
}

/**
 * Resolve the best starting city name when switching scenario or protagonist:
 * prefer the protagonist's home city if their faction holds it, otherwise
 * pick the first city held by their faction in the active scenario, falling
 * back to their home city name or default fallback.
 */
export function resolveStarterCityName({
  cities,
  cityOwnership,
  playerFactionId,
  preferredCityName,
  fallbackCityName = '成都',
}: {
  cities: { id: string; name: string }[];
  cityOwnership: Record<string, string>;
  playerFactionId?: string;
  preferredCityName?: string;
  fallbackCityName?: string;
}): string {
  const cleanPreferred = preferredCityName?.trim();
  if (playerFactionId && playerFactionId !== 'ronin') {
    if (cleanPreferred) {
      const preferredCity = cities.find(c => c.name === cleanPreferred || c.id === cleanPreferred);
      if (preferredCity && (cityOwnership[preferredCity.id] || 'ronin') === playerFactionId) {
        return preferredCity.name;
      }
    }
    const firstOwnedCity = cities.find(c => (cityOwnership[c.id] || 'ronin') === playerFactionId);
    if (firstOwnedCity) {
      return firstOwnedCity.name;
    }
  }
  if (cleanPreferred) {
    const matched = cities.find(c => c.name === cleanPreferred || c.id === cleanPreferred);
    return matched ? matched.name : cleanPreferred;
  }
  return fallbackCityName;
}

const RULER_HONORIFIC_RE = /(大帝|一世|二世|女王|单于)$/;

/**
 * Determine whether an officer is the reigning leader of a non-ronin faction.
 */
export function isOfficerFactionLeader(
  officer: Pick<Officer, 'name' | 'factionId'> | undefined,
  faction: Pick<Faction, 'id' | 'ruler'> | undefined,
): boolean {
  if (!officer || !faction || faction.id === 'ronin') return false;
  if (officer.factionId !== faction.id) return false;
  if (officer.name === faction.ruler) return true;

  const officerBase = officer.name.replace(RULER_HONORIFIC_RE, '');
  const rulerBase = faction.ruler.replace(RULER_HONORIFIC_RE, '');
  return officerBase.length >= 2 && officerBase === rulerBase;
}

export const NEARBY_CITY_RADIUS = 12;
export const MIN_NEARBY_CITIES = 3;

export function getNearbyCitiesForOrigin<T extends { id: string; x: number; y: number }>(
  originId: string,
  cities: T[],
): T[] {
  if (!originId) return [];
  const origin = cities.find(c => c.id === originId);
  if (!origin) return [];
  const ranked = cities
    .filter(c => c.id !== originId)
    .map(c => ({ city: c, dist: Math.hypot(c.x - origin.x, c.y - origin.y) }))
    .sort((a, b) => a.dist - b.dist);
  const withinRadius = ranked.filter(item => item.dist <= NEARBY_CITY_RADIUS);
  const selected = withinRadius.length >= MIN_NEARBY_CITIES
    ? withinRadius
    : ranked.slice(0, MIN_NEARBY_CITIES);
  return selected.map(item => item.city);
}

/**
 * Determine whether `cityId` is a neighbor of at least one city controlled by `factionId`.
 * When `factionId` holds no cities yet, any unowned city may serve as a starting base.
 */
export function isCityNeighborOfFaction({
  cityId,
  cityOwnership,
  cities,
  factionId,
}: {
  cityId: string;
  cityOwnership: Record<string, string>;
  cities: { id: string; x?: number; y?: number }[];
  factionId?: string;
}): boolean {
  if (!factionId || factionId === 'ronin') return false;
  const ownedCities = cities.filter(c => (cityOwnership[c.id] || 'ronin') === factionId);
  if (ownedCities.length === 0) return true;
  if (ownedCities.some(c => c.id === cityId)) return true;

  const coordCities = cities.filter(
    (c): c is { id: string; x: number; y: number } =>
      typeof c.x === 'number' && typeof c.y === 'number',
  );
  if (coordCities.length !== cities.length) return true;

  return ownedCities.some(owned =>
    getNearbyCitiesForOrigin(owned.id, coordCities).some(nearby => nearby.id === cityId),
  );
}

export interface CityControllerContext {
  cityId: string;
  cityOwnership: Record<string, string>;
  cities: { id: string; x?: number; y?: number }[];
  factions: Faction[];
  officers: Officer[];
  cityHeads?: Record<string, string>;
  protagonistId?: string;
  playerFactionId?: string;
  playerFactions?: string[];
  dissolvedFactionIds?: Iterable<string>;
}

/**
 * Determine whether `cityId` currently has at least one appointed head (太守)
 * belonging to `factionId`.
 */
export function hasFactionCityHead({
  cityId,
  cityHeads,
  officers,
  factionId,
}: {
  cityId: string;
  cityHeads?: Record<string, string>;
  officers: Officer[];
  factionId?: string;
}): boolean {
  if (!cityId || !factionId || factionId === 'ronin' || !cityHeads) {
    return false;
  }
  const headOfficerId = cityHeads[cityId];
  if (!headOfficerId) return false;
  return officers.some(o => o.id === headOfficerId && o.factionId === factionId);
}

/**
 * Appoint or clear the head (太守) of a city.
 * When `factionId` is supplied, only officers belonging to that faction may be appointed.
 * Each officer may serve as head of at most one city at a time.
 */
export function assignCityHead(
  cityHeads: Record<string, string>,
  cityId: string,
  officerId: string,
  officers: Officer[],
  factionId?: string,
): { ok: boolean; nextCityHeads: Record<string, string>; movedFromCityId?: string } {
  if (!cityId) {
    return { ok: false, nextCityHeads: cityHeads };
  }
  const nextCityHeads: Record<string, string> = { ...cityHeads };
  if (!officerId) {
    delete nextCityHeads[cityId];
    return { ok: true, nextCityHeads };
  }
  const officer = officers.find(o => o.id === officerId);
  if (!officer || (factionId && factionId !== 'ronin' && officer.factionId !== factionId)) {
    return { ok: false, nextCityHeads: cityHeads };
  }
  let movedFromCityId: string | undefined;
  for (const [existingCityId, existingOfficerId] of Object.entries(nextCityHeads)) {
    if (existingOfficerId === officerId && existingCityId !== cityId) {
      delete nextCityHeads[existingCityId];
      movedFromCityId = existingCityId;
    }
  }
  nextCityHeads[cityId] = officerId;
  return { ok: true, nextCityHeads, movedFromCityId };
}

export const FOUNDABLE_FACTION_PALETTE: ReadonlyArray<{
  id: string;
  label: string;
  color: string;
}> = [
  { id: 'jade', label: '青玉', color: '#2dd4bf' },
  { id: 'amber', label: '赤金', color: '#f59e0b' },
  { id: 'violet', label: '玄紫', color: '#a78bfa' },
  { id: 'coral', label: '朱绯', color: '#fb7185' },
  { id: 'sky', label: '苍穹', color: '#38bdf8' },
  { id: 'lime', label: '苍翠', color: '#84cc16' },
];

export interface FoundFactionInput {
  founder: Officer;
  factionName: string;
  crest?: string;
  color?: string;
  description?: string;
  existingFactions: Faction[];
  officers: Officer[];
}

export interface FoundFactionResult {
  ok: boolean;
  error?: string;
  faction?: Faction;
  nextFactions?: Faction[];
  nextOfficers?: Officer[];
}

/**
 * Allow a non-political (`ronin`) officer to found a brand-new faction.
 * Inserts the new faction immediately before `'ronin'` so callers assuming
 * `'ronin'` sits at the end of the faction array continue to work cleanly.
 */
export function foundNewFaction({
  founder,
  factionName,
  crest,
  color,
  description,
  existingFactions,
  officers,
}: FoundFactionInput): FoundFactionResult {
  if (founder.factionId !== 'ronin') {
    return { ok: false, error: '仅在野（无所属）人物可自立新势力。' };
  }
  const trimmedName = factionName.trim();
  if (!trimmedName) {
    return { ok: false, error: '请输入新势力名称。' };
  }
  if (trimmedName.length > 16) {
    return { ok: false, error: '势力名称不可超过 16 个字符。' };
  }
  const duplicate = existingFactions.some(
    f => f.name.trim().toLowerCase() === trimmedName.toLowerCase(),
  );
  if (duplicate) {
    return { ok: false, error: `「${trimmedName}」已存在，请更换名称。` };
  }

  let index = 1;
  while (existingFactions.some(f => f.id === `custom_${index}`)) {
    index += 1;
  }
  const newId = `custom_${index}`;
  const chosenColor = color?.trim() || FOUNDABLE_FACTION_PALETTE[0].color;
  const chosenCrest = crest?.trim().slice(0, 2) || trimmedName.slice(0, 1);

  const faction: Faction = {
    id: newId,
    name: trimmedName,
    ruler: founder.name,
    color: chosenColor,
    crest: chosenCrest,
    description: description?.trim() || `由 ${founder.name} 在野自立的新兴势力。`,
  };

  const roninIdx = existingFactions.findIndex(f => f.id === 'ronin');
  const nextFactions =
    roninIdx >= 0
      ? [
          ...existingFactions.slice(0, roninIdx),
          faction,
          ...existingFactions.slice(roninIdx),
        ]
      : [...existingFactions, faction];

  const nextOfficers = officers.map(officer =>
    officer.id === founder.id ? { ...officer, factionId: newId } : officer,
  );

  return {
    ok: true,
    faction,
    nextFactions,
    nextOfficers,
  };
}

/**
 * Release a city from `factionId` (back to unowned `ronin`) when it no longer has
 * an appointed head (太守) belonging to `factionId`.
 */
export function releaseCityIfHeadless({
  cityOwnership,
  cityId,
  cityHeads,
  officers,
  factionId,
}: {
  cityOwnership: Record<string, string>;
  cityId: string;
  cityHeads?: Record<string, string>;
  officers: Officer[];
  factionId?: string;
}): { released: boolean; nextOwnership: Record<string, string> } {
  if (!cityId || !factionId || factionId === 'ronin') {
    return { released: false, nextOwnership: cityOwnership };
  }
  const owner = cityOwnership[cityId] || 'ronin';
  if (owner !== factionId) {
    return { released: false, nextOwnership: cityOwnership };
  }
  if (hasFactionCityHead({ cityId, cityHeads, officers, factionId })) {
    return { released: false, nextOwnership: cityOwnership };
  }
  return {
    released: true,
    nextOwnership: {
      ...cityOwnership,
      [cityId]: 'ronin',
    },
  };
}

/**
 * Assign a default head (太守) for each city at scenario start:
 * - Each officer serves as head of at most one city.
 * - Pass 1 matches unassigned officers from the city's owner whose home/origin matches the city.
 * - Pass 2 fills remaining faction-owned (`owner !== 'ronin'`) cities with the highest-ranked
 *   unassigned officer from that faction (faction leaders prioritized).
 * - Larger cities (`basePopulation`) receive priority picks when a faction has fewer officers than cities.
 */
export function createDefaultCityHeads({
  cities,
  cityOwnership,
  officers,
  factions,
}: {
  cities: { id: string; name: string; basePopulation?: number }[];
  cityOwnership: Record<string, string>;
  officers: Officer[];
  factions: Faction[];
}): Record<string, string> {
  const result: Record<string, string> = {};
  const assignedOfficerIds = new Set<string>();
  const factionById = new Map(factions.map(f => [f.id, f]));

  const scoreOfficer = (o: Officer, ownerId: string): number => {
    const faction = factionById.get(ownerId);
    const rulerBonus = isOfficerFactionLeader(o, faction) ? 1000 : 0;
    return rulerBonus + o.stats.leadership + o.stats.politics;
  };

  const sortedCities = [...cities].sort(
    (a, b) => (b.basePopulation ?? 0) - (a.basePopulation ?? 0),
  );

  for (const city of sortedCities) {
    const ownerId = cityOwnership[city.id] || 'ronin';
    const matching = officers
      .filter(
        o =>
          !assignedOfficerIds.has(o.id) &&
          o.factionId === ownerId &&
          resolveOfficerCityName(o) === city.name,
      )
      .sort((a, b) => scoreOfficer(b, ownerId) - scoreOfficer(a, ownerId));
    if (matching[0]) {
      result[city.id] = matching[0].id;
      assignedOfficerIds.add(matching[0].id);
    }
  }

  for (const city of sortedCities) {
    if (result[city.id]) continue;
    const ownerId = cityOwnership[city.id] || 'ronin';
    if (ownerId === 'ronin') continue;
    const candidates = officers
      .filter(o => !assignedOfficerIds.has(o.id) && o.factionId === ownerId)
      .sort((a, b) => scoreOfficer(b, ownerId) - scoreOfficer(a, ownerId));
    if (candidates[0]) {
      result[city.id] = candidates[0].id;
      assignedOfficerIds.add(candidates[0].id);
    }
  }

  return result;
}

/**
 * Compute permitted political actions for the selected city's controller control:
 * - Unowned city (`ronin`) -> can claim
 * - City belonging to another faction -> can coup
 * - Player is the faction leader with active territory -> can dissolve faction
 */
export function getCityControllerActionState({
  cityId,
  cityOwnership,
  cities,
  factions,
  officers,
  cityHeads,
  protagonistId,
  playerFactionId,
  playerFactions,
  dissolvedFactionIds,
}: CityControllerContext): CityControllerActionState {
  const controllerId = cityOwnership[cityId] || 'ronin';
  const protagonist = protagonistId
    ? officers.find(o => o.id === protagonistId)
    : undefined;

  const rawFactionId =
    protagonist?.factionId ??
    playerFactionId ??
    playerFactions?.[0] ??
    'ronin';

  const dissolvedSet = new Set(dissolvedFactionIds ?? []);
  const activePlayerFactionId =
    rawFactionId !== 'ronin' && !dissolvedSet.has(rawFactionId)
      ? rawFactionId
      : 'ronin';

  const bannerFactionId =
    rawFactionId !== 'ronin'
      ? rawFactionId
      : playerFactions?.find(fid => fid !== 'ronin') ??
        factions.find(f => f.id !== 'ronin')?.id ??
        'shu';

  const activeFaction = factions.find(f => f.id === activePlayerFactionId);
  const ownFactionCityCount =
    activePlayerFactionId === 'ronin'
      ? 0
      : cities.filter(c => (cityOwnership[c.id] || 'ronin') === activePlayerFactionId).length;

  const isUnowned = controllerId === 'ronin';
  const isOwnCity = activePlayerFactionId !== 'ronin' && controllerId === activePlayerFactionId;
  const isEnemyCity = !isUnowned && !isOwnCity;
  const isLeader = isOfficerFactionLeader(protagonist, activeFaction);
  const effectiveClaimFactionId =
    activePlayerFactionId !== 'ronin' ? activePlayerFactionId : bannerFactionId;
  const isNeighborOfOwnFaction = isCityNeighborOfFaction({
    cityId,
    cityOwnership,
    cities,
    factionId: effectiveClaimFactionId,
  });
  const rawHeadId = cityHeads?.[cityId];
  const validHeadOfficer = rawHeadId
    ? officers.find(o => o.id === rawHeadId)
    : undefined;
  const hasFactionHead = hasFactionCityHead({
    cityId,
    cityHeads,
    officers,
    factionId: effectiveClaimFactionId,
  });

  return {
    controllerId,
    activePlayerFactionId,
    bannerFactionId,
    isOwnCity,
    isUnowned,
    isEnemyCity,
    isLeader,
    ownFactionCityCount,
    isNeighborOfOwnFaction,
    cityHeadOfficerId: validHeadOfficer?.id ?? null,
    hasFactionHead,
    canClaim: isUnowned && bannerFactionId !== 'ronin',
    canCoup: isEnemyCity && bannerFactionId !== 'ronin',
    canDissolve: isLeader && ownFactionCityCount > 0,
  };
}

/**
 * Claim an unowned (`ronin`) city under the player's banner faction.
 * Requires at least one officer from the claiming faction to be appointed as city head (太守).
 */
export function applyClaimCity(
  cityOwnership: Record<string, string>,
  cityId: string,
  bannerFactionId: string,
  options?: {
    cityHeads?: Record<string, string>;
    officers?: Officer[];
  },
): {
  ok: boolean;
  nextOwnership: Record<string, string>;
  reason?: 'not_unowned' | 'invalid_faction' | 'missing_faction_head';
} {
  const current = cityOwnership[cityId] || 'ronin';
  if (current !== 'ronin') {
    return { ok: false, nextOwnership: cityOwnership, reason: 'not_unowned' };
  }
  if (!bannerFactionId || bannerFactionId === 'ronin') {
    return { ok: false, nextOwnership: cityOwnership, reason: 'invalid_faction' };
  }
  if (
    !hasFactionCityHead({
      cityId,
      cityHeads: options?.cityHeads,
      officers: options?.officers ?? [],
      factionId: bannerFactionId,
    })
  ) {
    return { ok: false, nextOwnership: cityOwnership, reason: 'missing_faction_head' };
  }
  return {
    ok: true,
    nextOwnership: {
      ...cityOwnership,
      [cityId]: bannerFactionId,
    },
  };
}

/**
 * Stage a coup to overthrow another faction's control of a city and transfer it
 * to the player's banner faction.
 */
export function applyCoupCity(
  cityOwnership: Record<string, string>,
  cityId: string,
  activePlayerFactionId: string,
  bannerFactionId: string,
): { ok: boolean; previousControllerId: string; nextOwnership: Record<string, string> } {
  const current = cityOwnership[cityId] || 'ronin';
  if (
    current === 'ronin' ||
    current === activePlayerFactionId ||
    !bannerFactionId ||
    bannerFactionId === 'ronin' ||
    current === bannerFactionId
  ) {
    return { ok: false, previousControllerId: current, nextOwnership: cityOwnership };
  }
  return {
    ok: true,
    previousControllerId: current,
    nextOwnership: {
      ...cityOwnership,
      [cityId]: bannerFactionId,
    },
  };
}

/**
 * Dissolve a leader's faction, releasing every city it holds back to unowned (`ronin`).
 */
export function applyDissolveFaction(
  cityOwnership: Record<string, string>,
  cities: { id: string }[],
  factionId: string,
): { ok: boolean; releasedCityIds: string[]; nextOwnership: Record<string, string> } {
  if (!factionId || factionId === 'ronin') {
    return { ok: false, releasedCityIds: [], nextOwnership: cityOwnership };
  }
  const releasedCityIds: string[] = [];
  const nextOwnership: Record<string, string> = { ...cityOwnership };
  for (const city of cities) {
    if ((nextOwnership[city.id] || 'ronin') === factionId) {
      nextOwnership[city.id] = 'ronin';
      releasedCityIds.push(city.id);
    }
  }
  if (releasedCityIds.length === 0) {
    return { ok: false, releasedCityIds: [], nextOwnership: cityOwnership };
  }
  return {
    ok: true,
    releasedCityIds,
    nextOwnership,
  };
}

export interface CoupChallenge {
  nonce: number;
  cityId: string;
  cityName: string;
  attackerFactionId: string;
  attackerFactionName: string;
  defenderFactionId: string;
  defenderFactionName: string;
  attackerOfficerId: string;
  defenderOfficerId: string;
}

export interface CoupResolution {
  nonce: number;
  cityId: string;
  cityName: string;
  winnerSide: 'left' | 'right' | 'draw';
  winnerFactionId: string;
  attackerFactionId: string;
  defenderFactionId: string;
  winnerOfficerName: string;
  loserOfficerName: string;
}

/**
 * Pick the challenger (player side) and city defender champion for a coup duel.
 */
export function selectCoupDuelists({
  officers,
  cityName,
  attackerFactionId,
  defenderFactionId,
  protagonistId,
}: {
  officers: Officer[];
  cityName: string;
  attackerFactionId: string;
  defenderFactionId: string;
  protagonistId?: string;
}): { attackerOfficer: Officer | undefined; defenderOfficer: Officer | undefined } {
  const protagonist = protagonistId
    ? officers.find(o => o.id === protagonistId)
    : undefined;

  const attackerPool = officers
    .filter(o => o.factionId === attackerFactionId)
    .sort((a, b) => b.stats.force - a.stats.force);

  const attackerOfficer =
    (protagonist && protagonist.factionId === attackerFactionId ? protagonist : undefined) ??
    attackerPool[0] ??
    protagonist ??
    officers[0];

  const defenderPool = officers
    .filter(o => o.factionId === defenderFactionId && o.id !== attackerOfficer?.id)
    .sort((a, b) => {
      const aStationed =
        a.homeCity === cityName || (a.origin && a.origin.includes(cityName)) ? 1 : 0;
      const bStationed =
        b.homeCity === cityName || (b.origin && b.origin.includes(cityName)) ? 1 : 0;
      if (aStationed !== bStationed) return bStationed - aStationed;
      return b.stats.force - a.stats.force;
    });

  const defenderOfficer =
    defenderPool[0] ??
    officers.find(
      o => o.id !== attackerOfficer?.id && o.factionId !== attackerFactionId,
    ) ??
    officers.find(o => o.id !== attackerOfficer?.id) ??
    attackerOfficer;

  return { attackerOfficer, defenderOfficer };
}

/**
 * Resolve city ownership from the outcome of a coup Duel Arena match:
 * - Left (challenger) wins -> challenger's faction takes the city
 * - Right (defender) wins or draw -> defender keeps the city
 */
export function resolveCoupOutcome(
  challenge: CoupChallenge,
  winnerSide: 'left' | 'right' | 'draw',
  winnerOfficerName: string,
  loserOfficerName: string,
): CoupResolution {
  const winnerFactionId =
    winnerSide === 'left'
      ? challenge.attackerFactionId
      : challenge.defenderFactionId;

  return {
    nonce: challenge.nonce,
    cityId: challenge.cityId,
    cityName: challenge.cityName,
    winnerSide,
    winnerFactionId,
    attackerFactionId: challenge.attackerFactionId,
    defenderFactionId: challenge.defenderFactionId,
    winnerOfficerName,
    loserOfficerName,
  };
}

/**
 * Assign ownership of a contested city after a WarMode battle:
 * whichever faction wins (attacker or defender) holds the city.
 */
export function resolveWarBattleOwnership(
  cityOwnership: Record<string, string>,
  targetCityId: string,
  winner: 'attacker' | 'defender',
  attackerFactionId: string,
  defenderFactionId: string,
): { winnerFactionId: string; nextOwnership: Record<string, string> } {
  const winnerFactionId =
    winner === 'attacker' ? attackerFactionId : defenderFactionId;
  return {
    winnerFactionId,
    nextOwnership: {
      ...cityOwnership,
      [targetCityId]: winnerFactionId,
    },
  };
}

export interface WarSiegeOutcomeInput {
  destructionPct: number;
  townHallDestroyed: boolean;
  remainingTroopCards: number;
  activeTroopsCount: number;
  inFlightAttackerProjectiles: number;
  timeRemaining: number;
  manualSettle?: boolean;
}

export interface WarSiegeOutcomeResult {
  finished: boolean;
  winner: 'attacker' | 'defender' | null;
  reason: 'ongoing' | 'total_destruction' | 'town_hall_captured' | 'repelled' | 'timeout' | 'army_wiped';
}

/**
 * Evaluate win/lose state for a WarMode city siege:
 * - 100% destruction -> immediate attacker victory
 * - When battle ends (manual settle, timer expires, or army wiped with no in-flight attacker projectiles):
 *   - Attacker wins ONLY if the Town Hall (主城大本营) was destroyed (or 100% destroyed)
 *   - Otherwise (even with >= 50% outer building destruction), defender holds the city
 */
export function evaluateWarSiegeOutcome({
  destructionPct,
  townHallDestroyed,
  remainingTroopCards,
  activeTroopsCount,
  inFlightAttackerProjectiles,
  timeRemaining,
  manualSettle = false,
}: WarSiegeOutcomeInput): WarSiegeOutcomeResult {
  if (destructionPct >= 100) {
    return { finished: true, winner: 'attacker', reason: 'total_destruction' };
  }
  if (manualSettle) {
    return {
      finished: true,
      winner: townHallDestroyed ? 'attacker' : 'defender',
      reason: townHallDestroyed ? 'town_hall_captured' : 'repelled',
    };
  }
  if (timeRemaining <= 0) {
    return {
      finished: true,
      winner: townHallDestroyed ? 'attacker' : 'defender',
      reason: townHallDestroyed ? 'town_hall_captured' : 'timeout',
    };
  }
  if (
    remainingTroopCards <= 0 &&
    activeTroopsCount <= 0 &&
    inFlightAttackerProjectiles <= 0
  ) {
    return {
      finished: true,
      winner: townHallDestroyed ? 'attacker' : 'defender',
      reason: townHallDestroyed ? 'town_hall_captured' : 'army_wiped',
    };
  }
  return { finished: false, winner: null, reason: 'ongoing' };
}

export interface AiCounterAttackPlan {
  aggrievedFactionId: string;
  targetFactionId: string;
  originCityId: string;
  targetCityId: string;
  attackingOfficerId: string | null;
  defendingOfficerId: string | null;
}

/**
 * Plan a targeted computer AI counter-attack when a faction is attacked or couped:
 * - Picks the aggrieved AI faction's nearest staging city and strongest commander
 * - Targets the aggressor's contested/exposed city (or closest enemy-held city)
 */
export function planAiCounterAttack({
  cityOwnership,
  cities,
  officers,
  aggrievedFactionId,
  targetFactionId,
  preferredTargetCityId,
}: {
  cityOwnership: Record<string, string>;
  cities: { id: string; x: number; y: number }[];
  officers: Officer[];
  aggrievedFactionId: string;
  targetFactionId: string;
  preferredTargetCityId?: string;
}): AiCounterAttackPlan | null {
  if (
    !aggrievedFactionId ||
    aggrievedFactionId === 'ronin' ||
    !targetFactionId ||
    targetFactionId === 'ronin' ||
    aggrievedFactionId === targetFactionId
  ) {
    return null;
  }

  const stagingCities = cities.filter(
    c => (cityOwnership[c.id] || 'ronin') === aggrievedFactionId,
  );
  const targetCities = cities.filter(
    c => (cityOwnership[c.id] || 'ronin') === targetFactionId,
  );
  if (stagingCities.length === 0 || targetCities.length === 0) {
    return null;
  }

  const preferredTarget = preferredTargetCityId
    ? targetCities.find(c => c.id === preferredTargetCityId)
    : undefined;

  let chosenOrigin = stagingCities[0];
  let chosenTarget = preferredTarget ?? targetCities[0];
  let bestDist = Infinity;

  const candidateTargets = preferredTarget ? [preferredTarget] : targetCities;
  for (const origin of stagingCities) {
    for (const target of candidateTargets) {
      const dist = Math.hypot(origin.x - target.x, origin.y - target.y);
      if (dist < bestDist) {
        bestDist = dist;
        chosenOrigin = origin;
        chosenTarget = target;
      }
    }
  }

  const combatScore = (o: Officer) =>
    o.stats.leadership * 0.4 + o.stats.force * 0.35 + o.stats.intelligence * 0.25;

  const attackingOfficer =
    officers
      .filter(o => o.factionId === aggrievedFactionId)
      .sort((a, b) => combatScore(b) - combatScore(a))[0] ?? null;

  const defendingOfficer =
    officers
      .filter(o => o.factionId === targetFactionId)
      .sort((a, b) => combatScore(b) - combatScore(a))[0] ?? null;

  return {
    aggrievedFactionId,
    targetFactionId,
    originCityId: chosenOrigin.id,
    targetCityId: chosenTarget.id,
    attackingOfficerId: attackingOfficer?.id ?? null,
    defendingOfficerId: defendingOfficer?.id ?? null,
  };
}

/**
 * Determine whether the human player controls at least one side of a battle.
 * WarMode should only open when the player is an active combatant (attacker or defender).
 */
export function isPlayerFactionInBattle({
  attackerFactionId,
  defenderFactionId,
  playerFactionId,
  playerFactions = [],
}: {
  attackerFactionId: string;
  defenderFactionId: string;
  playerFactionId?: string;
  playerFactions?: string[];
}): boolean {
  const playerIds = new Set<string>();
  if (playerFactionId && playerFactionId !== 'ronin') {
    playerIds.add(playerFactionId);
  }
  for (const id of playerFactions) {
    if (id && id !== 'ronin') {
      playerIds.add(id);
    }
  }
  if (playerIds.size === 0) return false;
  return playerIds.has(attackerFactionId) || playerIds.has(defenderFactionId);
}

export type WarPacingId = 'low' | 'normal' | 'high';

export interface WarPacingPreset {
  id: WarPacingId;
  label: string;
  rivalIntervalMs: number;
  autoPlayIntervalMs: number;
  playerSiegeCooldownMs: number;
  counterAttackCooldownMs: number;
  counterAttackGraceMs: number;
  counterAttackOnLossChance: number;
  counterAttackOnRepelChance: number;
}

export const WAR_PACING_PRESETS: Record<WarPacingId, WarPacingPreset> = {
  low: {
    id: 'low',
    label: '舒缓 (低频)',
    rivalIntervalMs: 30000,
    autoPlayIntervalMs: 12000,
    playerSiegeCooldownMs: 60000,
    counterAttackCooldownMs: 45000,
    counterAttackGraceMs: 6500,
    counterAttackOnLossChance: 0.45,
    counterAttackOnRepelChance: 0.2,
  },
  normal: {
    id: 'normal',
    label: '适中 (标准)',
    rivalIntervalMs: 18000,
    autoPlayIntervalMs: 7500,
    playerSiegeCooldownMs: 35000,
    counterAttackCooldownMs: 30000,
    counterAttackGraceMs: 5000,
    counterAttackOnLossChance: 0.65,
    counterAttackOnRepelChance: 0.3,
  },
  high: {
    id: 'high',
    label: '激战 (高频)',
    rivalIntervalMs: 9000,
    autoPlayIntervalMs: 4000,
    playerSiegeCooldownMs: 15000,
    counterAttackCooldownMs: 15000,
    counterAttackGraceMs: 3500,
    counterAttackOnLossChance: 0.85,
    counterAttackOnRepelChance: 0.45,
  },
};

export function shouldTriggerAiCounterAttack({
  now,
  lastCounterAttackAt,
  pacing,
  cityLost,
  roll,
}: {
  now: number;
  lastCounterAttackAt: number;
  pacing: WarPacingId;
  cityLost: boolean;
  roll: number;
}): boolean {
  const cfg = WAR_PACING_PRESETS[pacing];
  if (lastCounterAttackAt > 0 && now - lastCounterAttackAt < cfg.counterAttackCooldownMs) {
    return false;
  }
  const threshold = cityLost ? cfg.counterAttackOnLossChance : cfg.counterAttackOnRepelChance;
  return roll < threshold;
}

