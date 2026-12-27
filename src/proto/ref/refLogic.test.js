import { describe, expect, it } from 'vitest';
import { createRefTrip, REF_PEOPLE, REF_TODAY } from './mockRefTrip';
import { ledgerHash } from './refCharts';
import {
  buildAddHash,
  dayExpenses,
  dayStats,
  dayStrip,
  filterExpenses,
  fmtHKD,
  fmtHKDShort,
  formatFilterDateChip,
  groupLedger,
  parseRoute,
  personCounts,
  shortenTitle,
  undatedHint,
  zhDate,
} from './refLogic';

const trip = createRefTrip();

describe('ref routes (two-pane day view)', () => {
  it('opens the day on 行程手札 by default and maps the old overview pane to it', () => {
    expect(parseRoute('#day=2026-10-22')).toMatchObject({ screen: 'day', pane: 'itinerary', edit: false });
    expect(parseRoute('#day=2026-10-22&pane=overview').pane).toBe('itinerary');
    expect(parseRoute('#day=2026-10-22&pane=expenses').pane).toBe('expenses');
    expect(parseRoute('#day=2026-10-22&pane=itinerary&edit=1').edit).toBe(true);
  });
  it('parses add, ledger (with filter/focus params) and home', () => {
    expect(parseRoute('#add&date=2026-10-22&scan=1')).toEqual({ screen: 'add', date: '2026-10-22', scan: true, expenseId: null });
    expect(parseRoute('#ledger')).toEqual({
      screen: 'ledger',
      filters: { category: '全部', payment: '全部', payer: '全部', person: '全部' },
      focus: null,
    });
    expect(parseRoute('#ledger&cat=飲食&pay=card&payer=Oscar&person=阿明&focus=r9')).toEqual({
      screen: 'ledger',
      filters: { category: '飲食', payment: 'card', payer: 'Oscar', person: '阿明' },
      focus: 'r9',
    });
    expect(parseRoute('').screen).toBe('home');
  });
  it('builds day-view 掃描收據 / 記一筆 routes with the selected day iso (not REF_TODAY)', () => {
    const selectedIso = '2026-10-20';
    expect(selectedIso).not.toBe(REF_TODAY);
    const scanHash = buildAddHash({ scan: true, date: selectedIso });
    expect(parseRoute(scanHash)).toEqual({
      screen: 'add',
      date: '2026-10-20',
      scan: true,
      expenseId: null,
    });
    const manualHash = buildAddHash({ date: selectedIso });
    expect(parseRoute(manualHash)).toEqual({
      screen: 'add',
      date: '2026-10-20',
      scan: false,
      expenseId: null,
    });
  });
});

describe('display', () => {
  it('formats zh-HK dates instead of mm/dd/yyyy', () => {
    expect(zhDate('2026-10-22')).toBe('10月22日 週四');
    expect(zhDate('')).toBe('無日期');
  });
  it('shortens filter date chips so weekday stays in the full date label', () => {
    expect(formatFilterDateChip('2026-01-28')).toBe('1月28日');
    expect(formatFilterDateChip('2026-01-28', { lang: 'en' })).toBe('Jan 28');
  });
  it('keeps the day strip on one line by shortening the title, not the font', () => {
    expect(dayStrip({ n: 5, title: '富士山一日遊', hkd: 1086 })).toBe('Day 5・富士山一日遊・HKD $1,086');
    expect(shortenTitle('河口湖與富士五湖環湖巴士一日遊', 8)).toBe('河口湖與富士五…');
    expect(fmtHKD(11222)).toBe('HKD $11,222');
    expect(fmtHKDShort(1086)).toBe('$1,086');
  });
  it('splits the day total into scanned and manual', () => {
    expect(dayStats(trip.expenses, '2026-10-22')).toEqual({ count: 3, total: 1086, scanned: 2, manual: 1 });
  });
});

