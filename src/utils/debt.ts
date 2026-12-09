export const MONTHLY_DEBT_INTEREST_RATE = 0.05;

export function createCountryDebts(countries: { id: string }[]): Record<string, number> {
  return Object.fromEntries(countries.map(country => [country.id, 0]));
}

export function calculateMonthlyDebtInterest(
  principal: number,
  rate: number = MONTHLY_DEBT_INTEREST_RATE,
): number {
  if (!Number.isSafeInteger(principal) || principal <= 0 || !Number.isFinite(rate) || rate <= 0) {
    return 0;
  }
  return Math.max(1, Math.round(principal * rate));
}

export interface MonthlyDebtInterestCharge {
  countryId: string;
  previousDebt: number;
  nextDebt: number;
  interest: number;
  paidFromGold: number;
  addedToDebt: number;
}

export interface MonthlyDebtInterestResult {
  applied: boolean;
  debts: Record<string, number>;
  gold: number;
  totalInterest: number;
  paidFromGold: number;
  addedToDebt: number;
  charges: MonthlyDebtInterestCharge[];
}

export function applyMonthlyDebtInterest(input: {
  debts: Record<string, number>;
  gold: number;
  monthsElapsed?: number;
  rate?: number;
}): MonthlyDebtInterestResult {
  const months = Number.isSafeInteger(input.monthsElapsed) ? Math.max(0, input.monthsElapsed ?? 0) : 0;
  const rate = input.rate ?? MONTHLY_DEBT_INTEREST_RATE;
  let remainingGold = Number.isFinite(input.gold) ? Math.max(0, Math.floor(input.gold)) : 0;

  if (months <= 0) {
    return {
      applied: false,
      debts: input.debts,
      gold: remainingGold,
      totalInterest: 0,
      paidFromGold: 0,
      addedToDebt: 0,
      charges: [],
    };
  }

  const nextDebts = { ...input.debts };
  const activeCountryIds = Object.keys(nextDebts).filter(id => nextDebts[id] > 0);
  if (activeCountryIds.length === 0) {
    return {
      applied: false,
      debts: input.debts,
      gold: remainingGold,
      totalInterest: 0,
      paidFromGold: 0,
      addedToDebt: 0,
      charges: [],
    };
  }

  const previousByCountry: Record<string, number> = {};
  const totalInterestByCountry: Record<string, number> = {};
  const paidByCountry: Record<string, number> = {};
  const addedByCountry: Record<string, number> = {};

  for (const id of activeCountryIds) {
    previousByCountry[id] = nextDebts[id];
    totalInterestByCountry[id] = 0;
    paidByCountry[id] = 0;
    addedByCountry[id] = 0;
  }

  let totalInterest = 0;
  let paidFromGold = 0;
  let addedToDebt = 0;

  for (let m = 0; m < months; m += 1) {
    for (const id of activeCountryIds) {
      const principal = nextDebts[id];
      const monthly = calculateMonthlyDebtInterest(principal, rate);
      if (monthly <= 0) continue;
      const cashPaid = Math.min(remainingGold, monthly);
      const capitalized = monthly - cashPaid;
      remainingGold -= cashPaid;
      nextDebts[id] = principal + capitalized;

      totalInterest += monthly;
      paidFromGold += cashPaid;
      addedToDebt += capitalized;
      totalInterestByCountry[id] += monthly;
      paidByCountry[id] += cashPaid;
      addedByCountry[id] += capitalized;
    }
  }

  if (totalInterest === 0) {
    return {
      applied: false,
      debts: input.debts,
      gold: remainingGold,
      totalInterest: 0,
      paidFromGold: 0,
      addedToDebt: 0,
      charges: [],
    };
  }

  const charges: MonthlyDebtInterestCharge[] = activeCountryIds
    .filter(id => totalInterestByCountry[id] > 0)
    .map(id => ({
      countryId: id,
      previousDebt: previousByCountry[id],
      nextDebt: nextDebts[id],
      interest: totalInterestByCountry[id],
      paidFromGold: paidByCountry[id],
      addedToDebt: addedByCountry[id],
    }));

  return {
    applied: true,
    debts: nextDebts,
    gold: remainingGold,
    totalInterest,
    paidFromGold,
    addedToDebt,
    charges,
  };
}

export function changeCountryDebt(debts: Record<string, number>, countryId: string, gold: number, amount: number, action: 'borrow' | 'repay') {
  const debt = debts[countryId];
  if (debt === undefined) return { ok: false as const, error: '未找到该国债务账簿。' };
  if (!Number.isSafeInteger(amount) || amount <= 0) return { ok: false as const, error: '金额须为正整数。' };
  if (action === 'repay' && amount > debt) return { ok: false as const, error: '还款金额超过未偿债务。' };
  if (action === 'repay' && amount > gold) return { ok: false as const, error: '黄金不足，无法偿还。' };
  const nextDebt = debt + (action === 'borrow' ? amount : -amount);
  const nextGold = gold + (action === 'borrow' ? amount : -amount);
  if (!Number.isSafeInteger(nextDebt) || !Number.isSafeInteger(nextGold)) return { ok: false as const, error: '金额过大。' };
  return { ok: true as const, debts: { ...debts, [countryId]: nextDebt }, gold: nextGold };
}