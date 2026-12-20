// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { buildBatchSavePayload } from '../../notebook/batchScanQueue';
import AddForm from './AddForm';
import { assigneeSplit, settleUp } from './refCharts';
import { DEFAULT_NEW_EXCLUDE_FROM_SPLIT, defaultNewExpensePayer, defaultPayer } from './refRules';
import { buildSettlementBoard } from './refShares';

const PEOPLE = ['共同', 'Oscar', '阿明'];
const SOLO_PEOPLE = ['共同', 'Oscar'];

afterEach(() => {
  cleanup();
});

beforeEach(async () => {
  await i18n.changeLanguage('zh-TW');
});

function renderForm(props = {}) {
  const onSave = props.onSave || vi.fn();
  const view = render(
    createElement(
      I18nextProvider,
      { i18n },
      createElement(AddForm, {
        defaultDate: '2026-10-22',
        people: PEOPLE,
        onCancel: () => {},
        ...props,
        onSave,
      }),
    ),
  );
  return { ...view, onSave };
}

function fillAndSave() {
  fireEvent.change(screen.getByTestId('form-amount'), { target: { value: '1200' } });
  fireEvent.change(document.getElementById('ref-store'), { target: { value: 'Lawson' } });
  fireEvent.click(screen.getByTestId('form-save'));
}

describe('defaultNewExpensePayer', () => {
  it('returns 共付 when there are at least two settlement participants', () => {
    expect(defaultNewExpensePayer(PEOPLE)).toBe('共付');
    expect(DEFAULT_NEW_EXCLUDE_FROM_SPLIT).toBe(true);
  });

  it('keeps defaultPayer on a single-person trip', () => {
    expect(defaultNewExpensePayer(SOLO_PEOPLE)).toBe(defaultPayer(SOLO_PEOPLE));
    expect(defaultNewExpensePayer(SOLO_PEOPLE)).toBe('Oscar');
  });
});

