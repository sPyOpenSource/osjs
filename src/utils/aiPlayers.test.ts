import { describe, it as test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRecommendedExpeditionTroops,
  planAiTurn,
  resolveAiVsAiBattle,
  selectAiCommander,
  selectNextAiFaction,
  AiCityEconomy,
  AiCityNode,
} from './aiPlayers';
import { createInitialDiplomacyState } from './diplomacy';
import { Faction, Officer } from '../types';

function makeOfficer(
  id: string,
  name: string,
  factionId: string,
  stats: Partial<Officer['stats']> = {},
  homeCity?: string,
): Officer {
  return {
    id,
    name,
    gender: 'Male',
    factionId,
    homeCity,
    avatarStyle: {
      hairColor: '#000',
      hairStyle: 'short',
      armorColor: '#000',
      accessory: 'none',
      expression: 'calm',
      bgGradient: 'none',
    },
    stats: {
      leadership: stats.leadership ?? 60,
      force: stats.force ?? 60,
      intelligence: stats.intelligence ?? 60,
      politics: stats.politics ?? 60,
      charisma: stats.charisma ?? 60,
    },
    traits: [],
    skills: [],
    biography: '',
  };
}

const TEST_FACTIONS: Faction[] = [
  { id: 'shu', name: '蜀汉', color: '#40c79a', ruler: '刘备', description: '', crest: '🐉' },
  { id: 'wei', name: '曹魏', color: '#559be8', ruler: '曹操', description: '', crest: '🦅' },
  { id: 'wu', name: '东吴', color: '#ee6677', ruler: '孙权', description: '', crest: '🐅' },
];

const TEST_CITIES: AiCityNode[] = [
  { id: 'jingzhou', name: '荆州', x: 73, y: 56, theater: 'central', basePopulation: 185000 },
  { id: 'jianye', name: '建业', x: 80, y: 52, theater: 'central', basePopulation: 215000 },
  { id: 'xuchang', name: '许昌', x: 74, y: 47, theater: 'central', basePopulation: 190000 },
  { id: 'chengdu', name: '成都', x: 64, y: 60, theater: 'central', tier: 'metropolis', basePopulation: 220000 },
  { id: 'shule', name: '疏勒', x: 49, y: 40, theater: 'silkroad', basePopulation: 88000 },
];

function makeStats(): Record<string, AiCityEconomy> {
  return Object.fromEntries(
    TEST_CITIES.map(c => [
      c.id,
      { prosperity: 75, defense: 70, grain: 2000, population: c.basePopulation },
    ]),
  );
}

