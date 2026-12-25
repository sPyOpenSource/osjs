import test from 'node:test';
import assert from 'node:assert/strict';
import { FACTIONS, FAMOUS_OFFICERS } from '../data';
import {
  applyClaimCity,
  applyCoupCity,
  applyDissolveFaction,
  assignCityHead,
  createDefaultCityHeads,
  doesFactionControlAnyCity,
  doesFactionControlCity,
  evaluateWarSiegeOutcome,
  foundNewFaction,
  getCityControllerActionState,
  hasFactionCityHead,
  isCityNeighborOfFaction,
  isOfficerFactionLeader,
  isPlayerFactionInBattle,
  planAiCounterAttack,
  releaseCityIfHeadless,
  resolveCoupOutcome,
  resolveStarterCityName,
  resolveWarBattleOwnership,
  selectCoupDuelists,
  shouldTriggerAiCounterAttack,
  WAR_PACING_PRESETS,
} from './cityPolitics';

const TEST_CITIES = [
  { id: 'luoyang' },
  { id: 'chengdu' },
  { id: 'hanzhong' },
  { id: 'guangzong' },
];

test('isOfficerFactionLeader distinguishes faction rulers from subordinates and ronin', () => {
  const shu = FACTIONS.find(f => f.id === 'shu');
  const kushan = FACTIONS.find(f => f.id === 'kushan');
  const ronin = FACTIONS.find(f => f.id === 'ronin');

  const liubei = FAMOUS_OFFICERS.find(o => o.id === 'liubei');
  const guanyu = FAMOUS_OFFICERS.find(o => o.id === 'guanyu');
  const kanishka = FAMOUS_OFFICERS.find(o => o.id === 'kanishka');
  const libai = FAMOUS_OFFICERS.find(o => o.id === 'libai');

  assert.equal(isOfficerFactionLeader(liubei, shu), true);
  assert.equal(isOfficerFactionLeader(guanyu, shu), false);
  assert.equal(isOfficerFactionLeader(kanishka, kushan), true);
  assert.equal(isOfficerFactionLeader(libai, ronin), false);
});

test('city belonging to another faction allows coup and transfers control', () => {
  const ownership = {
    luoyang: 'wei',
    chengdu: 'shu',
    hanzhong: 'shu',
    guangzong: 'ronin',
  };

  const state = getCityControllerActionState({
    cityId: 'luoyang',
    cityOwnership: ownership,
    cities: TEST_CITIES,
    factions: FACTIONS,
    officers: FAMOUS_OFFICERS,
    protagonistId: 'guanyu',
    playerFactionId: 'shu',
  });

  assert.equal(state.isEnemyCity, true);
  assert.equal(state.canCoup, true);
  assert.equal(state.canClaim, false);
  assert.equal(state.canDissolve, false);

  const coup = applyCoupCity(ownership, 'luoyang', state.activePlayerFactionId, state.bannerFactionId);
  assert.equal(coup.ok, true);
  assert.equal(coup.previousControllerId, 'wei');
  assert.equal(coup.nextOwnership.luoyang, 'shu');
});

test('unowned city allows claim and adopts player banner faction', () => {
  const ownership = {
    luoyang: 'wei',
    chengdu: 'shu',
    hanzhong: 'shu',
    guangzong: 'ronin',
  };

  const state = getCityControllerActionState({
    cityId: 'guangzong',
    cityOwnership: ownership,
    cities: TEST_CITIES,
    factions: FACTIONS,
    officers: FAMOUS_OFFICERS,
    protagonistId: 'guanyu',
    playerFactionId: 'shu',
  });

  assert.equal(state.isUnowned, true);
  assert.equal(state.canClaim, true);
  assert.equal(state.canCoup, false);
  assert.equal(state.hasFactionHead, false);

  const blockedClaim = applyClaimCity(ownership, 'guangzong', state.bannerFactionId, {
    cityHeads: {},
    officers: FAMOUS_OFFICERS,
  });
  assert.equal(blockedClaim.ok, false);
  assert.equal(blockedClaim.reason, 'missing_faction_head');

  const assigned = assignCityHead({}, 'guangzong', 'guanyu', FAMOUS_OFFICERS, 'shu');
  assert.equal(assigned.ok, true);
  const claim = applyClaimCity(ownership, 'guangzong', state.bannerFactionId, {
    cityHeads: assigned.nextCityHeads,
    officers: FAMOUS_OFFICERS,
  });
  assert.equal(claim.ok, true);
  assert.equal(claim.nextOwnership.guangzong, 'shu');
});

