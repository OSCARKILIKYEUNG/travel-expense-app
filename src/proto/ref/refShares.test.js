import { describe, expect, it } from 'vitest';
import { getExchangeRate } from '../../utils/currency';
import { createRefTrip } from './mockRefTrip';
import { assigneeSplit, categorySplit, paymentSplit, settleUp } from './refCharts';
import { ledgerTotalSummary } from './refLedgerTotal';
import { filterExpenses } from './refLogic';
import {
  JOINT_PAYER,
  buildSettlementBoard,
  expenseAllocation,
  expenseSharesBetween,
  isExcludedFromSplit,
  isExpenseSettled,
  isJointPayer,
  paidCredits,
  assignWholeBill,
  personOwed,
  resolvePayer,
  settlementBreakdown,
  transfersForPending,
} from './refShares';

const peopleA = ['共同', 'A', 'B'];
const expensesA = [
  { id: 1, hkdAmount: 300, assignedTo: '共同', payer: 'A' },
  { id: 2, hkdAmount: 100, assignedTo: 'A', payer: 'B' },
  { id: 3, hkdAmount: 200, assignedTo: 'B', payer: 'B' },
  { id: 4, hkdAmount: 60, assignedTo: '', payer: '' },
  {
    id: 5,
    hkdAmount: 90,
    assignedTo: '共同',
    payer: 'A',
    items: [{ price: 30, assignedTo: 'B' }, { price: 60 }],
  },
];

const peopleB = ['人物A', '1'];
const expensesB = [
  { id: 1, hkdAmount: 500, assignedTo: '', payer: '人物A' },
  { id: 2, hkdAmount: 100, assignedTo: '', payer: '' },
  { id: 3, hkdAmount: 300, assignedTo: '共同', payer: '人物A' },
  {
    id: 4,
    hkdAmount: 80,
    assignedTo: '',
    payer: '1',
    items: [{ price: 80, assignedTo: '1' }],
  },
];

function expectAllocationInvariants(expenses, people, rates = null) {
  for (const expense of expenses) {
    const buckets = expenseAllocation(expense, people, rates);
    const bucketSum = Object.values(buckets).reduce((sum, n) => sum + n, 0);
    expect(bucketSum).toBe(expense.hkdAmount);
    const owed = personOwed(expense, people, rates);
    const owedSum = Object.values(owed).reduce((sum, n) => sum + n, 0);
    expect(owedSum).toBe(expense.hkdAmount);
  }
}

function personTotal(expenses, people, person, rates = null) {
  const shown = filterExpenses(expenses, { person }, people);
  return ledgerTotalSummary({
    shown,
    all: expenses,
    person,
    people,
    exchangeRates: rates,
  }).hkd;
}

describe('settlement allocation (brief a)', () => {
  it('settles A paid 450 owed 310 and B paid 300 owed 440, transfer 140', () => {
    expectAllocationInvariants(expensesA, peopleA, null);
    expect(() => settleUp(expensesA, peopleA, null)).not.toThrow();
    expect(() => assigneeSplit(expensesA, peopleA, null)).not.toThrow();
    expect(getExchangeRate('JPY', null)).toBe(1);
    expect(getExchangeRate('JPY', undefined)).toBe(1);

    const settled = settleUp(expensesA, peopleA, null);
    expect(settled.rows).toEqual([
      { person: 'A', paid: 450, owed: 310, repaid: 0, received: 0, net: 140, remaining: 140 },
      { person: 'B', paid: 300, owed: 440, repaid: 0, received: 0, net: -140, remaining: -140 },
    ]);
    expect(settled.transfers).toEqual([{ from: 'B', to: 'A', amount: 140 }]);

    const split = assigneeSplit(expensesA, peopleA, null);
    expect(split.total).toBe(750);
    expect(split.rows.map((row) => [row.person, row.total])).toEqual([
      ['共同', 420],
      ['A', 100],
      ['B', 230],
    ]);
    expect(split.rows.reduce((sum, row) => sum + row.total, 0)).toBe(750);
    expect(split.shares).toEqual([
      { person: 'A', share: 310 },
      { person: 'B', share: 440 },
    ]);
  });

  it('ledger payer and person totals match the settlement buckets', () => {
    const payerA = filterExpenses(expensesA, { payer: 'A' }, peopleA);
    expect(payerA.map((e) => e.id)).toEqual([1, 4, 5]);
    expect(
      ledgerTotalSummary({ shown: payerA, all: expensesA, person: '全部', people: peopleA, exchangeRates: null }).hkd,
    ).toBe(450);

    const payerB = filterExpenses(expensesA, { payer: 'B' }, peopleA);
    expect(payerB.map((e) => e.id)).toEqual([2, 3]);
    expect(
      ledgerTotalSummary({ shown: payerB, all: expensesA, person: '全部', people: peopleA, exchangeRates: null }).hkd,
    ).toBe(300);

    const shared = personTotal(expensesA, peopleA, '共同', null);
    const a = personTotal(expensesA, peopleA, 'A', null);
    const b = personTotal(expensesA, peopleA, 'B', null);
    expect(shared).toBe(420);
    expect(a).toBe(100);
    expect(b).toBe(230);
    expect(shared + a + b).toBe(750);
  });
});

