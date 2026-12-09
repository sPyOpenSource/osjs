import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMonthlyDebtInterest,
  calculateMonthlyDebtInterest,
  changeCountryDebt,
  createCountryDebts,
  MONTHLY_DEBT_INTEREST_RATE,
} from './debt';
import { FACTIONS } from '../data';

describe('country debt', () => {
  it('gives every country its own zero opening debt', () => {
    const debts = createCountryDebts(FACTIONS);
    assert.equal(Object.keys(debts).length, FACTIONS.length);
    for (const country of FACTIONS) assert.equal(debts[country.id], 0);
  });
  it('borrowing adds equal gold and debt only to the selected country', () => {
    const result = changeCountryDebt({ shu: 0, rome: 200 }, 'shu', 1500, 500, 'borrow');
    assert.ok(result.ok);
    assert.equal(result.gold, 2000);
    assert.deepEqual(result.debts, { shu: 500, rome: 200 });
  });
  it('repayment deducts equal gold and debt without changing other countries', () => {
    const result = changeCountryDebt({ shu: 500, rome: 200 }, 'shu', 2000, 300, 'repay');
    assert.ok(result.ok);
    assert.equal(result.gold, 1700);
    assert.deepEqual(result.debts, { shu: 200, rome: 200 });
  });
  it('cannot repay more than owed or more than available gold', () => {
    assert.equal(changeCountryDebt({ shu: 500 }, 'shu', 1500, 501, 'repay').ok, false);
    assert.equal(changeCountryDebt({ shu: 500 }, 'shu', 200, 300, 'repay').ok, false);
  });
  it('rejects unknown countries and invalid amounts', () => {
    assert.equal(changeCountryDebt({ shu: 0 }, 'rome', 1500, 500, 'borrow').ok, false);
    for (const amount of [0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
      assert.equal(changeCountryDebt({ shu: 0 }, 'shu', 1500, amount, 'borrow').ok, false);
    }
  });

  it('calculates monthly interest at the configured rate and charges gold each month', () => {
    assert.equal(MONTHLY_DEBT_INTEREST_RATE, 0.05);
    assert.equal(calculateMonthlyDebtInterest(0), 0);
    assert.equal(calculateMonthlyDebtInterest(500), 25);
    assert.equal(calculateMonthlyDebtInterest(1000), 50);

    const oneMonth = applyMonthlyDebtInterest({
      debts: { shu: 1000, wei: 0 },
      gold: 400,
      monthsElapsed: 1,
    });
    assert.equal(oneMonth.applied, true);
    assert.equal(oneMonth.totalInterest, 50);
    assert.equal(oneMonth.paidFromGold, 50);
    assert.equal(oneMonth.addedToDebt, 0);
    assert.equal(oneMonth.gold, 350);
    assert.equal(oneMonth.debts.shu, 1000);
    assert.equal(oneMonth.debts.wei, 0);
  });

  it('capitalizes unpaid monthly interest into debt when treasury gold runs out', () => {
    const res = applyMonthlyDebtInterest({
      debts: { shu: 1000 },
      gold: 30,
      monthsElapsed: 2,
    });
    assert.equal(res.applied, true);
    assert.equal(res.gold, 0);
    // Month 1: 50 interest -> 30 paid from gold, 20 added to debt (1020)
    // Month 2: round(1020 * 0.05) = 51 -> 0 paid from gold, 51 added to debt (1071)
    assert.equal(res.paidFromGold, 30);
    assert.equal(res.addedToDebt, 71);
    assert.equal(res.totalInterest, 101);
    assert.equal(res.debts.shu, 1071);
  });
});