test('only the faction leader can dissolve their faction, releasing all held cities to ronin', () => {
  const ownership = {
    luoyang: 'wei',
    chengdu: 'shu',
    hanzhong: 'shu',
    guangzong: 'ronin',
  };

  const subordinateState = getCityControllerActionState({
    cityId: 'chengdu',
    cityOwnership: ownership,
    cities: TEST_CITIES,
    factions: FACTIONS,
    officers: FAMOUS_OFFICERS,
    protagonistId: 'guanyu',
    playerFactionId: 'shu',
  });
  assert.equal(subordinateState.isLeader, false);
  assert.equal(subordinateState.canDissolve, false);

  const leaderState = getCityControllerActionState({
    cityId: 'chengdu',
    cityOwnership: ownership,
    cities: TEST_CITIES,
    factions: FACTIONS,
    officers: FAMOUS_OFFICERS,
    protagonistId: 'liubei',
    playerFactionId: 'shu',
  });
  assert.equal(leaderState.isLeader, true);
  assert.equal(leaderState.canDissolve, true);

  const dissolved = applyDissolveFaction(ownership, TEST_CITIES, leaderState.activePlayerFactionId);
  assert.equal(dissolved.ok, true);
  assert.deepEqual(dissolved.releasedCityIds, ['chengdu', 'hanzhong']);
  assert.equal(dissolved.nextOwnership.chengdu, 'ronin');
  assert.equal(dissolved.nextOwnership.hanzhong, 'ronin');
  assert.equal(dissolved.nextOwnership.luoyang, 'wei');

  const afterDissolve = getCityControllerActionState({
    cityId: 'chengdu',
    cityOwnership: dissolved.nextOwnership,
    cities: TEST_CITIES,
    factions: FACTIONS,
    officers: FAMOUS_OFFICERS,
    protagonistId: 'liubei',
    playerFactionId: 'shu',
    dissolvedFactionIds: ['shu'],
  });
  assert.equal(afterDissolve.canDissolve, false);
  assert.equal(afterDissolve.canClaim, true);
});

test('coup duelists selection and outcome assign city to whoever wins the duel', () => {
  const { attackerOfficer, defenderOfficer } = selectCoupDuelists({
    officers: FAMOUS_OFFICERS,
    cityName: '洛阳',
    attackerFactionId: 'shu',
    defenderFactionId: 'wei',
    protagonistId: 'guanyu',
  });
  assert.equal(attackerOfficer?.id, 'guanyu');
  assert.equal(defenderOfficer?.factionId, 'wei');

  const challenge = {
    nonce: 1,
    cityId: 'luoyang',
    cityName: '洛阳',
    attackerFactionId: 'shu',
    attackerFactionName: '蜀汉',
    defenderFactionId: 'wei',
    defenderFactionName: '曹魏',
    attackerOfficerId: attackerOfficer!.id,
    defenderOfficerId: defenderOfficer!.id,
  };

  const attackerWin = resolveCoupOutcome(
    challenge,
    'left',
    attackerOfficer!.name,
    defenderOfficer!.name,
  );
  assert.equal(attackerWin.winnerFactionId, 'shu');

  const defenderWin = resolveCoupOutcome(
    challenge,
    'right',
    defenderOfficer!.name,
    attackerOfficer!.name,
  );
  assert.equal(defenderWin.winnerFactionId, 'wei');
});