describe('settlement allocation (brief b)', () => {
  it('blank assignee stays 共同 and blank payer falls back to the first participant', () => {
    expectAllocationInvariants(expensesB, peopleB, null);

    const settled = settleUp(expensesB, peopleB, null);
    expect(settled.rows).toEqual([
      { person: '人物A', paid: 900, owed: 450, repaid: 0, received: 0, net: 450, remaining: 450 },
      { person: '1', paid: 80, owed: 530, repaid: 0, received: 0, net: -450, remaining: -450 },
    ]);
    expect(settled.transfers).toEqual([{ from: '1', to: '人物A', amount: 450 }]);

    const split = assigneeSplit(expensesB, peopleB, null);
    expect(split.rows.map((row) => [row.person, row.total])).toEqual([
      ['共同', 900],
      ['人物A', 0],
      ['1', 80],
    ]);
    expect(split.shares).toEqual([
      { person: '人物A', share: 450 },
      { person: '1', share: 530 },
    ]);

    const payer = filterExpenses(expensesB, { payer: '人物A' }, peopleB);
    expect(payer.map((e) => e.id)).toEqual([1, 2, 3]);
    expect(
      ledgerTotalSummary({
        shown: payer,
        all: expensesB,
        person: '全部',
        people: peopleB,
        exchangeRates: null,
      }).hkd,
    ).toBe(900);

    expect(personTotal(expensesB, peopleB, '共同', null)).toBe(900);
    expect(personTotal(expensesB, peopleB, '人物A', null)).toBe(0);
    expect(personTotal(expensesB, peopleB, '1', null)).toBe(80);
    expect(900 + 0 + 80).toBe(980);
  });
});

describe('settlementBreakdown', () => {
  it('breaks down paid and owed lines for peopleA/expensesA and matches settleUp totals', () => {
    const settled = settleUp(expensesA, peopleA, null);
    const rowA = settled.rows.find((r) => r.person === 'A');
    const rowB = settled.rows.find((r) => r.person === 'B');

    const breakdownA = settlementBreakdown(expensesA, peopleA, null, 'A');
    expect(breakdownA.person).toBe('A');
    expect(breakdownA.paidTotal).toBe(450);
    expect(breakdownA.owedTotal).toBe(310);
    expect(breakdownA.net).toBe(140);
    expect(breakdownA.paidTotal).toBe(rowA.paid);
    expect(breakdownA.owedTotal).toBe(rowA.owed);
    expect(breakdownA.net).toBe(rowA.net);
    expect(breakdownA.paidLines.map((l) => ({ id: l.id, hkd: l.hkd, blankPayer: l.blankPayer }))).toEqual([
      { id: 1, hkd: 300, blankPayer: false },
      { id: 4, hkd: 60, blankPayer: true },
      { id: 5, hkd: 90, blankPayer: false },
    ]);
    // Expense 3 is assigned to B (A owes 0), so it is skipped in A's owedLines
    expect(breakdownA.owedLines.map((l) => ({ id: l.id, own: l.own, sharedPart: l.sharedPart, sharedCount: l.sharedCount, total: l.total }))).toEqual([
      { id: 1, own: 0, sharedPart: 300, sharedCount: 2, total: 150 },
      { id: 2, own: 100, sharedPart: 0, sharedCount: 2, total: 100 },
      { id: 4, own: 0, sharedPart: 60, sharedCount: 2, total: 30 },
      { id: 5, own: 0, sharedPart: 60, sharedCount: 2, total: 30 },
    ]);

    const breakdownB = settlementBreakdown(expensesA, peopleA, null, 'B');
    expect(breakdownB.person).toBe('B');
    expect(breakdownB.paidTotal).toBe(300);
    expect(breakdownB.owedTotal).toBe(440);
    expect(breakdownB.net).toBe(-140);
    expect(breakdownB.paidTotal).toBe(rowB.paid);
    expect(breakdownB.owedTotal).toBe(rowB.owed);
    expect(breakdownB.net).toBe(rowB.net);
    expect(breakdownB.paidLines.map((l) => ({ id: l.id, hkd: l.hkd, blankPayer: l.blankPayer }))).toEqual([
      { id: 2, hkd: 100, blankPayer: false },
      { id: 3, hkd: 200, blankPayer: false },
    ]);
    // Expense 2 is assigned to A (B owes 0), so it is skipped in B's owedLines
    expect(breakdownB.owedLines.map((l) => ({ id: l.id, own: l.own, sharedPart: l.sharedPart, sharedCount: l.sharedCount, total: l.total }))).toEqual([
      { id: 1, own: 0, sharedPart: 300, sharedCount: 2, total: 150 },
      { id: 3, own: 200, sharedPart: 0, sharedCount: 2, total: 200 },
      { id: 4, own: 0, sharedPart: 60, sharedCount: 2, total: 30 },
      { id: 5, own: 30, sharedPart: 60, sharedCount: 2, total: 60 },
    ]);
  });

  it('breaks down paid and owed lines for peopleB/expensesB and marks blank-payer expense on 人物A', () => {
    const settled = settleUp(expensesB, peopleB, null);
    const rowPersonA = settled.rows.find((r) => r.person === '人物A');
    const rowOne = settled.rows.find((r) => r.person === '1');

    const breakdownPersonA = settlementBreakdown(expensesB, peopleB, null, '人物A');
    expect(breakdownPersonA.person).toBe('人物A');
    expect(breakdownPersonA.paidTotal).toBe(900);
    expect(breakdownPersonA.owedTotal).toBe(450);
    expect(breakdownPersonA.net).toBe(450);
    expect(breakdownPersonA.paidTotal).toBe(rowPersonA.paid);
    expect(breakdownPersonA.owedTotal).toBe(rowPersonA.owed);
    expect(breakdownPersonA.net).toBe(rowPersonA.net);
    expect(breakdownPersonA.paidLines.map((l) => ({ id: l.id, hkd: l.hkd, blankPayer: l.blankPayer }))).toEqual([
      { id: 1, hkd: 500, blankPayer: false },
      { id: 2, hkd: 100, blankPayer: true },
      { id: 3, hkd: 300, blankPayer: false },
    ]);
    expect(breakdownPersonA.owedLines.map((l) => ({ id: l.id, total: l.total }))).toEqual([
      { id: 1, total: 250 },
      { id: 2, total: 50 },
      { id: 3, total: 150 },
    ]);

    const breakdownOne = settlementBreakdown(expensesB, peopleB, null, '1');
    expect(breakdownOne.person).toBe('1');
    expect(breakdownOne.paidTotal).toBe(80);
    expect(breakdownOne.owedTotal).toBe(530);
    expect(breakdownOne.net).toBe(-450);
    expect(breakdownOne.paidTotal).toBe(rowOne.paid);
    expect(breakdownOne.owedTotal).toBe(rowOne.owed);
    expect(breakdownOne.net).toBe(rowOne.net);
    expect(breakdownOne.paidLines.map((l) => ({ id: l.id, hkd: l.hkd, blankPayer: l.blankPayer }))).toEqual([
      { id: 4, hkd: 80, blankPayer: false },
    ]);
    expect(breakdownOne.owedLines.map((l) => ({ id: l.id, own: l.own, sharedPart: l.sharedPart, total: l.total }))).toEqual([
      { id: 1, own: 0, sharedPart: 500, total: 250 },
      { id: 2, own: 0, sharedPart: 100, total: 50 },
      { id: 3, own: 0, sharedPart: 300, total: 150 },
      { id: 4, own: 80, sharedPart: 0, total: 80 },
    ]);
  });
});