describe('new expense defaults: 共付 and 不用分帳', () => {
  it('a. manual new AddForm defaults to 共付 and excludeFromSplit true', () => {
    const { onSave } = renderForm();
    expect(screen.getByTestId('form-payer-共付').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('exclude-from-split-toggle').getAttribute('aria-pressed')).toBe('true');
    fillAndSave();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0].payer).toBe('共付');
    expect(onSave.mock.calls[0][0].excludeFromSplit).toBe(true);
  });

  it('b. user can switch payer to Oscar and turn 不用分帳 off independently', () => {
    const { onSave } = renderForm();
    fireEvent.click(screen.getByTestId('form-payer-Oscar'));
    expect(screen.getByTestId('form-payer-Oscar').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('exclude-from-split-toggle').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('exclude-from-split-toggle'));
    expect(screen.getByTestId('form-payer-Oscar').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('exclude-from-split-toggle').getAttribute('aria-pressed')).toBe('false');
    fillAndSave();
    expect(onSave.mock.calls[0][0].payer).toBe('Oscar');
    expect(onSave.mock.calls[0][0].excludeFromSplit).toBe(false);
  });

  it('c. editing an existing expense keeps saved payer and excludeFromSplit', () => {
    const saved = {
      id: 'e1',
      store: 'Lawson',
      originalAmount: 500,
      currency: 'JPY',
      payer: 'Oscar',
      payment: 'cash',
      category: '飲食',
      assignedTo: '共同',
      date: '2026-10-22',
      excludeFromSplit: false,
    };
    const { onSave, unmount } = renderForm({ initial: saved });
    expect(screen.getByTestId('form-payer-Oscar').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('form-payer-共付').getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByTestId('exclude-from-split-toggle').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByTestId('form-save'));
    expect(onSave.mock.calls[0][0].payer).toBe('Oscar');
    expect(onSave.mock.calls[0][0].excludeFromSplit).toBe(false);
    unmount();

    const missingFlag = { ...saved, payer: '阿明' };
    delete missingFlag.excludeFromSplit;
    const editMissing = renderForm({ initial: missingFlag });
    expect(screen.getByTestId('form-payer-阿明').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('exclude-from-split-toggle').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByTestId('form-save'));
    expect(editMissing.onSave.mock.calls[0][0].payer).toBe('阿明');
    expect(editMissing.onSave.mock.calls[0][0].excludeFromSplit).toBe(false);
    editMissing.unmount();

    const blankPayer = { ...saved, payer: '' };
    delete blankPayer.excludeFromSplit;
    const editBlank = renderForm({ initial: blankPayer });
    expect(screen.getByTestId('form-payer-Oscar').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('form-payer-共付').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByTestId('form-save'));
    expect(editBlank.onSave.mock.calls[0][0].payer).toBe('Oscar');
    expect(editBlank.onSave.mock.calls[0][0].excludeFromSplit).toBe(false);
  });

  it('d. single scan on a new AddForm prefills 共付 and excludeFromSplit true', () => {
    const { onSave } = renderForm({
      scanDraft: {
        originalAmount: 1680,
        currency: 'JPY',
        store: 'ローソン',
        date: '2026-10-22',
      },
    });
    expect(screen.getByTestId('form-payer-共付').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('exclude-from-split-toggle').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('form-save'));
    expect(onSave.mock.calls[0][0].payer).toBe('共付');
    expect(onSave.mock.calls[0][0].excludeFromSplit).toBe(true);
  });

  it('e. batch save payload uses new defaults unless the item already has formData', () => {
    const fromDraft = buildBatchSavePayload(
      {
        status: 'ready',
        draft: {
          originalAmount: 1680,
          store: 'ローソン',
          currency: 'JPY',
          date: '2026-10-22',
        },
      },
      {
        defaultDate: '2026-10-22',
        people: PEOPLE,
        paymentDefault: 'cash',
        defaultAssignee: '共同',
      },
    );
    expect(fromDraft.payer).toBe('共付');
    expect(fromDraft.excludeFromSplit).toBe(true);

    const edited = buildBatchSavePayload({
      formData: {
        amount: '880',
        store: 'Edited Shop',
        payer: 'Oscar',
        excludeFromSplit: false,
      },
      draft: { originalAmount: 100, store: 'Draft Shop' },
    });
    expect(edited.payer).toBe('Oscar');
    expect(edited.excludeFromSplit).toBe(false);
  });

  it('f. single-person trip new form keeps defaultPayer and does not offer 共付', () => {
    renderForm({ people: SOLO_PEOPLE });
    expect(screen.getByTestId('form-payer-Oscar').getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByTestId('form-payer-共付')).toBeNull();
    // Solo new expenses still default excludeFromSplit true, so the toggle is visible.
    expect(screen.getByTestId('exclude-from-split-toggle').getAttribute('aria-pressed')).toBe('true');
  });

  it('g. a saved default new expense creates no settlement debt and still counts in totals', () => {
    const expense = {
      id: 'new-default',
      store: 'Lawson',
      date: '2026-10-22',
      hkdAmount: 200,
      originalAmount: 200,
      currency: 'HKD',
      assignedTo: '共同',
      payer: '共付',
      excludeFromSplit: true,
    };
    const settled = settleUp([expense], PEOPLE);
    expect(settled.transfers).toEqual([]);
    expect(settled.rows.every((row) => row.net === 0 && row.paid === 0 && row.owed === 0)).toBe(true);

    const board = buildSettlementBoard([expense], PEOPLE);
    expect(board.pending).toEqual([]);

    const split = assigneeSplit([expense], PEOPLE);
    expect(split.total).toBe(200);
    expect(split.shares.find((row) => row.person === 'Oscar')?.share).toBe(100);
    expect(split.shares.find((row) => row.person === '阿明')?.share).toBe(100);
  });
});