test('resolveWarBattleOwnership assigns city to whichever faction wins WarMode', () => {
  const ownership = {
    luoyang: 'wei',
    chengdu: 'shu',
    jianye: 'wu',
    rome: 'rome',
  };

  const attackerWon = resolveWarBattleOwnership(ownership, 'luoyang', 'attacker', 'shu', 'wei');
  assert.equal(attackerWon.winnerFactionId, 'shu');
  assert.equal(attackerWon.nextOwnership.luoyang, 'shu');
  assert.equal(attackerWon.nextOwnership.jianye, 'wu');

  const defenderWon = resolveWarBattleOwnership(ownership, 'luoyang', 'defender', 'shu', 'wei');
  assert.equal(defenderWon.winnerFactionId, 'wei');
  assert.equal(defenderWon.nextOwnership.luoyang, 'wei');

  // AI rival vs rival clash: attacker Wu takes Luoyang from Wei, or Wei keeps it
  const aiRivalAttackWin = resolveWarBattleOwnership(ownership, 'luoyang', 'attacker', 'wu', 'wei');
  assert.equal(aiRivalAttackWin.winnerFactionId, 'wu');
  assert.equal(aiRivalAttackWin.nextOwnership.luoyang, 'wu');
});

test('evaluateWarSiegeOutcome requires Town Hall fall or 100% destruction for attacker victory', () => {
  // 50% outer building destruction WITHOUT destroying Town Hall -> army wiped -> defender wins!
  const outerRaidOnly = evaluateWarSiegeOutcome({
    destructionPct: 50,
    townHallDestroyed: false,
    remainingTroopCards: 0,
    activeTroopsCount: 0,
    inFlightAttackerProjectiles: 0,
    timeRemaining: 120,
  });
  assert.equal(outerRaidOnly.finished, true);
  assert.equal(outerRaidOnly.winner, 'defender');
  assert.equal(outerRaidOnly.reason, 'army_wiped');

  // Manual retreat with 50% outer huts but Town Hall still standing -> defender wins!
  const earlyRetreat = evaluateWarSiegeOutcome({
    destructionPct: 63,
    townHallDestroyed: false,
    remainingTroopCards: 4,
    activeTroopsCount: 2,
    inFlightAttackerProjectiles: 0,
    timeRemaining: 90,
    manualSettle: true,
  });
  assert.equal(earlyRetreat.finished, true);
  assert.equal(earlyRetreat.winner, 'defender');

  // Town Hall destroyed + manual settle or army wiped -> attacker wins!
  const thCaptured = evaluateWarSiegeOutcome({
    destructionPct: 38,
    townHallDestroyed: true,
    remainingTroopCards: 0,
    activeTroopsCount: 0,
    inFlightAttackerProjectiles: 0,
    timeRemaining: 80,
  });
  assert.equal(thCaptured.finished, true);
  assert.equal(thCaptured.winner, 'attacker');
  assert.equal(thCaptured.reason, 'town_hall_captured');

  // In-flight arrow still flying when last archer dies -> wait before declaring defeat
  const arrowInFlight = evaluateWarSiegeOutcome({
    destructionPct: 38,
    townHallDestroyed: false,
    remainingTroopCards: 0,
    activeTroopsCount: 0,
    inFlightAttackerProjectiles: 1,
    timeRemaining: 80,
  });
  assert.equal(arrowInFlight.finished, false);
  assert.equal(arrowInFlight.winner, null);

  // 100% destruction -> immediate attacker victory even while troops remain
  const totalSweep = evaluateWarSiegeOutcome({
    destructionPct: 100,
    townHallDestroyed: true,
    remainingTroopCards: 2,
    activeTroopsCount: 5,
    inFlightAttackerProjectiles: 0,
    timeRemaining: 110,
  });
  assert.equal(totalSweep.finished, true);
  assert.equal(totalSweep.winner, 'attacker');
  assert.equal(totalSweep.reason, 'total_destruction');
});