describe('joint payer 共付', () => {
  const pair = ['共同', 'Oscar', 'Barbie'];

  function sums(expenses, people) {
    const settled = settleUp(expenses, people, null);
    return {
      paid: settled.rows.reduce((s, r) => s + r.paid, 0),
      owed: settled.rows.reduce((s, r) => s + r.owed, 0),
      settled,
    };
  }

  it('keeps 共付 as its own resolvePayer bucket and still falls back blank / 共同 / unknown', () => {
    expect(JOINT_PAYER).toBe('共付');
    expect(isJointPayer(' 共付 ')).toBe(true);
    expect(resolvePayer({ payer: '共付' }, pair)).toBe('共付');
    expect(resolvePayer({ payer: ' 共付 ' }, pair)).toBe('共付');
    expect(resolvePayer({ payer: '' }, pair)).toBe('Oscar');
    expect(resolvePayer({ payer: '共同' }, pair)).toBe('Oscar');
    expect(resolvePayer({ payer: 'Ghost' }, pair)).toBe('Oscar');
    expect(resolvePayer({ payer: '共付' }, ['共同'])).toBe('共付');
    expect(paidCredits({ payer: '共付', hkdAmount: 40 }, ['共同'])).toEqual([]);
  });

  it('共付 + 共同 nets to 0 and credits each participant total/N', () => {
    const expenses = [{ id: 'e', hkdAmount: 100, payer: '共付', assignedTo: '共同' }];
    const { paid, owed, settled } = sums(expenses, pair);
    expect(paid).toBe(owed);
    expect(paid).toBe(100);
    expect(settled.rows).toEqual([
      { person: 'Oscar', paid: 50, owed: 50, repaid: 0, received: 0, net: 0, remaining: 0 },
      { person: 'Barbie', paid: 50, owed: 50, repaid: 0, received: 0, net: 0, remaining: 0 },
    ]);
    expect(settled.transfers).toEqual([]);
    const oscar = settlementBreakdown(expenses, pair, null, 'Oscar');
    expect(oscar.paidLines).toEqual([
      {
        id: 'e',
        title: '',
        date: '',
        hkd: 50,
        blankPayer: false,
        jointPayer: true,
        share: 2,
      },
    ]);
  });

  it('共付 + one assignee makes that person owe the other half', () => {
    const expenses = [{ id: 'e', hkdAmount: 100, payer: '共付', assignedTo: 'Oscar' }];
    const { paid, owed, settled } = sums(expenses, pair);
    expect(paid).toBe(owed);
    expect(settled.rows).toEqual([
      { person: 'Oscar', paid: 50, owed: 100, repaid: 0, received: 0, net: -50, remaining: -50 },
      { person: 'Barbie', paid: 50, owed: 0, repaid: 0, received: 0, net: 50, remaining: 50 },
    ]);
    expect(settled.transfers).toEqual([{ from: 'Oscar', to: 'Barbie', amount: 50 }]);
  });

  it('共付 + mixed item assignees keeps paid and owed sums equal', () => {
    const people = ['共同', 'A', 'B'];
    const expenses = [{
      id: 5,
      hkdAmount: 90,
      assignedTo: '共同',
      payer: '共付',
      items: [{ price: 30, assignedTo: 'B' }, { price: 60 }],
    }];
    const { paid, owed, settled } = sums(expenses, people);
    expect(paid).toBe(owed);
    expect(paid).toBe(90);
    expect(settled.rows.find((r) => r.person === 'A')).toMatchObject({ paid: 45, owed: 30, net: 15 });
    expect(settled.rows.find((r) => r.person === 'B')).toMatchObject({ paid: 45, owed: 60, net: -15 });
    const line = settlementBreakdown(expenses, people, null, 'B').paidLines[0];
    expect(line).toMatchObject({ hkd: 45, blankPayer: false, jointPayer: true, share: 2 });
  });

  it('single participant 共付 means that person paid the whole amount', () => {
    const people = ['共同', 'Oscar'];
    const expenses = [{ id: 's', hkdAmount: 80, payer: '共付', assignedTo: '共同' }];
    const { paid, owed, settled } = sums(expenses, people);
    expect(paid).toBe(owed);
    expect(settled.rows).toEqual([
      { person: 'Oscar', paid: 80, owed: 80, repaid: 0, received: 0, net: 0, remaining: 0 },
    ]);
    expect(settlementBreakdown(expenses, people, null, 'Oscar').paidLines[0]).toMatchObject({
      hkd: 80,
      blankPayer: false,
      jointPayer: true,
      share: 1,
    });
  });

  it('does not put 共付 expenses in a person payer filter', () => {
    const people = ['共同', 'A', 'B'];
    const list = [
      { id: 1, payer: '共付', hkdAmount: 10, assignedTo: '共同', store: 'j' },
      { id: 2, payer: 'A', hkdAmount: 10, assignedTo: 'A', store: 'a' },
      { id: 3, payer: '', hkdAmount: 10, assignedTo: '共同', store: 'b' },
    ];
    expect(filterExpenses(list, { payer: '共付' }, people).map((e) => e.id)).toEqual([1]);
    expect(filterExpenses(list, { payer: 'A' }, people).map((e) => e.id)).toEqual([2, 3]);
    expect(filterExpenses(list, { payer: 'B' }, people).map((e) => e.id)).toEqual([]);
  });
});

