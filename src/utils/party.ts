import { Faction, Officer, Party, RelationshipRelation } from '../types';
import { DiplomacyState, getDiplomaticStanding, getRelationScore, hasAlliance } from './diplomacy';

/** Maximum number of companions a party may hold (protagonist excluded). */
export const MAX_COMPANIONS = 8;

/** Minimum diplomatic score required for non-allied foreign officers to consider recruitment. */
export const DIPLOMACY_REFUSAL_THRESHOLD = 30;

/** Diplomatic relation penalty applied to an officer's former faction when poached into the party. */
export const FOREIGN_POACH_RELATION_PENALTY = -12;

const WARM_BOND_TYPES = new Set<RelationshipRelation['type']>([
  'Sworn Brother',
  'Spouse',
  'Confidant',
  'Trust',
  'Lord',
]);

export interface RecruitRefusal {
  refused: boolean;
  kind?: 'rival' | 'hostile_faction' | 'insufficient_gold';
  shortLabel?: string;
  reason?: string;
}

export interface RecruitRefusalContext {
  candidate: Officer;
  party: Party;
  officers: Officer[];
  relationships?: RelationshipRelation[];
  diplomacyState?: DiplomacyState;
  playerFactionId?: string;
  factions?: Faction[];
  gold?: number;
}

export interface ForeignRecruitCostContext {
  candidate: Officer;
  playerFactionId?: string;
  diplomacyState?: DiplomacyState;
}

/**
 * Compute the gold signing fee required to poach an officer from another organized faction.
 * Same-faction and unaligned (ronin) officers cost 0 gold.
 */
export function getForeignRecruitCost({
  candidate,
  playerFactionId,
  diplomacyState,
}: ForeignRecruitCostContext): number {
  if (!playerFactionId || !candidate.factionId) return 0;
  if (candidate.factionId === 'ronin' || candidate.factionId === playerFactionId) return 0;

  const topStat = Math.max(
    candidate.stats.leadership,
    candidate.stats.force,
    candidate.stats.intelligence,
    candidate.stats.politics,
    candidate.stats.charisma,
  );
  const baseCost = 400 + Math.max(0, topStat - 50) * 12;

  if (playerFactionId === 'ronin') {
    return Math.round((baseCost * 1.25) / 10) * 10;
  }

  if (diplomacyState) {
    if (hasAlliance(diplomacyState, playerFactionId, candidate.factionId)) {
      return Math.round((baseCost * 0.75) / 10) * 10;
    }
    const score = getRelationScore(diplomacyState, playerFactionId, candidate.factionId);
    if (score < DIPLOMACY_REFUSAL_THRESHOLD) {
      return Math.round((baseCost * 1.25) / 10) * 10;
    }
  }

  return Math.round(baseCost / 10) * 10;
}

/**
 * Determine whether a candidate officer refuses recruitment because of bad
 * personal relationships (Rival with protagonist or any current companion),
 * allegiance to another non-allied/non-friendly faction (without a warm bond),
 * or insufficient treasury gold to pay a foreign signing fee.
 */