test('planAiCounterAttack retaliates from nearest AI base against preferred or closest aggressor city', () => {
  const cities = [
    { id: 'xuchang', x: 52, y: 40 },
    { id: 'luoyang', x: 46, y: 38 },
    { id: 'ye', x: 54, y: 28 },
    { id: 'jingzhou', x: 48, y: 55 },
    { id: 'chengdu', x: 34, y: 54 },
  ];
  const ownership = {
    xuchang: 'shu', // player just captured Xuchang from Wei!
    luoyang: 'wei',
    ye: 'wei',
    jingzhou: 'shu',
    chengdu: 'shu',
  };

  const plan = planAiCounterAttack({
    cityOwnership: ownership,
    cities,
    officers: FAMOUS_OFFICERS,
    aggrievedFactionId: 'wei',
    targetFactionId: 'shu',
    preferredTargetCityId: 'xuchang',
  });

  assert.ok(plan, 'expected Wei counter-attack plan');
  assert.equal(plan?.aggrievedFactionId, 'wei');
  assert.equal(plan?.targetFactionId, 'shu');
  assert.equal(plan?.originCityId, 'luoyang'); // closer to Xuchang than Ye
  assert.equal(plan?.targetCityId, 'xuchang'); // aims to retake contested Xuchang
  assert.ok(plan?.attackingOfficerId, 'expected AI commander chosen');
  assert.ok(plan?.defendingOfficerId, 'expected defending commander chosen');

  // If aggrieved faction is neutral ronin or wiped out (0 remaining cities), returns null
  assert.equal(
    planAiCounterAttack({
      cityOwnership: ownership,
      cities,
      officers: FAMOUS_OFFICERS,
      aggrievedFactionId: 'ronin',
      targetFactionId: 'shu',
    }),
    null,
  );
  assert.equal(
    planAiCounterAttack({
      cityOwnership: { xuchang: 'shu', jingzhou: 'shu' },
      cities,
      officers: FAMOUS_OFFICERS,
      aggrievedFactionId: 'wei',
      targetFactionId: 'shu',
    }),
    null,
  );
});

test('isPlayerFactionInBattle returns true only when player controls attacker or defender faction', () => {
  // Player attacks AI
  assert.equal(
    isPlayerFactionInBattle({
      attackerFactionId: 'shu',
      defenderFactionId: 'wei',
      playerFactionId: 'shu',
    }),
    true,
  );
  // AI attacks Player
  assert.equal(
    isPlayerFactionInBattle({
      attackerFactionId: 'wei',
      defenderFactionId: 'shu',
      playerFactionId: 'shu',
    }),
    true,
  );
  // AI vs AI (player is shu, clash is wei vs wu) -> false!
  assert.equal(
    isPlayerFactionInBattle({
      attackerFactionId: 'wei',
      defenderFactionId: 'wu',
      playerFactionId: 'shu',
    }),
    false,
  );
  // Ronin / dissolved player cannot enter player WarMode
  assert.equal(
    isPlayerFactionInBattle({
      attackerFactionId: 'wei',
      defenderFactionId: 'ronin',
      playerFactionId: 'ronin',
    }),
    false,
  );
  // Multiplayer allows any controlled player faction
  assert.equal(
    isPlayerFactionInBattle({
      attackerFactionId: 'wu',
      defenderFactionId: 'wei',
      playerFactionId: 'shu',
      playerFactions: ['shu', 'wu'],
    }),
    true,
  );
});

test('war pacing presets calm rival/autoplay intervals and throttle AI counter-attacks', () => {
  assert.ok(WAR_PACING_PRESETS.low.rivalIntervalMs >= 30000);
  assert.ok(WAR_PACING_PRESETS.low.autoPlayIntervalMs >= 12000);
  assert.ok(WAR_PACING_PRESETS.low.rivalIntervalMs > WAR_PACING_PRESETS.normal.rivalIntervalMs);
  assert.ok(WAR_PACING_PRESETS.normal.rivalIntervalMs > WAR_PACING_PRESETS.high.rivalIntervalMs);

  // Within cooldown -> blocked even with roll 0
  assert.equal(
    shouldTriggerAiCounterAttack({
      now: 100000,
      lastCounterAttackAt: 80000,
      pacing: 'low',
      cityLost: true,
      roll: 0,
    }),
    false,
  );

  // Outside cooldown + favorable roll -> allowed; unfavorable roll -> skipped
  assert.equal(
    shouldTriggerAiCounterAttack({
      now: 150000,
      lastCounterAttackAt: 80000,
      pacing: 'low',
      cityLost: true,
      roll: 0.2,
    }),
    true,
  );
  assert.equal(
    shouldTriggerAiCounterAttack({
      now: 150000,
      lastCounterAttackAt: 80000,
      pacing: 'low',
      cityLost: false,
      roll: 0.35,
    }),
    false,
  );
});