describe('expenseSharesBetween', () => {
  const people = ['共同', 'A', 'B'];

  it('lists a shared split, a single-person assignee, and an item-level share, and skips blank ids and amounts that round to 0', () => {
    const expenses = [
      { id: 'shared', store: '拉麵', date: '2026-10-22', hkdAmount: 200, assignedTo: '共同', payer: 'B' },
      { id: 'solo', store: '壽司', date: '2026年10月5日', hkdAmount: 772, assignedTo: 'A', payer: 'B' },
      {
        id: 'lines',
        store: '雜貨',
        date: '2026-10-21',
        hkdAmount: 90,
        assignedTo: '共同',
        payer: 'A',
        items: [{ price: 30, assignedTo: 'B' }, { price: 60 }],
      },
      { store: '無編號', hkdAmount: 80, assignedTo: 'A', payer: 'B' },
      { id: 'dust', store: '零頭', hkdAmount: 0.4, assignedTo: 'A', payer: 'B' },
      { id: '   ', store: '空白編號', hkdAmount: 40, assignedTo: 'A', payer: 'B' },
    ];

    const aOwesB = expenseSharesBetween(expenses, people, null, 'A', 'B', []);
    expect(aOwesB.map((row) => [row.expenseId, row.amountHKD, row.title, row.dateKey, row.payer, row.settled])).toEqual([
      ['shared', 100, '拉麵', '2026-10-22', 'B', false],
      ['solo', 772, '壽司', '2026-10-05', 'B', false],
    ]);
    expect(aOwesB[0]).toMatchObject({ debtor: 'A', creditor: 'B', expense: expenses[0] });
    expect(aOwesB[0].settlementId).toBeUndefined();

    const bOwesA = expenseSharesBetween(expenses, people, null, 'B', 'A', []);
    expect(bOwesA.map((row) => [row.expenseId, row.amountHKD, row.title])).toEqual([
      ['lines', 60, '雜貨'],
    ]);
    expect(expenseSharesBetween(expenses, people, null, 'A', 'A', [])).toEqual([]);
  });

  it('marks a share settled only when expenseId, from, and to all match', () => {
    const expenses = [
      { id: 2, store: '咖啡', date: '2026-10-19', hkdAmount: 50, assignedTo: 'A', payer: 'B' },
    ];
    const linked = { id: 'stl-coffee', expenseId: '2', from: 'A', to: 'B', hkdAmount: 50 };
    const wrongWay = { id: 'stl-flip', expenseId: 2, from: 'B', to: 'A', hkdAmount: 50 };
    const unlinked = { id: 'stl-net', from: 'A', to: 'B', hkdAmount: 50 };

    expect(isExpenseSettled(2, 'A', 'B', [linked])).toBe(linked);
    expect(isExpenseSettled('2', 'B', 'A', [linked])).toBeNull();
    expect(isExpenseSettled(2, 'A', 'B', [unlinked])).toBeNull();
    expect(isExpenseSettled(2, 'A', 'B', [wrongWay])).toBeNull();

    const [share] = expenseSharesBetween(expenses, people, null, 'A', 'B', [linked]);
    expect(share.settled).toBe(true);
    expect(share.settlementId).toBe('stl-coffee');
    expect(expenseSharesBetween(expenses, people, null, 'A', 'B', [unlinked])[0].settled).toBe(false);
  });

  it('settling one expense updates the net and can flip direction; removing that settlement restores it', () => {
    const expenses = [
      { id: 'big', store: '大單', date: '2026-10-21', hkdAmount: 200, assignedTo: 'A', payer: 'B' },
      { id: 'small', store: '小單', date: '2026-10-22', hkdAmount: 80, assignedTo: 'B', payer: 'A' },
    ];
    const before = settleUp(expenses, people, null, []);
    expect(before.transfers).toEqual([{ from: 'A', to: 'B', amount: 120 }]);

    const [big] = expenseSharesBetween(expenses, people, null, 'A', 'B', []);
    expect(big.amountHKD).toBe(200);
    expect(big.settled).toBe(false);

    const settlement = {
      id: 'stl-big',
      from: 'A',
      to: 'B',
      expenseId: 'big',
      hkdAmount: big.amountHKD,
      amount: big.amountHKD,
    };
    const after = settleUp(expenses, people, null, [settlement]);
    expect(after.rows.find((row) => row.person === 'A').net).toBe(80);
    expect(after.transfers).toEqual([{ from: 'B', to: 'A', amount: 80 }]);
    expect(expenseSharesBetween(expenses, people, null, 'A', 'B', [settlement])[0].settled).toBe(true);
    expect(isExpenseSettled('big', 'A', 'B', [settlement])?.id).toBe('stl-big');

    const restored = settleUp(expenses, people, null, []);
    expect(restored.transfers).toEqual(before.transfers);
    expect(isExpenseSettled('big', 'A', 'B', [])).toBeNull();
    expect(expenseSharesBetween(expenses, people, null, 'A', 'B', [])[0].settled).toBe(false);
  });

  it('omits 共同 + 共付 in both directions because every participant nets to zero', () => {
    const pair = ['共同', 'Oscar', 'Barbie'];
    const expenses = [{
      id: 'even',
      store: '晚餐',
      date: '2026-10-21',
      hkdAmount: 100,
      payer: '共付',
      assignedTo: '共同',
    }];
    expect(expenseSharesBetween(expenses, pair, null, 'Oscar', 'Barbie', [])).toEqual([]);
    expect(expenseSharesBetween(expenses, pair, null, 'Barbie', 'Oscar', [])).toEqual([]);
  });

  it('lists half of a personal 共付 expense as owed to the other member', () => {
    const pair = ['共同', 'Oscar', 'Barbie'];
    const expenses = [{
      id: 'lunch',
      store: '午餐',
      date: '2026-10-21',
      hkdAmount: 100,
      payer: '共付',
      assignedTo: 'Oscar',
    }];
    const [row] = expenseSharesBetween(expenses, pair, null, 'Oscar', 'Barbie', []);
    expect(row).toMatchObject({
      expenseId: 'lunch',
      title: '午餐',
      dateKey: '2026-10-21',
      payer: JOINT_PAYER,
      debtor: 'Oscar',
      creditor: 'Barbie',
      amountHKD: 50,
      settled: false,
    });
    expect(row.settlementId).toBeUndefined();
    expect(expenseSharesBetween(expenses, pair, null, 'Barbie', 'Oscar', [])).toEqual([]);
  });

  it('marks that 共付 row settled only when expenseId, from, and to match', () => {
    const pair = ['共同', 'Oscar', 'Barbie'];
    const expenses = [{
      id: 'lunch',
      store: '午餐',
      hkdAmount: 100,
      payer: ' 共付 ',
      assignedTo: 'Oscar',
    }];
    const settlement = {
      id: 'stl-lunch',
      expenseId: 'lunch',
      from: 'Oscar',
      to: 'Barbie',
      hkdAmount: 50,
    };
    const wrongWay = { id: 'stl-flip', expenseId: 'lunch', from: 'Barbie', to: 'Oscar', hkdAmount: 50 };
    const [settled] = expenseSharesBetween(expenses, pair, null, 'Oscar', 'Barbie', [settlement]);
    expect(settled.settled).toBe(true);
    expect(settled.settlementId).toBe('stl-lunch');
    expect(settled.payer).toBe(JOINT_PAYER);
    expect(settled.amountHKD).toBe(50);
    expect(isExpenseSettled('lunch', 'Oscar', 'Barbie', [settlement])?.id).toBe('stl-lunch');
    expect(expenseSharesBetween(expenses, pair, null, 'Oscar', 'Barbie', [wrongWay])[0].settled).toBe(false);
    expect(expenseSharesBetween(expenses, pair, null, 'Barbie', 'Oscar', [settlement])).toEqual([]);
  });

  it('splits a personal 共付 expense of 90 across the other two participants', () => {
    const trio = ['共同', 'A', 'B', 'C'];
    const expenses = [{ id: 'ticket', store: '門票', hkdAmount: 90, payer: '共付', assignedTo: 'A' }];
    expect(expenseSharesBetween(expenses, trio, null, 'A', 'B', [])[0]).toMatchObject({
      expenseId: 'ticket',
      payer: JOINT_PAYER,
      debtor: 'A',
      creditor: 'B',
      amountHKD: 30,
    });
    expect(expenseSharesBetween(expenses, trio, null, 'A', 'C', [])[0]).toMatchObject({
      payer: JOINT_PAYER,
      debtor: 'A',
      creditor: 'C',
      amountHKD: 30,
    });
    expect(expenseSharesBetween(expenses, trio, null, 'B', 'A', [])).toEqual([]);
    expect(expenseSharesBetween(expenses, trio, null, 'B', 'C', [])).toEqual([]);
    expect(expenseSharesBetween(expenses, trio, null, 'C', 'A', [])).toEqual([]);
  });

  it('uses each creditor surplus as the share of a 共付 item-level debt', () => {
    const pair = ['共同', 'A', 'B'];
    const twoPerson = [{
      id: 'lines',
      hkdAmount: 90,
      assignedTo: '共同',
      payer: '共付',
      items: [{ price: 30, assignedTo: 'B' }, { price: 60 }],
    }];
    expect(expenseSharesBetween(twoPerson, pair, null, 'B', 'A', [])[0]).toMatchObject({
      expenseId: 'lines',
      payer: JOINT_PAYER,
      debtor: 'B',
      creditor: 'A',
      amountHKD: 15,
    });
    expect(expenseSharesBetween(twoPerson, pair, null, 'A', 'B', [])).toEqual([]);

    const trio = ['共同', 'A', 'B', 'C'];
    const mixed = [{
      id: 'mix',
      hkdAmount: 90,
      assignedTo: '共同',
      payer: '共付',
      items: [{ price: 30, assignedTo: 'B' }, { price: 60 }],
    }];
    expect(expenseSharesBetween(mixed, trio, null, 'B', 'A', [])[0].amountHKD).toBe(10);
    expect(expenseSharesBetween(mixed, trio, null, 'B', 'C', [])[0].amountHKD).toBe(10);
    expect(expenseSharesBetween(mixed, trio, null, 'A', 'B', [])).toEqual([]);
    expect(expenseSharesBetween(mixed, trio, null, 'A', 'C', [])).toEqual([]);

    const uneven = [{
      id: 'uneven',
      hkdAmount: 120,
      assignedTo: '共同',
      payer: '共付',
      items: [{ price: 90, assignedTo: 'A' }, { price: 30, assignedTo: 'B' }],
    }];
    expect(expenseSharesBetween(uneven, trio, null, 'A', 'B', [])[0].amountHKD).toBe(10);
    expect(expenseSharesBetween(uneven, trio, null, 'A', 'C', [])[0].amountHKD).toBe(40);
    expect(expenseSharesBetween(uneven, trio, null, 'B', 'C', [])).toEqual([]);
  });

  it('keeps single-payer and blank or 共同 payer fallback amounts and labels', () => {
    const expenses = [
      { id: 'paid-by-b', store: '拉麵', hkdAmount: 200, assignedTo: '共同', payer: 'B' },
      { id: 'blank', store: '自己', hkdAmount: 80, assignedTo: 'A', payer: '' },
      { id: 'shared-label', store: '咖啡', hkdAmount: 40, assignedTo: 'B', payer: '共同' },
      { id: 'joint-even', store: '均分', hkdAmount: 100, assignedTo: '共同', payer: '共付' },
      { id: 'unknown', store: '未知', hkdAmount: 30, assignedTo: 'B', payer: 'Ghost' },
    ];
    expect(expenseSharesBetween(expenses, people, null, 'A', 'B', []).map((row) => (
      [row.expenseId, row.amountHKD, row.payer]
    ))).toEqual([
      ['paid-by-b', 100, 'B'],
    ]);
    expect(expenseSharesBetween(expenses, people, null, 'B', 'A', []).map((row) => (
      [row.expenseId, row.amountHKD, row.payer]
    ))).toEqual([
      ['shared-label', 40, 'A'],
      ['unknown', 30, 'A'],
    ]);
  });
});

