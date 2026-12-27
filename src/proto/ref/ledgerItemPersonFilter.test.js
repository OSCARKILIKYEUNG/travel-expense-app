// @vitest-environment jsdom
/**
 * Ledger person filter also narrows expanded 明細 rows to that spend attribution.
 * DayView cards follow the same person filter and 只顯示／顯示全部 bar.
 */
import { createElement, useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import DayView from './DayView';
import ExpenseCard from './ExpenseCard';
import Ledger from './Ledger';
import { assignExpenseItems } from './refShares';

const people = ['共同', 'OSCAR', 'BARBIE'];

const splitItems = [
  { name: '毛巾', price: 100, assignedTo: '共同' },
  { name: '襪子', price: 120, assignedTo: 'OSCAR' },
  { name: '杯子', price: 130, assignedTo: 'BARBIE' },
  { name: '牙刷', price: 80 },
  { name: '面膜', price: 90, assignedTo: 'OSCAR' },
  { name: '乳液', price: 110, assignedTo: 'BARBIE' },
  { name: '袋子', price: 50, assignedTo: '共同' },
  { name: '帽子', price: 140, assignedTo: 'OSCAR' },
  { name: '圍巾', price: 160, assignedTo: 'BARBIE' },
];

function splitBill(overrides = {}) {
  return {
    id: 'muji',
    date: '2026-12-24',
    store: '無印良品',
    place: '東京',
    category: '購物',
    assignedTo: '共同',
    payer: 'OSCAR',
    payment: 'card',
    currency: 'JPY',
    originalAmount: 980,
    hkdAmount: 52,
    items: splitItems,
    ...overrides,
  };
}

function tripWith(expenses) {
  return {
    name: '東京',
    startDate: '2026-12-24',
    endDate: '2026-12-24',
    settings: { people, budget: null },
    days: {
      '2026-12-24': { title: '', note: '', sticker: null, journal: '', itinerary: [] },
    },
    expenses,
  };
}

function renderLedger(trip, extra = {}) {
  return render(
    createElement(
      I18nextProvider,
      { i18n },
      createElement(Ledger, {
        trip,
        onScan: () => {},
        onAdd: () => {},
        onEdit: () => {},
        onDelete: () => {},
        onOpenDay: () => {},
        ...extra,
      }),
    ),
  );
}

function itemNames() {
  return screen.queryAllByTestId('receipt-item-row').map((row) => row.textContent);
}

function expandItems() {
  const toggle = screen.getByTestId('receipt-items-toggle');
  if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle);
}