test('doesFactionControlCity checks control of the current city rather than overall faction territory', () => {
  const cities = [
    { id: 'chengdu', name: '成都' },
    { id: 'luoyang', name: '洛阳' },
    { id: 'guangzong', name: '广宗' },
  ];
  const ownership = {
    chengdu: 'shu',
    luoyang: 'wei',
    guangzong: 'ronin',
  };

  assert.equal(
    doesFactionControlCity({
      cityOwnership: ownership,
      cities,
      currentCity: '成都',
      playerFactionId: 'shu',
    }),
    true,
  );
  assert.equal(
    doesFactionControlCity({
      cityOwnership: ownership,
      cities,
      currentCity: 'chengdu',
      playerFactionId: 'shu',
    }),
    true,
  );
  // Player owns 成都, but currently selected city is enemy-controlled 洛阳 -> false
  assert.equal(
    doesFactionControlCity({
      cityOwnership: ownership,
      cities,
      currentCity: '洛阳',
      playerFactionId: 'shu',
    }),
    false,
  );
  // Currently selected city is unowned 广宗 -> false
  assert.equal(
    doesFactionControlCity({
      cityOwnership: ownership,
      cities,
      currentCity: '广宗',
      playerFactionId: 'shu',
    }),
    false,
  );
  // Ronin / unaligned player -> false
  assert.equal(
    doesFactionControlCity({
      cityOwnership: ownership,
      cities,
      currentCity: '成都',
      playerFactionId: 'ronin',
    }),
    false,
  );
});

test('resolveStarterCityName picks owned home city or first faction-owned city across scenarios', () => {
  const cities = [
    { id: 'luoyang', name: '洛阳' },
    { id: 'jingzhou', name: '荆州' },
    { id: 'chengdu', name: '成都' },
    { id: 'rome', name: '罗马' },
  ];
  const chibiOwnership = { luoyang: 'wei', jingzhou: 'shu', chengdu: 'ronin', rome: 'rome' };

  assert.equal(
    doesFactionControlAnyCity({ cityOwnership: chibiOwnership, cities, playerFactionId: 'shu' }),
    true,
  );
  assert.equal(
    doesFactionControlAnyCity({ cityOwnership: chibiOwnership, cities, playerFactionId: 'wu' }),
    false,
  );

  // In Chibi 208, Shu holds 荆州 (not Liu Bei's Chengdu homeCity) -> picks 荆州
  assert.equal(
    resolveStarterCityName({
      cities,
      cityOwnership: chibiOwnership,
      playerFactionId: 'shu',
      preferredCityName: '成都',
    }),
    '荆州',
  );

  // If protagonist faction owns preferred homeCity -> keeps homeCity
  assert.equal(
    resolveStarterCityName({
      cities,
      cityOwnership: chibiOwnership,
      playerFactionId: 'rome',
      preferredCityName: '罗马',
    }),
    '罗马',
  );

  // If faction controls no cities yet -> preserves preferred home city fallback
  assert.equal(
    resolveStarterCityName({
      cities,
      cityOwnership: { chengdu: 'ronin' },
      playerFactionId: 'shu',
      preferredCityName: '成都',
    }),
    '成都',
  );
});