describe('AI Players strategic engine', () => {
  test('selectAiCommander picks strongest tactician instead of first array entry and values garrison familiarity', () => {
    const officers: Officer[] = [
      makeOfficer('clerk', '文书官', 'shu', { leadership: 40, force: 35, intelligence: 50 }),
      makeOfficer('guanyu', '关羽', 'shu', { leadership: 96, force: 97, intelligence: 78 }, '荆州'),
      makeOfficer('zhuge', '诸葛亮', 'shu', { leadership: 92, force: 38, intelligence: 100 }, '成都'),
    ];

    const attacker = selectAiCommander(officers, 'shu', 'attack', { weatherId: 'sunny' });
    assert.equal(attacker?.id, 'guanyu');

    const rainStrategist = selectAiCommander(officers, 'shu', 'attack', { weatherId: 'heavy_rain' });
    assert.ok(rainStrategist && (rainStrategist.id === 'guanyu' || rainStrategist.id === 'zhuge'));

    const jingzhouDefender = selectAiCommander(officers, 'shu', 'defend', { cityName: '荆州' });
    assert.equal(jingzhouDefender?.id, 'guanyu');
  });

  test('computeRecommendedExpeditionTroops sizes force to target while keeping rear guard', () => {
    const committed = computeRecommendedExpeditionTroops({
      originTroops: 30000,
      targetTroops: 12000,
      targetDefense: 75,
    });
    assert.ok(committed >= 14000 && committed <= 27500, `expected balanced expedition, got ${committed}`);

    const depleted = computeRecommendedExpeditionTroops({
      originTroops: 3000,
      targetTroops: 20000,
      targetDefense: 80,
    });
    assert.ok(depleted <= 3000);
  });

  test('selectNextAiFaction avoids consecutive repeats when another AI faction is ready', () => {
    const ownership = {
      jingzhou: 'shu',
      jianye: 'wu',
      xuchang: 'wei',
      chengdu: 'ronin',
      shule: 'ronin',
    };
    const troops = {
      jingzhou: 20000,
      jianye: 22000,
      xuchang: 24000,
      chengdu: 8000,
      shule: 6000,
    };
    const next = selectNextAiFaction({
      rivals: ['wei', 'wu'],
      cities: TEST_CITIES,
      cityOwnership: ownership,
      cityTroops: troops,
      lastActedFactionId: 'wei',
      rng: () => 0.5,
    });
    assert.equal(next, 'wu');
  });

  test('planAiTurn strictly avoids allied factions and prefers nearby hostile or neutral borders', () => {
    const diplomacy = createInitialDiplomacyState(TEST_FACTIONS); // shu & wu allied; shu & wei hostile (-55)
    const officers = [
      makeOfficer('liubei', '刘备', 'shu', { leadership: 82, force: 74, intelligence: 80 }),
      makeOfficer('guanyu', '关羽', 'shu', { leadership: 96, force: 97, intelligence: 78 }, '荆州'),
      makeOfficer('sunquan', '孙权', 'wu', { leadership: 82, force: 68, intelligence: 84 }, '建业'),
      makeOfficer('caocao', '曹操', 'wei', { leadership: 95, force: 72, intelligence: 94 }, '许昌'),
    ];
    const ownership = {
      jingzhou: 'shu',
      jianye: 'wu',
      xuchang: 'wei',
      chengdu: 'wei',
      shule: 'ronin',
    };
    const troops = {
      jingzhou: 32000,
      jianye: 3000, // weak ally right next door!
      xuchang: 12000,
      chengdu: 25000,
      shule: 5000,
    };

    const plan = planAiTurn({
      factionId: 'shu',
      cityOwnership: ownership,
      cities: TEST_CITIES,
      cityStats: makeStats(),
      cityTroops: troops,
      officers,
      diplomacyState: diplomacy,
      rng: () => 0,
    });

    assert.equal(plan.action, 'attack');
    if (plan.action === 'attack') {
      assert.notEqual(plan.defenderFactionId, 'wu', 'AI must never attack military ally Wu');
      assert.equal(plan.attackingOfficer?.id, 'guanyu');
      assert.equal(plan.targetCityId, 'xuchang', 'AI should pick weaker hostile Wei border Xuchang');
    }
  });

  test('planAiTurn falls back to fortifying and recruiting when garrisons are too weak to attack', () => {
    const officers = [
      makeOfficer('caocao', '曹操', 'wei', { leadership: 95, force: 72, intelligence: 94 }, '许昌'),
      makeOfficer('guanyu', '关羽', 'shu', { leadership: 96, force: 97, intelligence: 78 }, '荆州'),
    ];
    const ownership = {
      jingzhou: 'shu',
      jianye: 'shu',
      xuchang: 'wei',
      chengdu: 'shu',
      shule: 'shu',
    };
    const troops = {
      jingzhou: 35000,
      jianye: 35000,
      xuchang: 2500, // depleted Wei garrison
      chengdu: 35000,
      shule: 35000,
    };

    const plan = planAiTurn({
      factionId: 'wei',
      cityOwnership: ownership,
      cities: TEST_CITIES,
      cityStats: makeStats(),
      cityTroops: troops,
      officers,
      rng: () => 0,
    });

    assert.equal(plan.action, 'fortify');
    if (plan.action === 'fortify') {
      assert.equal(plan.cityId, 'xuchang');
      assert.ok(plan.troopGain > 0);
      assert.ok(plan.defenseGain > 0);
    }
  });

  test('resolveAiVsAiBattle adjusts origin/target troops and defense realistically', () => {
    const att = makeOfficer('guanyu', '关羽', 'shu', { leadership: 96, force: 97, intelligence: 78 });
    const def = makeOfficer('caoren', '曹仁', 'wei', { leadership: 84, force: 82, intelligence: 74 });

    const winOutcome = resolveAiVsAiBattle({
      attOfficer: att,
      defOfficer: def,
      defenderFactionId: 'wei',
      originTroops: 30000,
      dispatchTroops: 20000,
      targetTroops: 8000,
      targetDefense: 65,
      rng: () => 0.1,
    });
    assert.equal(winOutcome.attWins, true);
    assert.ok(winOutcome.nextOriginTroops < 30000);
    assert.ok(winOutcome.nextTargetTroops >= 3000);
    assert.equal(winOutcome.nextTargetDefense, 57);

    const lossOutcome = resolveAiVsAiBattle({
      attOfficer: att,
      defOfficer: def,
      defenderFactionId: 'wei',
      originTroops: 10000,
      dispatchTroops: 7000,
      targetTroops: 30000,
      targetDefense: 90,
      rng: () => 0.99,
    });
    assert.equal(lossOutcome.attWins, false);
    assert.ok(lossOutcome.nextOriginTroops < 10000);
    assert.ok(lossOutcome.nextTargetTroops < 30000);
    assert.equal(lossOutcome.nextTargetDefense, 93);
  });
});
