// @vitest-environment jsdom
import { createElement, useMemo, useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { createRefTrip } from '../proto/ref/mockRefTrip';
import { applyDuplicateDecisions, createUndoState } from '../utils/duplicateDecisions';
import NotebookApp from './NotebookApp';

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

function readyItem(id, draft) {
  return {
    id,
    status: 'ready',
    fileName: `${id}.jpg`,
    hash: `${id}-hash`,
    draft,
    formData: null,
    savedExpenseId: null,
    sourceHashForced: Boolean(draft?.sourceHashForced),
  };
}

function lawsonDraft(extra = {}) {
  return {
    store: '羅森',
    storeOriginal: 'ローソン',
    date: '2026年10月18日',
    originalAmount: 1080,
    currency: 'JPY',
    items: [{ name: 'a', price: 360 }, { name: 'b', price: 360 }, { name: 'c', price: 360 }],
    scanned: true,
    ...extra,
  };
}

function familyDraft() {
  return {
    store: '全家',
    storeOriginal: 'ファミリーマート',
    date: '2026年10月19日',
    originalAmount: 640,
    currency: 'JPY',
    items: [{ name: '茶', price: 640 }],
    scanned: true,
  };
}

function Harness({
  items,
  expenses,
  onResolveDuplicateConflicts,
  inspectId = null,
}) {
  const trip = useMemo(() => {
    const base = createRefTrip();
    return { ...base, expenses };
  }, [expenses]);
  const [batchItems, setBatchItems] = useState(items);
  const [activeBatchItemId, setActiveBatchItemId] = useState(inspectId);
  const scanner = {
    isBatchActive: batchItems.length > 0,
    batchItems,
    activeBatchItemId,
    hashConflicts: [],
    scanState: { status: 'idle', message: '', draft: null, token: 0 },
    scanDraft: null,
    fileInputRef: { current: null },
    handleFileChange() {},
    confirmHashConflicts() {},
    closeHashConflicts() {},
    clearScan() {
      setBatchItems([]);
      setActiveBatchItemId(null);
    },
    markBatchItemSaved(id, savedExpenseId) {
      setBatchItems((prev) =>
        prev.map((item) =>
          String(item.id) === String(id) ? { ...item, status: 'saved', savedExpenseId } : item,
        ),
      );
      setActiveBatchItemId((current) => (String(current) === String(id) ? null : current));
    },
    removeBatchItem(id) {
      setBatchItems((prev) => prev.filter((item) => String(item.id) !== String(id)));
      setActiveBatchItemId((current) => (String(current) === String(id) ? null : current));
    },
    selectBatchItem(id) {
      setActiveBatchItemId(id);
    },
    retryBatchItem() {},
    requestAddMoreToBatch() {},
    updateBatchItemFormData() {},
  };

  return createElement(
    I18nextProvider,
    { i18n },
    createElement(NotebookApp, {
      trip,
      trips: [trip],
      today: '2026-10-22',
      initialHash: '#add',
      scanner,
      rawExpenses: expenses,
      onResolveDuplicateConflicts,
    }),
  );
}

describe('Notebook quick-edit editedAt', () => {
  it('NotebookShell stamps editedAt on exclude-from-split and assign', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/notebook/NotebookShell.jsx'),
      'utf8',
    );
    const excludeBlock = src.slice(src.indexOf('handleSetExcludeFromSplit'), src.indexOf('handleAssignExpense'));
    const assignBlock = src.slice(src.indexOf('handleAssignExpense'), src.indexOf('handleRemoveSettlement'));
    expect(excludeBlock).toContain('editedAt');
    expect(excludeBlock).toContain('new Date().toISOString()');
    expect(assignBlock).toContain('editedAt');
    expect(assignBlock).toContain('new Date().toISOString()');
  });
});