test('isCityNeighborOfFaction and getCityControllerActionState gate claim eligibility by faction neighbors', () => {
  const geoCities = [
    { id: 'jingzhou', x: 73, y: 56 },
    { id: 'chengdu', x: 64, y: 60 },
    { id: 'hanzhong', x: 66, y: 51 },
    { id: 'xuchang', x: 74, y: 47 },
    { id: 'dunhuang', x: 60, y: 40 },
  ];
  const ownership = {
    jingzhou: 'shu',
    chengdu: 'ronin',
    hanzhong: 'wei',
    xuchang: 'wei',
    dunhuang: 'ronin',
  };

  assert.equal(
    isCityNeighborOfFaction({
      cityId: 'chengdu',
      cityOwnership: ownership,
      cities: geoCities,
      factionId: 'shu',
    }),
    true,
  );
  assert.equal(
    isCityNeighborOfFaction({
      cityId: 'dunhuang',
      cityOwnership: ownership,
      cities: geoCities,
      factionId: 'shu',
    }),
    false,
  );

  const distantState = getCityControllerActionState({
    cityId: 'dunhuang',
    cityOwnership: ownership,
    cities: geoCities,
    factions: FACTIONS,
    officers: FAMOUS_OFFICERS,
    protagonistId: 'guanyu',
    playerFactionId: 'shu',
  });
  assert.equal(distantState.canClaim, true);
  assert.equal(distantState.isNeighborOfOwnFaction, false);
});

test('assignCityHead enforces faction membership and transfers single-city governor cleanly', () => {
  const wrongFaction = assignCityHead({}, 'chengdu', 'caocao', FAMOUS_OFFICERS, 'shu');
  assert.equal(wrongFaction.ok, false);
  assert.equal(wrongFaction.nextCityHeads.chengdu, undefined);

  const first = assignCityHead({}, 'chengdu', 'guanyu', FAMOUS_OFFICERS, 'shu');
  assert.equal(first.ok, true);
  assert.equal(first.nextCityHeads.chengdu, 'guanyu');
  assert.equal(
    hasFactionCityHead({
      cityId: 'chengdu',
      cityHeads: first.nextCityHeads,
      officers: FAMOUS_OFFICERS,
      factionId: 'shu',
    }),
    true,
  );
  assert.equal(
    hasFactionCityHead({
      cityId: 'chengdu',
      cityHeads: first.nextCityHeads,
      officers: FAMOUS_OFFICERS,
      factionId: 'wei',
    }),
    false,
  );

  const moved = assignCityHead(first.nextCityHeads, 'hanzhong', 'guanyu', FAMOUS_OFFICERS, 'shu');
  assert.equal(moved.ok, true);
  assert.equal(moved.movedFromCityId, 'chengdu');
  assert.equal(moved.nextCityHeads.chengdu, undefined);
  assert.equal(moved.nextCityHeads.hanzhong, 'guanyu');

  const cleared = assignCityHead(moved.nextCityHeads, 'hanzhong', '', FAMOUS_OFFICERS, 'shu');
  assert.equal(cleared.ok, true);
  assert.equal(cleared.nextCityHeads.hanzhong, undefined);
});

test('createDefaultCityHeads assigns unique matching/leader heads per city at start', () => {
  const cities = [
    { id: 'xuchang', name: '许昌', basePopulation: 180000 },
    { id: 'luoyang', name: '洛阳', basePopulation: 250000 },
    { id: 'xiapi', name: '下邳', basePopulation: 120000 },
    { id: 'jingzhou', name: '荆州', basePopulation: 160000 },
    { id: 'chengdu', name: '成都', basePopulation: 170000 },
    { id: 'shule', name: '疏勒', basePopulation: 60000 },
    { id: 'jiaozhi', name: '交趾', basePopulation: 50000 },
  ];
  const ownership = {
    xuchang: 'wei',
    luoyang: 'wei',
    xiapi: 'wei',
    jingzhou: 'shu',
    chengdu: 'ronin',
    shule: 'ronin',
    jiaozhi: 'ronin',
  };

  const heads = createDefaultCityHeads({
    cities,
    cityOwnership: ownership,
    officers: FAMOUS_OFFICERS,
    factions: FACTIONS,
  });

  // Home matches take priority for faction-owned cities
  assert.equal(heads.xuchang, 'caocao');
  assert.equal(heads.luoyang, 'simayi');
  assert.equal(heads.xiapi, 'zhangliao');
  // Faction leader prioritized for owned city without a home match
  assert.equal(heads.jingzhou, 'liubei');
  // Matching ronin officer heads their home city; unowned city without ronin match stays open
  assert.equal(heads.shule, 'banchao');
  assert.equal(heads.chengdu, 'sushi');
  assert.equal(heads.jiaozhi, undefined);
  // Every assigned officer serves at most one city
  const assignedValues = Object.values(heads);
  assert.equal(new Set(assignedValues).size, assignedValues.length);
});

