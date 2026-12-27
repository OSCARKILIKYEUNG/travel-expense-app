// @vitest-environment jsdom
import { createElement, useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fromRefExpense } from '../../adapters/refDataAdapter';
import i18n from '../../i18n';
import AddForm from './AddForm';
import ExpenseCard from './ExpenseCard';
import Ledger from './Ledger';
import { assignExpenseItems, assignWholeBill } from './refShares';

const people = ['共同', 'OSCAR', 'BARBIE'];

function mixedBill(overrides = {}) {
  return {
    id: 'doutor',
    date: '2026-12-18',
    store: '羅讀客',
    category: '飲食',
    assignedTo: '共同',
    payer: 'BARBIE',
    payment: 'card',
    currency: 'JPY',
    originalAmount: 2110,
    hkdAmount: 105.5,
    items: [
      { name: 'M號米蘭套餐', price: 1120, assignedTo: 'OSCAR' },
      { name: 'S號冰拿鐵', price: 400, assignedTo: 'BARBIE' },
      { name: '大豆肉三明治', price: 590, assignedTo: '共同' },
    ],
    ...overrides,
  };
}

function renderCard(expense, extra = {}) {
  return render(createElement(
    I18nextProvider,
    { i18n },
    createElement(ExpenseCard, {
      expense,
      people,
      onEdit: () => {},
      onDelete: () => {},
      ...extra,
    }),
  ));
}

beforeEach(async () => {
  await i18n.changeLanguage('zh-TW');
});

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('zh-TW');
});

describe('ExpenseCard whole-bill spending assign', () => {
  it('does not render spend-assign pills unless onAssignExpense is passed', () => {
    renderCard(mixedBill());
    expect(screen.queryByTestId('expense-spend-assign')).toBeNull();
  });

  it('shows 已分項 with no selected pill on a mixed bill, then one tap assigns the whole bill', () => {
    const onAssignExpense = vi.fn();
    const expense = mixedBill();
    const view = renderCard(expense, { onAssignExpense });

    expect(screen.queryByRole('group', { name: '花費歸屬' })).toBeNull();
    fireEvent.click(screen.getByTestId('receipt-items-toggle'));
    const group = screen.getByRole('group', { name: '花費歸屬' });
    expect(within(group).getByTestId('expense-spend-assign-共同').getAttribute('aria-pressed')).toBe('false');
    expect(within(group).getByTestId('expense-spend-assign-OSCAR').getAttribute('aria-pressed')).toBe('false');
    expect(within(group).getByTestId('expense-spend-assign-BARBIE').getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByTestId('expense-spend-assign-mixed').textContent).toBe('已分項');

    fireEvent.click(within(group).getByTestId('expense-spend-assign-OSCAR'));
    expect(onAssignExpense).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('expense-assign-overwrite-confirm'));
    expect(onAssignExpense).toHaveBeenCalledTimes(1);
    expect(onAssignExpense.mock.calls[0][0]).toBe(expense);
    expect(onAssignExpense.mock.calls[0][1]).toBe('OSCAR');
    expect(expense.payer).toBe('BARBIE');

    const assigned = assignWholeBill(expense, 'OSCAR');
    view.rerender(createElement(
      I18nextProvider,
      { i18n },
      createElement(ExpenseCard, {
        expense: assigned,
        people,
        onEdit: () => {},
        onDelete: () => {},
        onAssignExpense,
      }),
    ));
    expect(screen.queryByTestId('expense-spend-assign-mixed')).toBeNull();
    expect(screen.getByTestId('expense-spend-assign-OSCAR').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('expense-spend-assign-共同').getAttribute('aria-pressed')).toBe('false');
    expect(assigned.payer).toBe('BARBIE');
    expect(assigned.items.every((item) => !Object.prototype.hasOwnProperty.call(item, 'assignedTo'))).toBe(true);
  });
});