describe('NotebookApp duplicate batch flow', () => {
  it('save-all keeps non-duplicate items and reviews every conflict together', async () => {
    await i18n.changeLanguage('zh-TW');
    window.location.hash = '#add';
    const existing = [
      {
        id: 'saved-lawson',
        store: '羅森',
        storeOriginal: 'ローソン',
        date: '2026年10月18日',
        originalAmount: 1080,
        currency: 'JPY',
        items: [{ name: 'a', price: 360 }, { name: 'b', price: 360 }, { name: 'c', price: 360 }],
      },
    ];
    const resolved = [];
    render(
      createElement(Harness, {
        expenses: existing,
        items: [
          readyItem('b1', lawsonDraft()),
          readyItem('b2', familyDraft()),
        ],
        onResolveDuplicateConflicts: (conflicts, decisions) => {
          resolved.push({ conflicts, decisions });
          return { skipped: 1, kept: 0, replaced: 0, pending: 0 };
        },
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /全部儲存/ }));
    expect(await screen.findByText('發現可能重複的單據')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '確認' }));
    await waitFor(() => {
      expect(resolved).toHaveLength(1);
    });
    expect(resolved[0].conflicts).toHaveLength(1);
    expect(resolved[0].conflicts[0].batchItemId).toBe('b1');
    expect(resolved[0].decisions[resolved[0].conflicts[0].record.id]).toBe('skip');
  });

  it('two identical receipts in one batch open a batch-scoped duplicate review', async () => {
    await i18n.changeLanguage('zh-TW');
    window.location.hash = '#add';
    render(
      createElement(Harness, {
        expenses: [],
        items: [readyItem('b1', lawsonDraft()), readyItem('b2', lawsonDraft())],
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: /全部儲存/ }));
    expect(await screen.findByText('發現可能重複的單據')).toBeTruthy();
    expect(screen.getByText('同批已加入')).toBeTruthy();
  });

  it('closing the duplicate dialog does not resolve or insert conflicts', async () => {
    await i18n.changeLanguage('zh-TW');
    window.location.hash = '#add';
    const onResolve = vi.fn();
    render(
      createElement(Harness, {
        expenses: [
          {
            id: 'saved-lawson',
            store: '羅森',
            date: '2026年10月18日',
            originalAmount: 1080,
            currency: 'JPY',
            items: [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
          },
        ],
        items: [readyItem('b1', lawsonDraft())],
        onResolveDuplicateConflicts: onResolve,
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: /全部儲存/ }));
    expect(await screen.findByText('發現可能重複的單據')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '關閉且不儲存' }));
    expect(onResolve).not.toHaveBeenCalled();
    expect(screen.queryByText('發現可能重複的單據')).toBeNull();
  });

  it('shows replace undo in mock notebook mode after confirming replace', async () => {
    await i18n.changeLanguage('zh-TW');
    window.location.hash = '#add';
    render(
      createElement(Harness, {
        expenses: [
          {
            id: 'saved-lawson',
            store: '羅森',
            date: '2026年10月18日',
            originalAmount: 1080,
            currency: 'JPY',
            items: [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
          },
        ],
        items: [readyItem('b1', lawsonDraft())],
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: /全部儲存/ }));
    expect(await screen.findByText('發現可能重複的單據')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '取代舊記錄' }));
    fireEvent.click(screen.getByRole('button', { name: '確認' }));
    fireEvent.click(screen.getByRole('button', { name: '取代' }));
    expect(await screen.findByTestId('replace-undo-bar')).toBeTruthy();
    expect(screen.queryByText(/已處理重複單據/)).toBeNull();
  });

  it('renders ReplaceUndoBar in NotebookApp when production replaceUndo is passed and skips duplicate Toast on pure replace', async () => {
    await i18n.changeLanguage('zh-TW');
    window.location.hash = '#add';
    const existing = [
      {
        id: 'saved-lawson',
        store: '羅森',
        date: '2026年10月18日',
        originalAmount: 1080,
        currency: 'JPY',
        items: [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
      },
    ];

    function ProductionHarness() {
      const baseTrip = useMemo(() => createRefTrip(), []);
      const [expenses, setExpenses] = useState(existing);
      const [replaceUndo, setReplaceUndo] = useState(null);
      const trip = useMemo(() => ({ ...baseTrip, expenses }), [baseTrip, expenses]);
      const [batchItems, setBatchItems] = useState([readyItem('b1', lawsonDraft())]);
      const scanner = {
        isBatchActive: batchItems.length > 0,
        batchItems,
        activeBatchItemId: null,
        hashConflicts: [],
        scanState: { status: 'idle', message: '', draft: null, token: 0 },
        scanDraft: null,
        fileInputRef: { current: null },
        handleFileChange() {},
        confirmHashConflicts() {},
        closeHashConflicts() {},
        clearScan() {
          setBatchItems([]);
        },
        markBatchItemSaved(id, savedExpenseId) {
          setBatchItems((prev) =>
            prev.map((item) =>
              String(item.id) === String(id) ? { ...item, status: 'saved', savedExpenseId } : item,
            ),
          );
        },
        removeBatchItem(id) {
          setBatchItems((prev) => prev.filter((item) => String(item.id) !== String(id)));
        },
        selectBatchItem() {},
        retryBatchItem() {},
        requestAddMoreToBatch() {},
        updateBatchItemFormData() {},
      };

      return createElement(NotebookApp, {
        trip,
        trips: [trip],
        today: '2026-10-22',
        initialHash: '#add',
        scanner,
        rawExpenses: expenses,
        currentTripId: trip.id,
        replaceUndo,
        onUndoReplace: () => setReplaceUndo(null),
        onResolveDuplicateConflicts: (conflicts, decisions) => {
          const resolved = applyDuplicateDecisions(expenses, conflicts, decisions);
          setExpenses(resolved.expenses);
          setReplaceUndo(createUndoState(resolved.undoEntries, trip.id));
          return resolved.summary;
        },
      });
    }

    render(
      createElement(I18nextProvider, { i18n }, createElement(ProductionHarness)),
    );

    fireEvent.click(screen.getByRole('button', { name: /全部儲存/ }));
    expect(await screen.findByText('發現可能重複的單據')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '取代舊記錄' }));
    fireEvent.click(screen.getByRole('button', { name: '確認' }));
    fireEvent.click(screen.getByRole('button', { name: '取代' }));
    expect(await screen.findByTestId('replace-undo-bar')).toBeTruthy();
    expect(screen.queryByText(/已處理重複單據/)).toBeNull();
  });

  it('inspecting one batch item attaches batchItemId and leaves AddForm after confirm', async () => {
    await i18n.changeLanguage('zh-TW');
    window.location.hash = '#add';
    const resolved = [];
    render(
      createElement(Harness, {
        expenses: [
          {
            id: 'saved-lawson',
            store: '羅森',
            date: '2026年10月18日',
            originalAmount: 1080,
            currency: 'JPY',
            items: [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
          },
        ],
        items: [readyItem('b1', lawsonDraft())],
        inspectId: 'b1',
        onResolveDuplicateConflicts: (conflicts, decisions) => {
          resolved.push({ conflicts, decisions });
          return { skipped: 1, kept: 0, replaced: 0, pending: 0 };
        },
      }),
    );
    fireEvent.click(screen.getByTestId('form-save'));
    expect(await screen.findByText('發現可能重複的單據')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '確認' }));
    await waitFor(() => {
      expect(resolved).toHaveLength(1);
    });
    expect(resolved[0].conflicts[0].batchItemId).toBe('b1');
    expect(screen.queryByTestId('form-save')).toBeNull();
  });
});