test('releaseCityIfHeadless removes a city from its faction when it has no head from that faction', () => {
  const ownership = { jingzhou: 'shu', luoyang: 'wei' };

  // City with valid faction head stays owned
  const kept = releaseCityIfHeadless({
    cityOwnership: ownership,
    cityId: 'jingzhou',
    cityHeads: { jingzhou: 'liubei' },
    officers: FAMOUS_OFFICERS,
    factionId: 'shu',
  });
  assert.equal(kept.released, false);
  assert.equal(kept.nextOwnership.jingzhou, 'shu');

  // City whose head was cleared reverts to ronin
  const cleared = releaseCityIfHeadless({
    cityOwnership: ownership,
    cityId: 'jingzhou',
    cityHeads: {},
    officers: FAMOUS_OFFICERS,
    factionId: 'shu',
  });
  assert.equal(cleared.released, true);
  assert.equal(cleared.nextOwnership.jingzhou, 'ronin');
  assert.equal(cleared.nextOwnership.luoyang, 'wei');

  // City whose head belongs to another faction also reverts to ronin
  const foreignHead = releaseCityIfHeadless({
    cityOwnership: ownership,
    cityId: 'jingzhou',
    cityHeads: { jingzhou: 'caocao' },
    officers: FAMOUS_OFFICERS,
    factionId: 'shu',
  });
  assert.equal(foreignHead.released, true);
  assert.equal(foreignHead.nextOwnership.jingzhou, 'ronin');

  // Does not release another faction's city
  const otherFaction = releaseCityIfHeadless({
    cityOwnership: ownership,
    cityId: 'luoyang',
    cityHeads: {},
    officers: FAMOUS_OFFICERS,
    factionId: 'shu',
  });
  assert.equal(otherFaction.released, false);
  assert.equal(otherFaction.nextOwnership.luoyang, 'wei');
});

test('foundNewFaction allows only ronin officers to start a unique new faction placed before ronin', () => {
  const libai = FAMOUS_OFFICERS.find(o => o.id === 'libai')!;
  const liubei = FAMOUS_OFFICERS.find(o => o.id === 'liubei')!;

  // Non-ronin officer cannot found a new faction
  const blocked = foundNewFaction({
    founder: liubei,
    factionName: '新汉',
    existingFactions: FACTIONS,
    officers: FAMOUS_OFFICERS,
  });
  assert.equal(blocked.ok, false);

  // Empty name rejected
  const emptyName = foundNewFaction({
    founder: libai,
    factionName: '   ',
    existingFactions: FACTIONS,
    officers: FAMOUS_OFFICERS,
  });
  assert.equal(emptyName.ok, false);

  // Duplicate existing faction name rejected
  const dupName = foundNewFaction({
    founder: libai,
    factionName: '蜀汉',
    existingFactions: FACTIONS,
    officers: FAMOUS_OFFICERS,
  });
  assert.equal(dupName.ok, false);

  // Valid ronin founding succeeds and inserts before 'ronin'
  const created = foundNewFaction({
    founder: libai,
    factionName: '青莲盟',
    crest: '莲',
    color: '#2dd4bf',
    existingFactions: FACTIONS,
    officers: FAMOUS_OFFICERS,
  });
  assert.equal(created.ok, true);
  assert.ok(created.faction && created.nextFactions && created.nextOfficers);
  assert.equal(created.faction.name, '青莲盟');
  assert.equal(created.faction.ruler, libai.name);
  assert.equal(created.faction.crest, '莲');
  assert.equal(created.faction.color, '#2dd4bf');
  assert.equal(created.nextFactions[created.nextFactions.length - 1].id, 'ronin');
  const updatedFounder = created.nextOfficers.find(o => o.id === 'libai')!;
  assert.equal(updatedFounder.factionId, created.faction.id);
  assert.equal(isOfficerFactionLeader(updatedFounder, created.faction), true);
  // Input array stays unmutated
  assert.equal(FAMOUS_OFFICERS.find(o => o.id === 'libai')?.factionId, 'ronin');
});