function clickPersonChip(label) {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${label} \\(`) }));
}

beforeEach(async () => {
  await i18n.changeLanguage('zh-TW');
});

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('zh-TW');
});

describe('Ledger 明細 person filter', () => {
  it('shows only OSCAR items, only BARBIE items, and only 共同 items including blank rows on a 共同 bill', () => {
    renderLedger(tripWith([splitBill()]));
    expandItems();
    expect(screen.getAllByTestId('receipt-item-row')).toHaveLength(9);
    expect(screen.queryByTestId('receipt-items-person-filter')).toBeNull();

    clickPersonChip('OSCAR');
    expandItems();
    expect(itemNames().join(' ')).toContain('襪子');
    expect(itemNames().join(' ')).toContain('面膜');
    expect(itemNames().join(' ')).toContain('帽子');
    expect(itemNames().join(' ')).not.toContain('杯子');
    expect(itemNames().join(' ')).not.toContain('毛巾');
    expect(screen.getAllByTestId('receipt-item-row')).toHaveLength(3);
    expect(screen.getByTestId('receipt-items-person-filter-label').textContent).toBe('只顯示 OSCAR（3／9 項）');

    clickPersonChip('BARBIE');
    expandItems();
    expect(screen.getAllByTestId('receipt-item-row')).toHaveLength(3);
    expect(itemNames().join(' ')).toContain('杯子');
    expect(itemNames().join(' ')).toContain('乳液');
    expect(itemNames().join(' ')).toContain('圍巾');
    expect(itemNames().join(' ')).not.toContain('襪子');
    expect(screen.getByTestId('receipt-items-person-filter-label').textContent).toBe('只顯示 BARBIE（3／9 項）');

    clickPersonChip('共同');
    expandItems();
    expect(screen.getAllByTestId('receipt-item-row')).toHaveLength(3);
    expect(itemNames().join(' ')).toContain('毛巾');
    expect(itemNames().join(' ')).toContain('牙刷');
    expect(itemNames().join(' ')).toContain('袋子');
    expect(itemNames().join(' ')).not.toContain('襪子');
    expect(screen.getByTestId('receipt-items-person-filter-label').textContent).toBe('只顯示 共同（3／9 項）');
  });

  it('shows every item and no filter bar when the person filter is 全部', () => {
    renderLedger(tripWith([splitBill()]));
    clickPersonChip('OSCAR');
    expandItems();
    expect(screen.getByTestId('receipt-items-person-filter')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^全部 \(/ }));
    expandItems();
    expect(screen.getAllByTestId('receipt-item-row')).toHaveLength(9);
    expect(screen.queryByTestId('receipt-items-person-filter')).toBeNull();
  });

  it('lets blank items follow the bill assignee, and keeps an explicit 共同 item on the 共同 filter', () => {
    const oscarBill = splitBill({
      id: 'oscar-bill',
      assignedTo: 'OSCAR',
      items: [
        { name: '空白跟單', price: 100 },
        { name: '明示共同', price: 80, assignedTo: '共同' },
        { name: 'BARBIE列', price: 90, assignedTo: 'BARBIE' },
      ],
    });
    renderLedger(tripWith([oscarBill]), { onSaveExpenseItems: vi.fn() });

    clickPersonChip('OSCAR');
    expandItems();
    expect(itemNames().join(' ')).toContain('空白跟單');
    expect(itemNames().join(' ')).not.toContain('明示共同');
    expect(itemNames().join(' ')).not.toContain('BARBIE列');
    expect(screen.getByTestId('receipt-item-assign-0-OSCAR')).toBeTruthy();

    clickPersonChip('共同');
    expandItems();
    expect(itemNames().join(' ')).toContain('明示共同');
    expect(itemNames().join(' ')).not.toContain('空白跟單');
    expect(screen.getByTestId('receipt-item-assign-1-共同')).toBeTruthy();
  });

  it('hides blank OSCAR-bill items under a BARBIE card filter without reindexing remaining rows', () => {
    const onSaveExpenseItems = vi.fn();
    render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(ExpenseCard, {
          expense: splitBill({
            assignedTo: 'OSCAR',
            items: [
              { name: '空白跟單', price: 100 },
              { name: 'BARBIE列', price: 90, assignedTo: 'BARBIE' },
            ],
          }),
          people,
          itemPersonFilter: 'BARBIE',
          onEdit: () => {},
          onDelete: () => {},
          onSaveExpenseItems,
        }),
      ),
    );
    expandItems();
    expect(itemNames().join(' ')).toContain('BARBIE列');
    expect(itemNames().join(' ')).not.toContain('空白跟單');
    expect(screen.getByTestId('receipt-item-assign-1-BARBIE')).toBeTruthy();
    expect(screen.queryByTestId('receipt-item-assign-0-BARBIE')).toBeNull();
  });

  it('keeps a draft-reassigned item visible until 完成 or 取消, then follows saved assignees', () => {
    const onSaveExpenseItems = vi.fn();

    function Harness() {
      const [expenses, setExpenses] = useState([splitBill()]);
      return createElement(Ledger, {
        trip: tripWith(expenses),
        onScan: () => {},
        onAdd: () => {},
        onEdit: () => {},
        onDelete: () => {},
        onOpenDay: () => {},
        onSaveExpenseItems: (exp, updatedItems) => {
          onSaveExpenseItems(exp, updatedItems);
          setExpenses((prev) =>
            prev.map((row) =>
              String(row.id) === String(exp.id) ? assignExpenseItems(row, updatedItems) : row,
            ),
          );
        },
      });
    }

    render(createElement(I18nextProvider, { i18n }, createElement(Harness)));
    clickPersonChip('OSCAR');
    expandItems();
    expect(screen.getByText('襪子')).toBeTruthy();

    fireEvent.click(screen.getByTestId('receipt-item-assign-1-BARBIE'));
    expect(screen.getByText('襪子')).toBeTruthy();
    expect(screen.getByTestId('receipt-items-dirty-footer')).toBeTruthy();
    expect(screen.getByTestId('receipt-item-assign-1-BARBIE').getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByTestId('receipt-items-draft-cancel'));
    expect(screen.getByText('襪子')).toBeTruthy();
    expect(screen.queryByTestId('receipt-items-dirty-footer')).toBeNull();

    fireEvent.click(screen.getByTestId('receipt-item-assign-1-BARBIE'));
    expect(screen.getByText('襪子')).toBeTruthy();
    fireEvent.click(screen.getByTestId('receipt-items-draft-save'));
    expect(onSaveExpenseItems).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('襪子')).toBeNull();
    expect(itemNames().join(' ')).toContain('面膜');
    expect(itemNames().join(' ')).toContain('帽子');
  });

  it('keeps an item edited via 顯示全部 visible after switching back to 只看 OSCAR', () => {
    renderLedger(tripWith([splitBill()]), { onSaveExpenseItems: vi.fn() });
    clickPersonChip('OSCAR');
    expandItems();
    fireEvent.click(screen.getByTestId('receipt-items-person-filter-toggle'));
    expect(screen.getAllByTestId('receipt-item-row')).toHaveLength(9);
    fireEvent.click(screen.getByTestId('receipt-item-assign-2-OSCAR'));
    fireEvent.click(screen.getByTestId('receipt-items-person-filter-toggle'));
    expect(screen.getByText('杯子')).toBeTruthy();
    expect(screen.getByText('襪子')).toBeTruthy();
    expect(screen.queryByText('毛巾')).toBeNull();
  });

  it('toggles 顯示全部 / 只看 OSCAR and resets the override when the person filter changes', () => {
    renderLedger(tripWith([splitBill()]));
    clickPersonChip('OSCAR');
    expandItems();
    const toggle = screen.getByTestId('receipt-items-person-filter-toggle');
    expect(toggle.textContent).toBe('顯示全部');
    expect(screen.getByTestId('receipt-items-person-filter-label').textContent).toBe('只顯示 OSCAR（3／9 項）');
    fireEvent.click(toggle);
    expect(screen.getAllByTestId('receipt-item-row')).toHaveLength(9);
    expect(screen.getByTestId('receipt-items-person-filter-label').textContent).toBe('顯示全部（9 項）');
    expect(screen.getByTestId('receipt-items-person-filter-toggle').textContent).toBe('只看 OSCAR');
    expect(screen.getByTestId('receipt-items-person-filter')).toBeTruthy();

    fireEvent.click(screen.getByTestId('receipt-items-person-filter-toggle'));
    expect(screen.getAllByTestId('receipt-item-row')).toHaveLength(3);
    expect(screen.getByTestId('receipt-items-person-filter-label').textContent).toBe('只顯示 OSCAR（3／9 項）');
    expect(screen.getByTestId('receipt-items-person-filter-toggle').textContent).toBe('顯示全部');

    clickPersonChip('BARBIE');
    expandItems();
    expect(screen.getAllByTestId('receipt-item-row')).toHaveLength(3);
    expect(screen.getByTestId('receipt-items-person-filter-toggle').textContent).toBe('顯示全部');
    expect(itemNames().join(' ')).not.toContain('襪子');
  });

  it('shows no bar when every item already matches the active person filter', () => {
    renderLedger(tripWith([
      splitBill({
        items: [
          { name: '襪子', price: 120, assignedTo: 'OSCAR' },
          { name: '帽子', price: 140, assignedTo: 'OSCAR' },
        ],
      }),
    ]));
    clickPersonChip('OSCAR');
    expandItems();
    expect(screen.getAllByTestId('receipt-item-row')).toHaveLength(2);
    expect(screen.queryByTestId('receipt-items-person-filter')).toBeNull();
  });

  it('shows 0／N and 顯示全部 with no rows when the card is visible but no item matches', () => {
    render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(ExpenseCard, {
          expense: splitBill({
            assignedTo: 'OSCAR',
            items: [
              { name: '杯子', price: 130, assignedTo: 'BARBIE' },
              { name: '圍巾', price: 160, assignedTo: 'BARBIE' },
            ],
          }),
          people,
          itemPersonFilter: 'OSCAR',
          onEdit: () => {},
          onDelete: () => {},
        }),
      ),
    );
    expandItems();
    expect(screen.queryAllByTestId('receipt-item-row')).toHaveLength(0);
    expect(screen.getByTestId('receipt-items-person-filter-label').textContent).toBe('只顯示 OSCAR（0／2 項）');
    expect(screen.getByTestId('receipt-items-person-filter-toggle').textContent).toBe('顯示全部');
  });

  it('does not change 明細 visibility for search, category, or payer filters', () => {
    renderLedger(tripWith([splitBill()]));
    fireEvent.change(screen.getByTestId('ledger-search'), { target: { value: '無印' } });
    expandItems();
    expect(screen.getAllByTestId('receipt-item-row')).toHaveLength(9);
    expect(screen.queryByTestId('receipt-items-person-filter')).toBeNull();

    fireEvent.click(screen.getByTestId('ledger-filter-btn'));
    fireEvent.click(screen.getByTestId('filter-cat-購物'));
    fireEvent.click(screen.getByTestId('filter-payer-OSCAR'));
    fireEvent.click(screen.getByTestId('filter-sheet-done'));
    expandItems();
    expect(screen.getAllByTestId('receipt-item-row')).toHaveLength(9);
    expect(screen.queryByTestId('receipt-items-person-filter')).toBeNull();

    clickPersonChip('OSCAR');
    expandItems();
    expect(screen.getAllByTestId('receipt-item-row')).toHaveLength(3);
    expect(screen.getByTestId('ledger-total-amount').textContent).toBeTruthy();
  });

  it('filters DayView 明細 when the day person chip is OSCAR and shows the toggle bar', () => {
    render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(DayView, {
          trip: tripWith([splitBill()]),
          iso: '2026-12-24',
          pane: 'expenses',
          editing: false,
          onPane: () => {},
          onEditToggle: () => {},
          onBack: () => {},
          onDay: () => {},
          onUpdateDay: () => {},
          onScan: () => {},
          onAdd: () => {},
          onEditExpense: () => {},
          onDeleteExpense: () => {},
        }),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: /^OSCAR \(/ }));
    expandItems();
    expect(screen.getAllByTestId('receipt-item-row')).toHaveLength(3);
    expect(screen.getByTestId('receipt-items-person-filter')).toBeTruthy();
    expect(within(screen.getByTestId('receipt-items-list')).queryByText('杯子')).toBeNull();
    fireEvent.click(screen.getByTestId('receipt-items-person-filter-toggle'));
    expect(screen.getAllByTestId('receipt-item-row')).toHaveLength(9);
    expect(within(screen.getByTestId('receipt-items-list')).getByText('杯子')).toBeTruthy();
  });
});
