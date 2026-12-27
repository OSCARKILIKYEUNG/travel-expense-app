// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import AddForm from './AddForm';
import Ledger from './Ledger';
import { ledgerExpenseShare } from './refLedgerTotal';

const people = ['共同', 'OSCAR', 'BARBIE'];

const splitBill = {
  id: 'muji',
  date: '2026-12-24',
  store: '無印良品',
  place: '東京',
  category: '購物',
  assignedTo: '共同',
  payer: 'OSCAR',
  payment: 'card',
  currency: 'HKD',
  originalAmount: 90,
  hkdAmount: 90,
  items: [
    { name: '襪子', price: 30, assignedTo: 'OSCAR' },
    { name: '杯子', price: 60, assignedTo: 'BARBIE' },
  ],
};

function tripWith(expenses, extra = {}) {
  return {
    name: '東京',
    startDate: '2026-12-24',
    endDate: '2026-12-24',
    settings: { people, budget: 1000 },
    expenses,
    ...extra,
  };
}

function renderLedger(trip, extra = {}) {
  return render(
    createElement(
      I18nextProvider,
      { i18n },
      createElement(Ledger, {
        trip,
        today: '2026-12-24',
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

beforeEach(async () => {
  await i18n.changeLanguage('zh-TW');
});

afterEach(() => {
  cleanup();
});

describe('UX audit P0/P1 coverage', () => {
  it('finds expenses by OSCAR, BARBIE, and 共同 in ledger search', () => {
    renderLedger(tripWith([
      splitBill,
      {
        id: 'joint',
        date: '2026-12-24',
        store: '壽司',
        category: '飲食',
        assignedTo: 'OSCAR',
        payer: '共付',
        hkdAmount: 40,
        currency: 'HKD',
        originalAmount: 40,
      },
    ]));
    fireEvent.change(screen.getByTestId('ledger-search'), { target: { value: 'OSCAR' } });
    expect(screen.getByTestId('expense-muji')).toBeTruthy();
    expect(screen.getByTestId('expense-joint')).toBeTruthy();

    fireEvent.change(screen.getByTestId('ledger-search'), { target: { value: 'BARBIE' } });
    expect(screen.getByTestId('expense-muji')).toBeTruthy();
    expect(screen.queryByTestId('expense-joint')).toBeNull();

    fireEvent.change(screen.getByTestId('ledger-search'), { target: { value: '共同' } });
    expect(screen.getByTestId('expense-muji')).toBeTruthy();
  });

  it('shows the filtered person share on the card and day-group total', () => {
    renderLedger(tripWith([splitBill]));
    fireEvent.click(screen.getByRole('button', { name: /^OSCAR \(/ }));
    const share = ledgerExpenseShare(splitBill, { person: 'OSCAR', people });
    expect(share.hkd).toBeGreaterThan(0);
    expect(share.hkd).toBeLessThan(90);
    expect(screen.getByTestId('expense-muji').textContent).toContain(`HKD $${Math.round(share.hkd)}`);
    expect(screen.getByTestId('expense-person-share-label').textContent).toContain('OSCAR 份額');
    expect(screen.getByTestId('expense-full-bill').textContent).toContain('HKD $90');
    expect(screen.getByTestId('ledger-group-2026-12-24').textContent).toContain(`HKD $${Math.round(share.hkd)}`);
    expect(screen.getByTestId('ledger-budget-pct').textContent).toContain('全旅程');
    expect(screen.getByTestId('expense-concept-payer').textContent).toContain('付款人');
    expect(screen.queryByTestId('expense-payer')).toBeNull();
    expect(screen.queryByTestId('expense-exclude-split')).toBeNull();
  });

  it('prefills ledger repayment from the outstanding transfer', () => {
    renderLedger(tripWith([
      {
        id: 'dinner',
        date: '2026-12-24',
        store: '人形町今半',
        category: '飲食',
        assignedTo: '共同',
        payer: 'BARBIE',
        payment: 'card',
        currency: 'HKD',
        originalAmount: 1544,
        hkdAmount: 1544,
        excludeFromSplit: false,
      },
    ]));
    fireEvent.click(screen.getByTestId('ledger-add-repayment'));
    expect(screen.getByTestId('repayment-from').value).toBe('OSCAR');
    expect(screen.getByTestId('repayment-to').value).toBe('BARBIE');
    expect(screen.getByTestId('repayment-amount').value).toBe('772');
  });

  it('asks before leaving a dirty edit', () => {
    const onCancel = vi.fn();
    render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(AddForm, {
          defaultDate: '2026-12-24',
          people,
          onCancel,
          onSave: () => {},
        }),
      ),
    );
    fireEvent.change(document.getElementById('ref-store'), { target: { value: '改過的店' } });
    fireEvent.click(screen.getByTestId('form-cancel'));
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByTestId('form-discard-dialog')).toBeTruthy();
    fireEvent.click(screen.getByTestId('form-discard-stay'));
    expect(screen.queryByTestId('form-discard-dialog')).toBeNull();
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('form-cancel'));
    fireEvent.click(screen.getByTestId('form-discard-confirm'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