describe('Ledger whole-bill spending assign', () => {
  it('one-tap pill assigns spending and the persisted record keeps payer', () => {
    const trip = {
      name: '東京',
      startDate: '2026-12-18',
      endDate: '2026-12-20',
      settings: { people, budget: null },
      expenses: [mixedBill()],
    };

    function Harness() {
      const [expenses, setExpenses] = useState(trip.expenses);
      return createElement(Ledger, {
        trip: { ...trip, expenses },
        onScan: () => {},
        onAdd: () => {},
        onEdit: () => {},
        onDelete: () => {},
        onOpenDay: () => {},
        onAssignExpense: (expense, person) => {
          setExpenses((prev) => prev.map((row) => (
            String(row.id) === String(expense.id) ? assignWholeBill(row, person) : row
          )));
        },
      });
    }

    render(createElement(I18nextProvider, { i18n }, createElement(Harness)));
    fireEvent.click(screen.getByTestId('receipt-items-toggle'));
    fireEvent.click(screen.getByTestId('expense-spend-assign-BARBIE'));
    fireEvent.click(screen.getByTestId('expense-assign-overwrite-confirm'));
    expect(screen.getByTestId('expense-spend-assign-BARBIE').getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByTestId('expense-spend-assign-mixed')).toBeNull();

    const persisted = assignWholeBill(mixedBill(), 'BARBIE');
    const merged = fromRefExpense(persisted, { existing: mixedBill() });
    expect(merged.id).toBe('doutor');
    expect(merged.payer).toBe('BARBIE');
    expect(merged.assignedTo).toBe('BARBIE');
    expect(merged.items.every((item) => !Object.prototype.hasOwnProperty.call(item, 'assignedTo'))).toBe(true);
    expect(merged.items[0].name).toBe('M號米蘭套餐');
  });
});

describe('AddForm whole-bill spending assign', () => {
  it('shows 花費歸屬 chips separate from 付款人 and keeps item overrides on save', () => {
    const onSave = vi.fn();
    render(createElement(
      I18nextProvider,
      { i18n },
      createElement(AddForm, {
        defaultDate: '2026-12-18',
        people,
        onCancel: () => {},
        onSave,
        initial: mixedBill({
          originalAmount: 2110,
          amount: undefined,
        }),
      }),
    ));

    const spend = screen.getByTestId('form-spend-assign');
    const payerGroup = screen.getByRole('group', { name: '付款人' });
    expect(spend.textContent).toContain('花費歸屬');
    expect(screen.getByText('付款人')).toBeTruthy();
    expect(spend.contains(payerGroup)).toBe(false);
    expect(payerGroup.contains(spend)).toBe(false);
    expect(document.getElementById('ref-who')).toBeTruthy();
    expect(screen.getByTestId('form-spend-assign-mixed').textContent).toBe('已分項');
    expect(screen.getByTestId('form-payer-BARBIE').getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByTestId('form-spend-assign-OSCAR'));
    expect(screen.getByTestId('form-spend-assign-mixed').textContent).toBe('已分項');
    expect(screen.getByTestId('form-payer-BARBIE').getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByTestId('form-save'));
    expect(onSave).toHaveBeenCalledTimes(1);
    const payload = onSave.mock.calls[0][0];
    expect(payload.assignedTo).toBe('OSCAR');
    expect(payload.payer).toBe('BARBIE');
    expect(Array.isArray(payload.items)).toBe(true);
    expect(payload.items[0].assignedTo).toBe('OSCAR');
    expect(payload.items[1].assignedTo).toBe('BARBIE');
    expect(payload.items[2].assignedTo).toBe('共同');
  });
});