export function getRecruitRefusal({
  candidate,
  party,
  officers,
  relationships = [],
  diplomacyState,
  playerFactionId,
  factions = [],
  gold,
}: RecruitRefusalContext): RecruitRefusal {
  const officerById = new Map(officers.map(officer => [officer.id, officer]));
  const memberIds = [party.protagonistId, ...party.companionIds];
  const memberSet = new Set(memberIds);

  // 1. Personal rivalry with protagonist first, then any active companion.
  let rivalMemberId: string | undefined;
  for (const rel of relationships) {
    if (rel.type !== 'Rival') continue;
    let otherId: string | undefined;
    if (rel.fromOfficerId === candidate.id && memberSet.has(rel.toOfficerId)) {
      otherId = rel.toOfficerId;
    } else if (rel.toOfficerId === candidate.id && memberSet.has(rel.fromOfficerId)) {
      otherId = rel.fromOfficerId;
    }
    if (!otherId || otherId === candidate.id) continue;
    if (otherId === party.protagonistId) {
      rivalMemberId = otherId;
      break;
    }
    if (!rivalMemberId) {
      rivalMemberId = otherId;
    }
  }

  if (rivalMemberId) {
    const rivalName = officerById.get(rivalMemberId)?.name ?? rivalMemberId;
    if (rivalMemberId === party.protagonistId) {
      return {
        refused: true,
        kind: 'rival',
        shortLabel: '宿敌拒召',
        reason: `${candidate.name} 与主公 ${rivalName} 系生平宿敌，断然拒召。`,
      };
    }
    return {
      refused: true,
      kind: 'rival',
      shortLabel: '宿怨拒召',
      reason: `${candidate.name} 与帐下 ${rivalName} 素有宿怨，不愿同营共事。`,
    };
  }

  // 2. Warm personal bonds with the protagonist override faction diplomatic hostility.
  const hasWarmBondWithProtagonist = relationships.some(
    rel =>
      WARM_BOND_TYPES.has(rel.type) &&
      ((rel.fromOfficerId === candidate.id && rel.toOfficerId === party.protagonistId) ||
        (rel.toOfficerId === candidate.id && rel.fromOfficerId === party.protagonistId)),
  );

  const myFactionId = playerFactionId ?? officerById.get(party.protagonistId)?.factionId;
  const isForeignFaction =
    Boolean(myFactionId && candidate.factionId) &&
    candidate.factionId !== 'ronin' &&
    candidate.factionId !== myFactionId;
  const factionName = factions.find(f => f.id === candidate.factionId)?.name ?? candidate.factionId;

  // 3. Without a warm bond, officers in other factions refuse unless allied or friendly (>= 30).
  if (!hasWarmBondWithProtagonist && isForeignFaction && myFactionId) {
    if (myFactionId === 'ronin') {
      return {
        refused: true,
        kind: 'hostile_faction',
        shortLabel: '效忠他主·拒召',
        reason: `${candidate.name} 现仕 ${factionName}，不愿舍官职随在野之身奔走。`,
      };
    }

    if (diplomacyState && !hasAlliance(diplomacyState, myFactionId, candidate.factionId)) {
      const score = getRelationScore(diplomacyState, myFactionId, candidate.factionId);
      if (score < DIPLOMACY_REFUSAL_THRESHOLD) {
        const standing = getDiplomaticStanding(diplomacyState, myFactionId, candidate.factionId);
        if (score <= -30) {
          return {
            refused: true,
            kind: 'hostile_faction',
            shortLabel: `${standing.label}·拒召`,
            reason: `${candidate.name} 效忠 ${factionName}，当前与我方邦交${standing.label}（好感 ${score}），拂袖婉拒入营。`,
          };
        }
        return {
          refused: true,
          kind: 'hostile_faction',
          shortLabel: '效忠他主·拒召',
          reason: `${candidate.name} 效忠 ${factionName}，当前与我方邦交${standing.label}（好感 ${score}），须缔结同盟或友善邦交（≥${DIPLOMACY_REFUSAL_THRESHOLD}）方可跨势延揽。`,
        };
      }
    }
  }

  // 4. Recruiting across factions requires paying a heavy signing fee.
  if (isForeignFaction && myFactionId && gold !== undefined) {
    const cost = getForeignRecruitCost({
      candidate,
      playerFactionId: myFactionId,
      diplomacyState,
    });
    if (cost > 0 && gold < cost) {
      return {
        refused: true,
        kind: 'insufficient_gold',
        shortLabel: `礼聘 ${cost}金·库银不足`,
        reason: `${candidate.name} 效忠 ${factionName}，跨势力重金礼聘需 ${cost} 金（当前库银 ${gold} 金）。`,
      };
    }
  }

  return { refused: false };
}

/**
 * Officers the player may pick as protagonist.
 *
 * Prefers officers belonging to the selected player factions. When that
 * intersection is empty (a scenario can feature a faction with no famous
 * officers), it falls back to the scenario's featured factions, and only then
 * to the full roster.
 */
export function getCandidateOfficers(
  officers: Officer[],
  factions: string[],
  fallbackFactions: string[] = []
): Officer[] {
  const inFactions = officers.filter(officer => factions.includes(officer.factionId));
  if (inFactions.length) return inFactions;

  if (fallbackFactions.length) {
    const inFallback = officers.filter(officer => fallbackFactions.includes(officer.factionId));
    if (inFallback.length) return inFallback;
  }

  return officers;
}

/**
 * Assign a recruited/hired officer to the player's active faction.
 * No-op when `factionId` is missing, `'ronin'`, or the officer already belongs to it.
 */
export function joinOfficerToFaction(
  officers: Officer[],
  officerId: string,
  factionId?: string,
): Officer[] {
  if (!factionId || factionId === 'ronin') return officers;
  let changed = false;
  const next = officers.map(officer => {
    if (officer.id !== officerId || officer.factionId === factionId) return officer;
    changed = true;
    return { ...officer, factionId };
  });
  return changed ? next : officers;
}


