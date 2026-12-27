// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fromRefExpense } from '../../adapters/refDataAdapter';
import i18n from '../../i18n';
import { buildExpenseFromAI } from '../../services/AIService';
import AddForm from './AddForm';
import ExpenseCard from './ExpenseCard';

function lawson(extra = {}) {
  return buildExpenseFromAI(
    {
      detected_market: 'JP',
      receipt_type: 'tax_inclusive',
      currency: 'JPY',
      store: '羅森',
      date: '2026年10月22日',
      items: [
        { name: '飯糰', price: 199 },
        { name: '茶', price: 195 },
        { name: '零食', price: 181 },
        { name: '便當', price: 440 },
      ],
      subtotal: 1015,
      tax: 0,
      total_amount: 1015,
      included_tax_amount: 82,
      included_tax_breakdown: [
        { rate_percent: 10, target_amount: 440, basis: 'gross', included_tax_amount: 40 },
        { rate_percent: 8, target_amount: 575, basis: 'gross', included_tax_amount: 42 },
      ],
      ...extra,
    },
    0,
    'JPY',
    20,
    'JPY',
  );
}

function tree(props, onSave, onCancel) {
  return createElement(
    I18nextProvider,
    { i18n },
    createElement(AddForm, {
      defaultDate: '2026-10-22',
      people: ['共同', 'Oscar'],
      ...props,
      onCancel,
      onSave,
    }),
  );
}

function renderForm(props = {}) {
  const onSave = props.onSave || vi.fn();
  const onCancel = props.onCancel || vi.fn();
  const view = render(tree(props, onSave, onCancel));
  return { ...view, onSave, onCancel };
}

beforeEach(async () => {
  await i18n.changeLanguage('zh-TW');
});

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('zh-TW');
});

