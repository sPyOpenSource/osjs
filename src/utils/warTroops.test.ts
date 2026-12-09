import { describe, it as test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateWarGoldCost,
  clampAttackingTroops,
  createAttackerDeckCounts,
  createCityTroopLedger,
  getDefenderGuardCount,
} from './warTroops';

test('chosen attacking troops cannot exceed the origin city garrison', () => {
  assert.equal(clampAttackingTroops(12000, 35000), 12000);
  assert.equal(clampAttackingTroops(50000, 35000), 35000);
  assert.equal(clampAttackingTroops(-100, 35000), 0);
  assert.equal(clampAttackingTroops(Number.NaN, 35000), 0);
});

test('attacker card units increase with the chosen city troops and preserve the total', () => {
  const small = createAttackerDeckCounts(4000, true);
  const large = createAttackerDeckCounts(20000, true);
  const regularTotal = (deck: typeof small) =>
    deck.barbarian + deck.archer + deck.giant + deck.wall_breaker;

  assert.equal(regularTotal(small), 4);
  assert.equal(regularTotal(large), 20);
  assert.equal(small.hero, 1);
  assert.equal(createAttackerDeckCounts(0, true).hero, 0);
  assert.ok(regularTotal(large) > regularTotal(small));
});

test('defender guard units come from the target city troop total', () => {
  assert.equal(getDefenderGuardCount(0), 0);
  assert.equal(getDefenderGuardCount(5000), 1);
  assert.equal(getDefenderGuardCount(26000), 6);
  assert.ok(getDefenderGuardCount(50000) > getDefenderGuardCount(10000));
});

test('city troop ledger uses the existing internal-affairs garrisons', () => {
  const ledger = createCityTroopLedger([
    { id: 'chengdu', basePopulation: 220000 },
    { id: 'xuchang', basePopulation: 190000 },
    { id: 'other', basePopulation: 100000 },
  ]);

  assert.equal(ledger.chengdu, 35000);
  assert.equal(ledger.xuchang, 50000);
  assert.equal(ledger.other, 16000);
});

test('calculates gold cost for offensive and defensive wars', () => {
  assert.equal(
    calculateWarGoldCost({ attackingTroops: 0, defendingTroops: 20000, isPlayerAttacker: true }),
    0,
  );
  assert.equal(
    calculateWarGoldCost({ attackingTroops: 10000, defendingTroops: 20000, isPlayerAttacker: true }),
    270,
  );
  assert.equal(
    calculateWarGoldCost({ attackingTroops: 12000, defendingTroops: 26000, isPlayerAttacker: false }),
    288,
  );
});