describe('Inline per-item assignment in ledger 明細', () => {
  it('stages draft changes without saving, supports 取消 and 完成 with editedAt, shows 未儲存 when collapsed, and resets draft on 整張單 tap', () => {
    const baseExpense = {
      ...mixedBill(),
      assignedTo: '共同',
      excludeFromSplit: false,
      includedTaxAmount: 82,
      includedTaxBreakdown: [{ ratePercent: 10, targetAmount: 900, basis: 'gross', includedTaxAmount: 82 }],
      items: [
        { name: 'M號米蘭套餐', price: 1120 },
        { name: 'S號冰拿鐵', price: 400 },
        { name: '大豆肉三明治', price: 590 },
      ],
    };
    const onSaveExpenseItems = vi.fn();
    const onAssignExpense = vi.fn();

    function Harness() {
      const [expenses, setExpenses] = useState([baseExpense]);
      return createElement(Ledger, {
        trip: {
          name: '東京',
          startDate: '2026-12-18',
          endDate: '2026-12-20',
          settings: { people, budget: null },
          expenses,
        },
        onScan: () => {},
        onAdd: () => {},
        onEdit: () => {},
        onDelete: () => {},
        onOpenDay: () => {},
        onAssignExpense: (exp, person) => {
          onAssignExpense(exp, person);
          setExpenses((prev) =>
            prev.map((row) =>
              String(row.id) === String(exp.id)
                ? { ...assignWholeBill(row, person), editedAt: new Date().toISOString() }
                : row,
            ),
          );
        },
        onSaveExpenseItems: (exp, updatedItems) => {
          onSaveExpenseItems(exp, updatedItems);
          setExpenses((prev) =>
            prev.map((row) =>
              String(row.id) === String(exp.id)
                ? { ...assignExpenseItems(row, updatedItems), editedAt: new Date().toISOString() }
                : row,
            ),
          );
        },
      });
    }

    render(createElement(I18nextProvider, { i18n }, createElement(Harness)));

    // Expand 明細
    const toggle = screen.getByTestId('receipt-items-toggle');
    fireEvent.click(toggle);

    // Whole-bill control is labeled 整張單 花費歸屬 when items exist
    expect(screen.getByTestId('expense-spend-assign-label').textContent).toBe('整張單 花費歸屬');
    expect(screen.queryByTestId('receipt-items-dirty-footer')).toBeNull();

    // Tap item 0 -> OSCAR and item 1 -> BARBIE (draft only, no immediate save)
    fireEvent.click(screen.getByTestId('receipt-item-assign-0-OSCAR'));
    fireEvent.click(screen.getByTestId('receipt-item-assign-1-BARBIE'));
    expect(onSaveExpenseItems).not.toHaveBeenCalled();
    expect(screen.getByTestId('receipt-items-dirty-count').textContent).toBe('已修改 2 項');

    // Collapse 明細 while dirty -> preserves draft and shows 未儲存 badge
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByTestId('receipt-items-unsaved-badge').textContent).toBe('未儲存');
    expect(onSaveExpenseItems).not.toHaveBeenCalled();

    // Re-open 明細 -> draft is still there; tap 取消 to discard draft
    fireEvent.click(toggle);
    expect(screen.queryByTestId('receipt-items-unsaved-badge')).toBeNull();
    expect(screen.getByTestId('receipt-items-dirty-count').textContent).toBe('已修改 2 項');
    fireEvent.click(screen.getByTestId('receipt-items-draft-cancel'));
    expect(screen.queryByTestId('receipt-items-dirty-footer')).toBeNull();
    expect(screen.getByTestId('receipt-item-assign-0-共同').getAttribute('aria-pressed')).toBe('true');

    // Stage item 0 -> OSCAR, then tap whole-bill BARBIE -> clears unsaved item draft and calls onAssignExpense
    fireEvent.click(screen.getByTestId('receipt-item-assign-0-OSCAR'));
    expect(screen.getByTestId('receipt-items-dirty-count').textContent).toBe('已修改 1 項');
    fireEvent.click(screen.getByTestId('expense-spend-assign-BARBIE'));
    expect(onAssignExpense).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('receipt-items-dirty-footer')).toBeNull();

    // Stage item 1 -> OSCAR and item 2 -> 共同, then tap 完成 -> commits once with editedAt
    fireEvent.click(screen.getByTestId('receipt-item-assign-1-OSCAR'));
    fireEvent.click(screen.getByTestId('receipt-item-assign-2-共同'));
    expect(screen.getByTestId('receipt-items-dirty-count').textContent).toBe('已修改 2 項');
    fireEvent.click(screen.getByTestId('receipt-items-draft-save'));
    expect(onSaveExpenseItems).toHaveBeenCalledTimes(1);
    const [savedExp, updatedItems] = onSaveExpenseItems.mock.calls[0];
    const result = { ...assignExpenseItems(savedExp, updatedItems), editedAt: new Date().toISOString() };
    expect(result.payer).toBe('BARBIE');
    expect(result.hkdAmount).toBe(105.5);
    expect(result.includedTaxBreakdown).toEqual(baseExpense.includedTaxBreakdown);
    expect(Boolean(result.editedAt)).toBe(true);
    expect(result.items[0].assignedTo).toBeUndefined();
    expect(result.items[1].assignedTo).toBe('OSCAR');
    expect(result.items[2].assignedTo).toBe('共同');
  });
});
