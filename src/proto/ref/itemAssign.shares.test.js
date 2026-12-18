import { describe, expect, it } from 'vitest';
import { buildSettlementBoard, expenseAllocation, personOwed } from './refShares';

const people = ['共同', 'OSCAR', 'BARBIE'];
const round = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, Math.round(v * 100) / 100]));

function bill(overrides = {}) {
  return {
    id: 'doutor',
    store: '羅讀客',
    currency: 'JPY',
    originalAmount: 2110,
    hkdAmount: 105.5,
    payer: '共付',
    assignedTo: '共同',
    items: [
      { name: 'M號米蘭套餐', price: 1120 },
      { name: 'S號冰拿鐵', price: 400 },
      { name: '大豆肉三明治', price: 590 },
    ],
    ...overrides,
  };
}

describe('per-item receipt assignment math', () => {
  it('keeps old bills without item assignees on the card assignee', () => {
    expect(expenseAllocation(bill(), people)).toEqual({ 共同: 105.5 });
    expect(expenseAllocation(bill({ assignedTo: 'OSCAR' }), people)).toEqual({ OSCAR: 105.5 });
    expect(expenseAllocation(bill({ assignedTo: 'OSCAR', items: [{ name: 'a', price: 2110, assignedTo: '' }] }), people))
      .toEqual({ OSCAR: 105.5 });
  });

  it('splits a 共同 bill with OSCAR, BARBIE and 共同 items by item price share', () => {
    const e = bill({
      items: [
        { name: 'M號米蘭套餐', price: 1120, assignedTo: 'OSCAR' },
        { name: 'S號冰拿鐵', price: 400, assignedTo: 'BARBIE' },
        { name: '大豆肉三明治', price: 590 },
      ],
    });
    expect(round(expenseAllocation(e, people))).toEqual({ OSCAR: 56, BARBIE: 20, 共同: 29.5 });
    expect(round(personOwed(e, people))).toEqual({ OSCAR: 70.75, BARBIE: 34.75 });
  });

  it('shares an item explicitly marked 共同 even when the card is assigned to OSCAR', () => {
    const e = bill({
      currency: 'HKD',
      originalAmount: 1000,
      hkdAmount: 1000,
      payer: 'BARBIE',
      assignedTo: 'OSCAR',
      items: [
        { name: 'shared', price: 400, assignedTo: '共同' },
        { name: 'follows card', price: 600 },
      ],
    });
    expect(round(expenseAllocation(e, people))).toEqual({ 共同: 400, OSCAR: 600 });
    expect(round(personOwed(e, people))).toEqual({ OSCAR: 800, BARBIE: 200 });
  });

  it('uses priceActual over price and ignores quantity', () => {
    const e = bill({
      currency: 'HKD',
      originalAmount: 950,
      hkdAmount: 950,
      payer: 'BARBIE',
      items: [
        { name: 'a', price: 500, quantity: 2, priceActual: 450, assignedTo: 'OSCAR' },
        { name: 'b', price: 500 },
      ],
    });
    expect(round(expenseAllocation(e, people))).toEqual({ OSCAR: 450, 共同: 500 });
    expect(round(personOwed(e, people))).toEqual({ OSCAR: 700, BARBIE: 250 });
  });

  it('settleUp reflects the per-item split of the 羅讀客 bill', () => {
    const e = bill({
      items: [
        { name: 'M號米蘭套餐', price: 1120, assignedTo: 'OSCAR' },
        { name: 'S號冰拿鐵', price: 400, assignedTo: 'BARBIE' },
        { name: '大豆肉三明治', price: 590 },
      ],
    });
    const result = buildSettlementBoard([e], people, null, []);
    expect(JSON.stringify(result)).toContain('18');
  });
});