describe('ledger (帳本) and dayExpenses', () => {
  it('puts dated groups newest first and 無日期 last with unchanged subtotals', () => {
    const g = groupLedger(trip.expenses);
    expect(g[0].iso).toBe('2026-10-22');
    expect(g[0].total).toBe(1086);
    expect(g.slice(0, -1).map((x) => x.iso)).toEqual([
      '2026-10-22',
      '2026-10-21',
      '2026-10-20',
      '2026-10-19',
      '2026-10-18',
    ]);
    expect(g[g.length - 1]).toMatchObject({ key: 'undated', label: '無日期', iso: null });
    expect(g.reduce((s, x) => s + x.items.length, 0)).toBe(17);

    // Multiple undated items are ordered newest-recorded first
    const multiUndated = groupLedger([
      { id: 'u1', date: '', store: 'Old', hkdAmount: 10 },
      { id: 'u2', date: '', store: 'Middle', hkdAmount: 20 },
      { id: 'u3', date: '', store: 'Newest', createdAt: '2026-10-23T01:00:00.000Z', hkdAmount: 30 },
    ]);
    expect(multiUndated).toHaveLength(1);
    expect(multiUndated[0].items.map((e) => e.id)).toEqual(['u3', 'u2', 'u1']);
  });
  it('computes undatedHint for 0, 1, and 3 undated items', () => {
    expect(undatedHint(groupLedger(trip.expenses.filter((e) => e.date)))).toBeNull();
    expect(undatedHint(groupLedger(trip.expenses))).toEqual({
      count: 1,
      label: '1 筆無日期',
    });
    const threeUndated = groupLedger([
      ...trip.expenses,
      { id: 'u2', date: '', store: 'A', hkdAmount: 50 },
      { id: 'u3', date: '', store: 'B', hkdAmount: 60 },
    ]);
    expect(undatedHint(threeUndated)).toEqual({
      count: 3,
      label: '3 筆無日期',
    });
  });
  it('orders dayExpenses newest first (by time on 10-22, by recorded order on 10-20)', () => {
    expect(dayExpenses(trip.expenses, '2026-10-22').map((e) => e.store)).toEqual([
      'ほうとう不動 東恋路店',
      '天上山纜車',
      '富士急行 河口湖站',
    ]);
    expect(dayExpenses(trip.expenses, '2026-10-20').map((e) => e.store)).toEqual([
      'UNIQLO 銀座',
      'Suica 增值',
      '壽司 銀座 久兵衛',
      '銀座 伊東屋',
    ]);
  });
  it('filters by person, category, date, payment, payer and search', () => {
    const day = trip.expenses.filter((e) => e.date === '2026-10-22');
    expect(personCounts(day, REF_PEOPLE)).toEqual({ 全部: 3, 共同: 2, Oscar: 1, 阿明: 0 });
    expect(filterExpenses(trip.expenses, { person: '阿明' }, REF_PEOPLE)).toHaveLength(2);
    expect(filterExpenses(trip.expenses, { category: '交通' }, REF_PEOPLE)).toHaveLength(3);
    expect(filterExpenses(trip.expenses, { date: 'undated' }, REF_PEOPLE)).toHaveLength(1);
    expect(filterExpenses(trip.expenses, { query: '河口湖' }, REF_PEOPLE)).toHaveLength(3);
    expect(filterExpenses(trip.expenses, { payment: 'cash' }, REF_PEOPLE)).toHaveLength(8);
    expect(filterExpenses(trip.expenses, { payment: 'card' }, REF_PEOPLE)).toHaveLength(9);
    expect(filterExpenses(trip.expenses, { payer: 'Oscar' }, REF_PEOPLE)).toHaveLength(10);
    expect(filterExpenses(trip.expenses, { payer: '阿明' }, REF_PEOPLE)).toHaveLength(7);
    expect(filterExpenses(trip.expenses, { payment: 'card', payer: 'Oscar' }, REF_PEOPLE)).toHaveLength(5);
  });
  it('searches person, assignee, 共同 and 共付 names on the expense', () => {
    const people = ['共同', 'OSCAR', 'BARBIE'];
    const list = [
      {
        id: 'a',
        store: '無印',
        place: '東京',
        category: '購物',
        assignedTo: '共同',
        payer: 'OSCAR',
        items: [{ name: '杯子', assignedTo: 'BARBIE' }],
      },
      {
        id: 'b',
        store: '壽司',
        place: '銀座',
        category: '飲食',
        assignedTo: 'OSCAR',
        payer: '共付',
      },
      {
        id: 'c',
        store: '電車',
        place: '新宿',
        category: '交通',
        assignedTo: '',
        payer: 'BARBIE',
      },
    ];
    expect(filterExpenses(list, { query: 'OSCAR' }, people).map((e) => e.id)).toEqual(['a', 'b']);
    expect(filterExpenses(list, { query: 'BARBIE' }, people).map((e) => e.id)).toEqual(['a', 'c']);
    expect(filterExpenses(list, { query: '共同' }, people).map((e) => e.id)).toEqual(['a', 'c']);
    expect(filterExpenses(list, { query: '共付' }, people).map((e) => e.id)).toEqual(['b']);
  });
  it('uses person shares for day-group totals when a person filter is on', () => {
    const people = ['共同', 'OSCAR', 'BARBIE'];
    const bill = {
      id: 'split',
      date: '2026-12-24',
      store: '無印',
      hkdAmount: 90,
      assignedTo: '共同',
      items: [
        { name: '襪子', price: 30, assignedTo: 'OSCAR' },
        { name: '杯子', price: 60, assignedTo: 'BARBIE' },
      ],
      currency: 'HKD',
      originalAmount: 90,
    };
    const all = groupLedger([bill]);
    expect(all[0].total).toBe(90);
    const oscar = groupLedger([bill], { person: 'OSCAR', people });
    expect(oscar[0].total).toBeGreaterThan(0);
    expect(oscar[0].total).toBeLessThan(90);
  });
});

describe('matchesPerson zero-amount rows (2026-10-29 shares fix)', () => {
  it('keeps a zero-amount row under its card assignee, blank -> 共同', async () => {
    const { matchesPerson } = await import('./refLogic');
    expect(matchesPerson({ hkdAmount: 0, assignedTo: 'A' }, 'A', ['共同', 'A'])).toBe(true);
    expect(matchesPerson({ hkdAmount: 0, assignedTo: '' }, '共同', ['A', 'B'])).toBe(true);
    expect(matchesPerson({ hkdAmount: 0, assignedTo: '' }, 'A', ['A', 'B'])).toBe(false);
  });
});

describe('payer filter 共付', () => {
  it('matches only the 共付 bucket and round-trips the ledger hash', () => {
    const people = ['共同', 'Oscar', '阿明'];
    const list = [
      { id: 'j', payer: '共付', hkdAmount: 20, assignedTo: '共同', store: 'dinner', category: '飲食' },
      { id: 'o', payer: 'Oscar', hkdAmount: 20, assignedTo: 'Oscar', store: 'ticket', category: '交通' },
    ];
    expect(filterExpenses(list, { payer: '共付' }, people).map((e) => e.id)).toEqual(['j']);
    expect(filterExpenses(list, { payer: 'Oscar' }, people).map((e) => e.id)).toEqual(['o']);
    const hash = ledgerHash({ payer: '共付' });
    expect(parseRoute(`#${hash}`).filters.payer).toBe('共付');
  });
});