describe('included tax editor', () => {
  it('edits printed metadata without adding it to the paid total, and keeps the same scan edits', () => {
    const draft = { ...lawson(), id: 'scan-a' };
    const props = {
      scanDraft: draft,
      scanState: { status: 'ready', token: 'scan-a', draft },
    };
    const view = renderForm(props);
    const amount = screen.getByTestId('included-tax-amount');
    expect(amount.value).toBe('82');
    expect(amount.style.fontSize).toBe('16px');
    expect(amount.style.minHeight).toBe('44px');
    expect(screen.getByLabelText('已含消費稅（不另加）')).toBe(amount);
    expect(screen.getByText('只作記錄，不加進實付')).toBeTruthy();
    expect(screen.getAllByTestId('included-tax-row-tax')[0].value).toBe('40');
    expect(screen.getAllByTestId('included-tax-row-tax')[1].value).toBe('42');

    fireEvent.change(amount, { target: { value: '8.' } });
    expect(amount.value).toBe('8.');
    view.rerender(tree(props, view.onSave, view.onCancel));
    expect(screen.getByTestId('included-tax-amount').value).toBe('8.');

    fireEvent.change(screen.getAllByTestId('included-tax-row-tax')[0], { target: { value: '41' } });
    expect(screen.getByTestId('included-tax-mismatch').textContent).toContain('不會自動改正');
    fireEvent.click(screen.getByTestId('form-save'));

    expect(view.onSave).toHaveBeenCalledTimes(1);
    const payload = view.onSave.mock.calls[0][0];
    expect(payload.originalAmount).toBe(1015);
    expect(payload.amount).toBe('1015');
    expect(payload.includedTaxAmount).toBe(8);
    expect(payload.includedTaxBreakdown[0].includedTaxAmount).toBe(41);
    expect(payload.includedTaxBreakdown[0].targetAmount).toBe(440);
    expect(payload.includedTaxBreakdown[1]).toMatchObject({ ratePercent: 8, targetAmount: 575, includedTaxAmount: 42 });
    expect(payload.tax).not.toBe(82);
    expect(draft.includedTaxAmount).toBe(82);
  });

  it('does not submit from a row Enter or during composition, and Cancel leaves the draft untouched', () => {
    const draft = { ...lawson(), id: 'scan-cancel' };
    const { onSave, onCancel } = renderForm({
      scanDraft: draft,
      scanState: { status: 'ready', token: 'scan-cancel', draft },
    });
    const rate = screen.getAllByTestId('included-tax-rate')[0];
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    rate.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(onSave).not.toHaveBeenCalled();

    const amount = screen.getByTestId('included-tax-amount');
    fireEvent.compositionStart(amount);
    fireEvent.change(amount, { target: { value: '８' } });
    expect(amount.value).toBe('８');
    const composing = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    Object.defineProperty(composing, 'isComposing', { value: true });
    amount.dispatchEvent(composing);
    expect(composing.defaultPrevented).toBe(false);
    fireEvent.submit(screen.getByTestId('expense-form'));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByTestId('included-tax-amount').value).toBe('８');

    fireEvent.click(screen.getByTestId('form-cancel'));
    fireEvent.click(screen.getByTestId('form-discard-confirm'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
    expect(draft.includedTaxAmount).toBe(82);
    expect(draft.includedTaxBreakdown[0].includedTaxAmount).toBe(40);
  });

  it('keeps an invalid amount visible and lets emptying the field clear printed tax without restoring rows', () => {
    const draft = { ...lawson(), id: 'scan-clear' };
    const { onSave } = renderForm({
      scanDraft: draft,
      scanState: { status: 'ready', token: 'scan-clear', draft },
    });
    fireEvent.change(screen.getByTestId('included-tax-amount'), { target: { value: 'abc' } });
    expect(screen.getByTestId('included-tax-amount')).toBeTruthy();
    fireEvent.click(screen.getByTestId('form-save'));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByTestId('included-tax-panel')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('數字');

    fireEvent.change(screen.getByTestId('included-tax-amount'), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('included-tax-clear-rows'));
    fireEvent.click(screen.getByTestId('form-save'));
    const payload = onSave.mock.calls[0][0];
    expect(payload.includedTaxAmount).toBeNull();
    expect(payload.includedTaxBreakdown).toEqual([]);
    expect(payload.originalAmount).toBe(1015);
  });

  it('uses the tax-included subtotal label by default and keeps additive tax on its own field', () => {
    const draft = { ...lawson(), id: 'scan-label' };
    const inclusive = renderForm({
      scanDraft: draft,
      scanState: { status: 'ready', token: 'scan-label', draft },
    });
    expect(screen.getByText('商品小計（含稅）')).toBeTruthy();
    expect(screen.queryByLabelText('另加消費稅')).toBeNull();
    inclusive.unmount();

    renderForm({
      initial: {
        id: 'legacy-jp',
        store: '舊店',
        originalAmount: 2359,
        currency: 'JPY',
        tax: 210,
        date: '2026年10月22日',
        category: '飲食',
      },
    });
    expect(screen.getByText('商品小計（未稅）')).toBeTruthy();
    expect(screen.queryByText('商品小計（含稅）')).toBeNull();
    expect(screen.queryByTestId('included-tax')).toBeNull();
    expect(screen.getByLabelText('另加消費稅').value).toBe('210');
  });

  it('lets a receipt with unknown metadata be filled in, and a new scan drops the previous metadata', () => {
    const blank = renderForm({
      initial: {
        id: 'manual-1',
        store: '手寫',
        originalAmount: 10,
        currency: 'JPY',
        date: '2026年10月22日',
        category: '飲食',
      },
    });
    expect(screen.getByTestId('included-tax-amount').dataset.mode).toBe('unknown');
    fireEvent.change(screen.getByTestId('included-tax-amount'), { target: { value: '0' } });
    fireEvent.click(screen.getByTestId('form-save'));
    expect(blank.onSave.mock.calls[0][0].includedTaxAmount).toBe(0);
    expect(blank.onSave.mock.calls[0][0].originalAmount).toBe(10);
    blank.unmount();

    const first = { ...lawson(), id: 'old-scan' };
    const next = {
      ...lawson({ included_tax_amount: undefined, included_tax_breakdown: undefined }),
      id: 'new-scan',
    };
    delete next.includedTaxAmount;
    delete next.includedTaxBreakdown;
    const view = renderForm({
      scanDraft: first,
      scanState: { status: 'ready', token: 'old-scan', draft: first },
    });
    expect(screen.getByTestId('included-tax-amount').value).toBe('82');
    view.rerender(tree({
      scanDraft: next,
      scanState: { status: 'ready', token: 'new-scan', draft: next },
    }, view.onSave, view.onCancel));
    expect(screen.getByTestId('included-tax-amount').value).toBe('');
    expect(screen.getByTestId('included-tax-amount').dataset.mode).toBe('unknown');
    fireEvent.click(screen.getByTestId('form-save'));
    const payload = view.onSave.mock.calls.at(-1)[0];
    expect(payload.includedTaxAmount).toBeUndefined();
    expect(payload.includedTaxBreakdown).toBeUndefined();
    expect(payload.originalAmount).toBe(1015);
  });

  it('puts paid amount first and keeps LAWSON included tax visible when subtotal equals paid', () => {
    const draft = { ...lawson(), id: 'scan-order' };
    const { onSave } = renderForm({
      scanDraft: draft,
      scanState: { status: 'ready', token: 'scan-order', draft },
    });
    const amount = screen.getByTestId('form-amount');
    const included = screen.getByTestId('included-tax');
    const items = screen.getByTestId('receipt-items');
    expect(amount.value).toBe('1015');
    expect(amount.compareDocumentPosition(included) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(amount.compareDocumentPosition(items) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId('included-tax-amount').value).toBe('82');
    expect(screen.getAllByTestId('included-tax-row-tax')[0].value).toBe('40');
    expect(screen.getAllByTestId('included-tax-row-tax')[1].value).toBe('42');
    expect(screen.getByLabelText('商品小計（含稅）').value).toBe('1015');
    expect(screen.getByText('只作記錄，不加進實付')).toBeTruthy();
    expect(screen.queryByText('已含消費稅合計')).toBeNull();
    expect(screen.queryByText('清除已含消費稅')).toBeNull();
    fireEvent.click(screen.getByTestId('form-save'));
    const payload = onSave.mock.calls[0][0];
    expect(payload.originalAmount).toBe(1015);
    expect(payload.includedTaxAmount).toBe(82);
    expect(payload.includedTaxBreakdown).toEqual([
      { ratePercent: 10, targetAmount: 440, basis: 'gross', includedTaxAmount: 40 },
      { ratePercent: 8, targetAmount: 575, basis: 'gross', includedTaxAmount: 42 },
    ]);
    expect(payload.tax).not.toBe(82);
  });

  it('shows stored summary text in zh-TW and en without treating it as an added charge', async () => {
    const expense = {
      ...lawson(),
      id: 'saved-1',
      hkdAmount: 50.75,
      store: '羅森',
    };
    render(createElement(I18nextProvider, { i18n }, createElement(ExpenseCard, {
      expense,
      onEdit: () => {},
      onDelete: () => {},
    })));
    const summary = screen.getByTestId('included-tax-summary');
    expect(summary.textContent).toContain('82');
    expect(summary.textContent).not.toContain('含稅稅基');
    fireEvent.click(within(summary).getByTestId('included-tax-rates-toggle'));
    expect(summary.textContent).toContain('10%');
    expect(summary.textContent).toContain('440');
    expect(summary.textContent).toContain('40');
    expect(summary.textContent).toContain('8%');
    expect(summary.textContent).toContain('575');
    expect(summary.textContent).toContain('42');
    expect(summary.textContent).not.toContain('1097');
    expect(summary.textContent).not.toContain('933');

    cleanup();
    await i18n.changeLanguage('en');
    render(createElement(I18nextProvider, { i18n }, createElement(ExpenseCard, {
      expense,
      onEdit: () => {},
      onDelete: () => {},
    })));
    expect(screen.getByTestId('included-tax-summary').textContent).toContain('Included tax');
    expect(screen.getByTestId('included-tax-summary').textContent).toContain('82');
  });

  it('supports the 3-chip tax toggle in 稅項（選填）, persists explicit 0 when switching/unselecting on edit, and shows 1-line outer tax summary on card', () => {
    // 1. Default manual add hides 已含消費稅 and PaidAmountFormula until 稅項（選填） is opened
    const manual = renderForm();
    expect(screen.queryByTestId('included-tax')).toBeNull();
    expect(screen.queryByTestId('paid-formula-advanced')).toBeNull();
    fireEvent.click(screen.getByTestId('tax-section-toggle'));
    expect(screen.getByTestId('tax-mode-included').textContent).toBe('內含消費稅');
    expect(screen.getByTestId('tax-mode-exclusive').textContent).toBe('外加消費稅');
    expect(screen.getByTestId('tax-mode-exempt').textContent).toBe('免稅');
    manual.unmount();

    // 2. Switching from 內含消費稅 to 外加消費稅 on edit explicitly sets includedTaxAmount: 0 and clears breakdown
    const existingIncluded = {
      ...lawson(),
      id: 'switch-to-exclusive',
      store: 'Lawson',
      date: '2026-10-22',
      category: '飲食',
    };
    const edit1 = renderForm({ initial: existingIncluded });
    expect(screen.getByTestId('tax-mode-included').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('tax-mode-exclusive'));
    expect(screen.getByTestId('tax-mode-exclusive').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('商品小計（未稅）')).toBeTruthy();
    expect(screen.queryByText('商品小計（含稅）')).toBeNull();
    expect(screen.queryByTestId('included-tax')).toBeNull();
    expect(screen.queryByText('內含消費稅金額')).toBeNull();
    fireEvent.change(screen.getByLabelText('另加消費稅'), { target: { value: '100' } });
    expect(screen.getByTestId('paid-formula-equation').textContent).toBe(
      '實付金額 = 商品小計 + 另加消費稅 + 退稅優惠 + 折扣',
    );
    fireEvent.click(screen.getByTestId('form-save'));
    const savedExclusivePayload = edit1.onSave.mock.calls[0][0];
    expect(savedExclusivePayload.includedTaxAmount).toBe(0);
    expect(savedExclusivePayload.includedTaxBreakdown).toEqual([]);
    const persistedExclusive = fromRefExpense(savedExclusivePayload, { existing: existingIncluded, rate: 0.0526 });
    expect(persistedExclusive.includedTaxAmount).toBe(0);
    expect(persistedExclusive.tax).toBe(100);
    edit1.unmount();

    // 3. Switching from 外加消費稅 to 內含消費稅 (or 免稅 / unselecting) explicitly sets tax: 0 so resolveNumericField never retains old tax
    const existingExclusive = {
      id: 'switch-to-included',
      store: 'Outer Tax Shop',
      originalAmount: 1100,
      subtotal: 1000,
      tax: 100,
      currency: 'JPY',
      receiptType: 'tax_exclusive',
      date: '2026-10-22',
      category: '飲食',
    };
    const edit2 = renderForm({ initial: existingExclusive });
    expect(screen.getByTestId('tax-mode-exclusive').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('tax-mode-included'));
    expect(screen.getByTestId('tax-mode-included').getAttribute('aria-pressed')).toBe('true');
    fireEvent.change(screen.getByTestId('included-tax-amount'), { target: { value: '100' } });
    fireEvent.click(screen.getByTestId('form-save'));
    const savedIncludedPayload = edit2.onSave.mock.calls[0][0];
    expect(savedIncludedPayload.tax).toBe(0);
    expect(savedIncludedPayload.includedTaxAmount).toBe(100);
    const persistedIncluded = fromRefExpense(savedIncludedPayload, { existing: existingExclusive, rate: 0.0526 });
    expect(persistedIncluded.tax).toBe(0);
    expect(persistedIncluded.includedTaxAmount).toBe(100);

    // Tapping active chip unselects it and sets both tax: 0 and includedTaxAmount: 0
    fireEvent.click(screen.getByTestId('tax-mode-included'));
    expect(screen.getByTestId('tax-mode-included').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByTestId('form-save'));
    const unselectedPayload = edit2.onSave.mock.calls[1][0];
    expect(unselectedPayload.tax).toBe(0);
    expect(unselectedPayload.includedTaxAmount).toBe(0);
    edit2.unmount();

    // 4. Outer-tax ExpenseCard shows 1-line 外加消費稅 summary
    render(createElement(I18nextProvider, { i18n }, createElement(ExpenseCard, {
      expense: { ...existingExclusive, hkdAmount: 58 },
      onEdit: () => {},
      onDelete: () => {},
    })));
    expect(screen.getByTestId('added-tax-summary').textContent).toBe('外加消費稅 JPY 100');
  });
});