describe('excludeFromSplit', () => {
  const people = ['共同', 'A', 'B'];
  const meal = {
    id: 'meal',
    date: '2026-10-21',
    store: '壽司',
    category: '飲食',
    hkdAmount: 600,
    assignedTo: '共同',
    payer: 'B',
    payment: 'card',
  };
  const gift = {
    id: 'gift',
    date: '2026-10-20',
    store: '禮物',
    category: '購物',
    hkdAmount: 200,
    assignedTo: 'A',
    payer: 'B',
    payment: 'cash',
    excludeFromSplit: true,
  };

  it('drops excluded expenses from settleUp and breakdown while spending totals and chart shares still count them', () => {
    const expenses = [meal, gift];
    const up = settleUp(expenses, people);
    const byPerson = Object.fromEntries(up.rows.map((row) => [row.person, row]));
    expect(byPerson.A).toMatchObject({ paid: 0, owed: 300, repaid: 0, received: 0 });
    expect(byPerson.B).toMatchObject({ paid: 600, owed: 300 });
    expect(up.transfers).toEqual([{ from: 'A', to: 'B', amount: 300 }]);

    const included = settleUp([meal, { ...gift, excludeFromSplit: false }], people);
    expect(included.rows.find((row) => row.person === 'A').owed).toBe(500);
    const missing = { ...gift };
    delete missing.excludeFromSplit;
    expect(settleUp([meal, missing], people).rows.find((row) => row.person === 'A').owed).toBe(500);

    const breakdownA = settlementBreakdown(expenses, people, null, 'A');
    expect(breakdownA.paidTotal).toBe(0);
    expect(breakdownA.owedTotal).toBe(300);
    expect(breakdownA.owedLines.map((line) => line.id)).not.toContain('gift');

    expect(expenseSharesBetween(expenses, people, null, 'A', 'B', []).map((row) => row.expenseId)).toEqual(['meal']);
    expect(expenseSharesBetween([gift], people, null, 'A', 'B', [])).toEqual([]);
    expect(isExcludedFromSplit(gift)).toBe(true);
    expect(isExcludedFromSplit({ ...gift, excludeFromSplit: false })).toBe(false);
    expect(isExcludedFromSplit(meal)).toBe(false);

    expect(paymentSplit(expenses).total).toBe(800);
    expect(categorySplit(expenses).reduce((sum, row) => sum + row.total, 0)).toBe(800);
    const assignee = assigneeSplit(expenses, people);
    expect(assignee.total).toBe(800);
    expect(assignee.shares.find((row) => row.person === 'A').share).toBe(500);
    expect(assignee.shares.find((row) => row.person === 'B').share).toBe(300);
    expect(ledgerTotalSummary({ shown: expenses, all: expenses }).hkd).toBe(800);
  });

  it('ignores a repayment linked to an excluded expense and still counts an unlinked repayment', () => {
    const expenses = [meal, gift];
    const linked = settleUp(expenses, people, null, [
      { from: 'A', to: 'B', hkdAmount: 200, expenseId: 'gift' },
    ]);
    expect(linked.rows.find((row) => row.person === 'A').repaid).toBe(0);
    expect(linked.transfers).toEqual([{ from: 'A', to: 'B', amount: 300 }]);

    const unlinked = settleUp(expenses, people, null, [
      { from: 'A', to: 'B', hkdAmount: 50 },
    ]);
    expect(unlinked.rows.find((row) => row.person === 'A').repaid).toBe(50);
    expect(unlinked.transfers).toEqual([{ from: 'A', to: 'B', amount: 250 }]);
  });

  it('applies unlinked repayments FIFO so the pending list stays consistent with settleUp', () => {
    const older = { id: 'old', date: '2026-10-01', store: '舊', hkdAmount: 100, assignedTo: 'A', payer: 'B' };
    const newer = { id: 'new', date: '2026-10-20', store: '新', hkdAmount: 80, assignedTo: 'A', payer: 'B' };
    const partialPool = [{ from: 'A', to: 'B', hkdAmount: 100 }];
    const partialUp = settleUp([older, newer], people, null, partialPool);
    const partialBoard = buildSettlementBoard([older, newer], people, null, partialPool, partialUp.rows);
    expect(partialBoard.handled.filter((row) => row.kind === 'covered').map((row) => row.expenseId)).toEqual(['old']);
    expect(partialBoard.pending.map((row) => [row.expenseId, row.amountHKD])).toEqual([['new', 80]]);
    expect(transfersForPending(partialBoard.pending, people)).toEqual(partialUp.transfers);

    const remainderPool = [{ from: 'A', to: 'B', hkdAmount: 40 }];
    const remainderUp = settleUp([older], people, null, remainderPool);
    const remainderBoard = buildSettlementBoard([older], people, null, remainderPool, remainderUp.rows);
    expect(remainderBoard.pending.map((row) => row.amountHKD)).toEqual([60]);
    expect(transfersForPending(remainderBoard.pending, people)).toEqual(remainderUp.transfers);

    const fullPool = [{ from: 'A', to: 'B', hkdAmount: 300 }];
    const fullUp = settleUp([meal], people, null, fullPool);
    const fullBoard = buildSettlementBoard([meal], people, null, fullPool, fullUp.rows);
    expect(fullBoard.pending).toEqual([]);
    expect(fullUp.transfers).toEqual([]);
    expect(fullBoard.handled.map((row) => row.kind)).toEqual(['covered']);

    const reversePool = [{ from: 'B', to: 'A', hkdAmount: 50 }];
    const reverseUp = settleUp([meal], people, null, reversePool);
    const reverseBoard = buildSettlementBoard([meal], people, null, reversePool, reverseUp.rows);
    expect(reverseBoard.pending).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'expense', expenseId: 'meal', amountHKD: 300 }),
      expect.objectContaining({ kind: 'credit', debtor: 'A', creditor: 'B', amountHKD: 50 }),
    ]));
    expect(transfersForPending(reverseBoard.pending, people)).toEqual(reverseUp.transfers);

    const joint = { id: 'joint', date: '2026-10-19', store: '均分', hkdAmount: 100, assignedTo: '共同', payer: '共付' };
    const jointUp = settleUp([joint], people);
    const jointBoard = buildSettlementBoard([joint], people, null, [], jointUp.rows);
    expect(jointBoard.pending).toEqual([]);
    expect(jointBoard.handled.map((row) => row.kind)).toEqual(['joint-zero']);

    const excludedUp = settleUp([gift], people);
    const excludedBoard = buildSettlementBoard([gift], people, null, [], excludedUp.rows);
    expect(excludedBoard.pending).toEqual([]);
    expect(excludedBoard.handled.map((row) => row.kind)).toEqual(['excluded']);
  });
});

describe('pending rounding stays on the expense rows', () => {
  function boardFor(expenses, people, settlements = []) {
    const up = settleUp(expenses, people, null, settlements);
    const board = buildSettlementBoard(expenses, people, null, settlements, up.rows);
    expect(board.pending.some((row) => row.kind === 'adjust')).toBe(false);
    expect(board.reconciled).toBe(true);
    expect(board.pending.every((row) => Number.isInteger(row.amountHKD) && row.amountHKD >= 1)).toBe(true);
    expect(transfersForPending(board.pending, people)).toEqual(up.transfers);
    return { up, board };
  }

  function payRow(row) {
    return [{
      from: row.debtor,
      to: row.creditor,
      hkdAmount: row.amountHKD,
      expenseId: row.expenseId,
    }];
  }

  it('matches the mock trip headline with no adjustment row, and still matches after paying any one row', () => {
    const trip = createRefTrip();
    const people = trip.settings.people;
    const { board } = boardFor(trip.expenses, people);
    const expenseRows = board.pending.filter((row) => row.kind === 'expense');
    expect(expenseRows.length).toBeGreaterThan(0);
    for (const row of expenseRows) {
      const next = boardFor(trip.expenses, people, payRow(row));
      expect(next.board.pending.some((item) => (
        item.kind === 'expense'
        && item.expenseId === row.expenseId
        && item.debtor === row.debtor
        && item.creditor === row.creditor
      ))).toBe(false);
    }
  });

  it('assigns extra dollars to the oldest rows when fractional parts tie', () => {
    const people = ['共同', 'A', 'B'];
    const expenses = [
      { id: 'a', date: '2026-10-01', store: '甲', hkdAmount: 21, assignedTo: '共同', payer: 'B' },
      { id: 'b', date: '2026-10-02', store: '乙', hkdAmount: 21, assignedTo: '共同', payer: 'B' },
      { id: 'c', date: '2026-10-03', store: '丙', hkdAmount: 21, assignedTo: '共同', payer: 'B' },
    ];
    const { up, board } = boardFor(expenses, people);
    expect(up.transfers).toEqual([{ from: 'A', to: 'B', amount: 32 }]);
    expect(board.pending.map((row) => [row.expenseId, row.amountHKD])).toEqual([
      ['c', 10],
      ['b', 11],
      ['a', 11],
    ]);
    const oldest = board.pending.find((row) => row.expenseId === 'a');
    const newest = board.pending.find((row) => row.expenseId === 'c');
    const afterOldest = boardFor(expenses, people, payRow(oldest));
    expect(afterOldest.up.transfers).toEqual([{ from: 'A', to: 'B', amount: 21 }]);
    expect(afterOldest.board.pending.map((row) => [row.expenseId, row.amountHKD])).toEqual([
      ['c', 10],
      ['b', 11],
    ]);
    const afterNewest = boardFor(expenses, people, payRow(newest));
    expect(afterNewest.up.transfers).toEqual([{ from: 'A', to: 'B', amount: 22 }]);
    expect(afterNewest.board.pending.map((row) => [row.expenseId, row.amountHKD])).toEqual([
      ['b', 11],
      ['a', 11],
    ]);
  });
});

describe('assignWholeBill', () => {
  it('sets assignedTo, removes item assignedTo overrides, and keeps payer', () => {
    const kept = { name: '茶', price: 200, sku: 'T-1' };
    const expense = {
      id: 'bill-1',
      store: '羅讀客',
      payer: 'BARBIE',
      assignedTo: '共同',
      hkdAmount: 105.5,
      sourceHash: 'hash-keep',
      items: [
        { name: '套餐', price: 1120, assignedTo: 'OSCAR' },
        kept,
        { name: '三明治', price: 590, assignedTo: '共同' },
      ],
    };
    const next = assignWholeBill(expense, 'OSCAR');
    expect(next).not.toBe(expense);
    expect(next.id).toBe('bill-1');
    expect(next.assignedTo).toBe('OSCAR');
    expect(next.payer).toBe('BARBIE');
    expect(next.sourceHash).toBe('hash-keep');
    expect(next.items[0]).toEqual({ name: '套餐', price: 1120 });
    expect(Object.prototype.hasOwnProperty.call(next.items[0], 'assignedTo')).toBe(false);
    expect(next.items[1]).toBe(kept);
    expect(next.items[2]).toEqual({ name: '三明治', price: 590 });
    expect(expense.items[0].assignedTo).toBe('OSCAR');
    expect(expense.assignedTo).toBe('共同');
    expect(expense.payer).toBe('BARBIE');

    const noItems = assignWholeBill({ id: 'x', payer: 'OSCAR', assignedTo: '共同' }, 'BARBIE');
    expect(noItems.items).toBeUndefined();
    expect(noItems.payer).toBe('OSCAR');
    expect(noItems.assignedTo).toBe('BARBIE');
  });
});

