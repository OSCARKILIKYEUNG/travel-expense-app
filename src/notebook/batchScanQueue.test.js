// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseReceipt } from '../services/AIService';
import { sha256Hex } from '../utils/sourceHash';
import {
  BATCH_SCAN_CONCURRENCY,
  buildBatchSavePayload,
  createBatchItem,
  getBatchSummary,
  getSaveableBatchItems,
  isBatchItemSaveable,
  revokeBatchThumbnails,
  runConcurrentBatch,
  shouldEnterBatchMode,
  shouldUseSinglePhotoFastPath,
} from './batchScanQueue';
import { preparePersistedExpense } from './tripRate';
import { useReceiptScan } from './useReceiptScan';

vi.mock('../services/AIService', async () => {
  const actual = await vi.importActual('../services/AIService');
  return {
    ...actual,
    parseReceipt: vi.fn(),
  };
});

function fileFrom(text, name) {
  const bytes = new TextEncoder().encode(text);
  return {
    name,
    type: 'image/jpeg',
    size: bytes.length,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
}

function parsedReceipt(store, amount, extra = {}) {
  return {
    store,
    date: '2026年10月22日',
    total_amount: amount,
    currency: 'JPY',
    items: extra.items || [{ name: store, price: amount }],
    ...extra,
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderScanner(overrides = {}) {
  const onOpenForm = vi.fn();
  const onToast = vi.fn();
  const hook = renderHook(() =>
    useReceiptScan({
      expenses: overrides.expenses || [],
      homeCurrencyCode: 'HKD',
      tripCurrency: 'JPY',
      exchangeRates: { JPY: 19.0 },
      defaultAssignee: '共同',
      today: '2026-10-22',
      onOpenForm,
      onToast,
      ...overrides,
    }),
  );
  return { ...hook, onOpenForm, onToast };
}

async function pickFiles(scanner, files) {
  await act(async () => {
    await scanner.handleFileChange({ target: { files } });
  });
}

describe('batchScanQueue helpers', () => {
  it('routes 1 photo to the single fast path and 2+ photos into batch mode', () => {
    expect(shouldUseSinglePhotoFastPath({ queueLength: 1 })).toBe(true);
    expect(shouldEnterBatchMode({ queueLength: 1 })).toBe(false);
    expect(shouldUseSinglePhotoFastPath({ queueLength: 2 })).toBe(false);
    expect(shouldEnterBatchMode({ queueLength: 2 })).toBe(true);
    expect(
      shouldEnterBatchMode({ queueLength: 1, appendToBatch: true, batchActive: true }),
    ).toBe(true);
    expect(
      shouldUseSinglePhotoFastPath({ queueLength: 1, appendToBatch: true }),
    ).toBe(false);
  });

  it('creates queued items, summarises statuses, and revokes thumbnails safely', () => {
    const file = fileFrom('thumb', 'lawson.jpg');
    const item = createBatchItem({ file, hash: 'abc', index: 0, id: 'b1' });
    expect(item.status).toBe('queued');
    expect(item.fileName).toBe('lawson.jpg');
    expect(item.hash).toBe('abc');
    expect(item.draft).toBeNull();
    expect(item.formData).toBeNull();
    expect(item.edited).toBe(false);
    expect(item.savedExpenseId).toBeNull();
    expect(item.dateFallbackApplied).toBe(false);

    const summary = getBatchSummary([
      item,
      { ...item, id: 'b2', status: 'scanning' },
      { ...item, id: 'b3', status: 'ready', draft: { originalAmount: 1200 } },
      { ...item, id: 'b4', status: 'error' },
      { ...item, id: 'b5', status: 'saved', savedExpenseId: 'exp-1' },
    ]);
    expect(summary).toMatchObject({
      total: 5,
      queued: 1,
      scanning: 1,
      ready: 1,
      error: 1,
      saved: 1,
      inFlightCount: 1,
      saveableCount: 1,
    });
    expect(summary.doneCount).toBe(3);
    revokeBatchThumbnails([item]);
  });

  it('treats only unsaved ready items with a positive paid amount as saveable', () => {
    expect(
      isBatchItemSaveable({
        status: 'ready',
        draft: { originalAmount: 500 },
      }),
    ).toBe(true);
    expect(
      isBatchItemSaveable({
        status: 'ready',
        formData: { amount: '0' },
        draft: { originalAmount: 500 },
      }),
    ).toBe(false);
    expect(
      isBatchItemSaveable({
        status: 'saved',
        savedExpenseId: 'exp-1',
        draft: { originalAmount: 500 },
      }),
    ).toBe(false);
    expect(
      getSaveableBatchItems([
        { id: 'a', status: 'ready', draft: { originalAmount: 100 } },
        { id: 'b', status: 'ready', savedExpenseId: 'exp-2', draft: { originalAmount: 200 } },
        { id: 'c', status: 'error', draft: { originalAmount: 300 } },
      ]).map((item) => item.id),
    ).toEqual(['a']);
  });

  it('builds a save payload from edited formData or from the scan draft', () => {
    const edited = buildBatchSavePayload({
      formData: {
        amount: '880',
        store: 'Edited Shop',
        payer: '共付',
        excludeFromSplit: true,
        items: [{ name: '茶', price: 880, assignedTo: 'Oscar' }],
      },
      draft: { originalAmount: 100, store: 'Draft Shop' },
    });
    expect(edited.scanned).toBe(true);
    expect(edited.payer).toBe('共付');
    expect(edited.excludeFromSplit).toBe(true);
    expect(edited.items[0].assignedTo).toBe('Oscar');

    const fromDraft = buildBatchSavePayload(
      {
        draft: {
          originalAmount: 1680,
          store: 'ローソン',
          currency: 'JPY',
          items: [
            { name: '炸雞塊', price: 248, assignedTo: '共同' },
            { name: '便當', price: 1432, priceActual: 1432, assignedTo: 'Oscar' },
          ],
          includedTaxAmount: 82,
          includedTaxBreakdown: [{ ratePercent: 10, includedTaxAmount: 82 }],
        },
      },
      {
        defaultDate: '2026-10-22',
        payerDefault: 'Oscar',
        paymentDefault: 'cash',
        defaultAssignee: '共同',
        now: new Date(2026, 9, 22, 16, 45),
      },
    );
    expect(fromDraft.scanned).toBe(true);
    expect(fromDraft.originalAmount).toBe(1680);
    expect(fromDraft.items).toHaveLength(2);
    expect(fromDraft.items[1].assignedTo).toBe('Oscar');
    expect(fromDraft.items[1].priceActual).toBe(1432);
    expect(fromDraft.includedTaxAmount).toBe(82);

    const { record } = preparePersistedExpense(fromDraft, {
      scanBase: {
        originalAmount: 1680,
        store: 'ローソン',
        items: fromDraft.items,
        sourceHash: 'hash-1',
      },
      tripCurrency: 'JPY',
      exchangeRates: { JPY: 19.01 },
    });
    expect(record.originalAmount).toBe(1680);
    expect(record.items[1].assignedTo).toBe('Oscar');
  });

  it('enforces max 2 concurrent workers and stops new starts on quota_exceeded', async () => {
    expect(BATCH_SCAN_CONCURRENCY).toBe(2);
    let inFlight = 0;
    let peak = 0;
    const gates = [deferred(), deferred(), deferred(), deferred()];
    const items = gates.map((_, index) => ({ id: `q${index}` }));
    const started = [];

    const run = runConcurrentBatch(
      items,
      async (item) => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        started.push(item.id);
        await gates[Number(item.id.slice(1))].promise;
        inFlight -= 1;
        return item.id;
      },
      BATCH_SCAN_CONCURRENCY,
    );

    await waitFor(() => {
      expect(started.length).toBe(2);
    });
    expect(peak).toBeLessThanOrEqual(2);
    gates[0].resolve();
    await waitFor(() => {
      expect(started.length).toBe(3);
    });
    expect(peak).toBeLessThanOrEqual(2);
    gates[1].resolve();
    gates[2].resolve();
    await waitFor(() => {
      expect(started.length).toBe(4);
    });
    gates[3].resolve();
    await run;
    expect(peak).toBe(2);
    expect(started).toEqual(['q0', 'q1', 'q2', 'q3']);

    const quotaStarted = [];
    const quotaGates = [deferred(), deferred(), deferred()];
    const quotaRun = runConcurrentBatch(
      quotaGates.map((_, index) => ({ id: `k${index}` })),
      async (item) => {
        quotaStarted.push(item.id);
        await quotaGates[Number(item.id.slice(1))].promise;
        if (item.id === 'k0') {
          const err = new Error('quota');
          err.code = 'quota_exceeded';
          throw err;
        }
        return item.id;
      },
      BATCH_SCAN_CONCURRENCY,
    );
    await waitFor(() => {
      expect(quotaStarted).toEqual(['k0', 'k1']);
    });
    quotaGates[0].resolve();
    quotaGates[1].resolve();
    await quotaRun;
    expect(quotaStarted).toEqual(['k0', 'k1']);
  });
});

describe('useReceiptScan batch mode', () => {
  beforeEach(() => {
    parseReceipt.mockReset();
  });

  it('keeps the 1-photo fast path and enters batch mode for 2+ photos', async () => {
    parseReceipt.mockImplementation(async (file) =>
      parsedReceipt(file.name.replace('.jpg', ''), file.name === 'a.jpg' ? 500 : 800),
    );
    const { result, onOpenForm } = renderScanner();

    await pickFiles(result.current, [fileFrom('one', 'a.jpg')]);
    await waitFor(() => {
      expect(result.current.scanState.status).toBe('ready');
    });
    expect(result.current.isBatchActive).toBe(false);
    expect(result.current.scanDraft?.originalAmount).toBe(500);
    expect(onOpenForm).toHaveBeenCalled();

    act(() => {
      result.current.clearScan();
    });

    await pickFiles(result.current, [fileFrom('one', 'a.jpg'), fileFrom('two', 'b.jpg')]);
    await waitFor(() => {
      expect(result.current.batchItems).toHaveLength(2);
      expect(result.current.batchItems.every((item) => item.status === 'ready')).toBe(true);
    });
    expect(result.current.isBatchActive).toBe(true);
    expect(result.current.scanDraft).toBeNull();
    expect(result.current.batchItems.map((item) => item.draft.originalAmount).sort()).toEqual([
      500, 800,
    ]);
  });

  it('never runs more than 2 parseReceipt calls at once', async () => {
    const gates = [];
    let inFlight = 0;
    let peak = 0;
    parseReceipt.mockImplementation((file) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      const gate = deferred();
      gates.push({ file, gate });
      return gate.promise.finally(() => {
        inFlight -= 1;
      });
    });

    const { result } = renderScanner();
    const files = [
      fileFrom('1', 'a.jpg'),
      fileFrom('2', 'b.jpg'),
      fileFrom('3', 'c.jpg'),
      fileFrom('4', 'd.jpg'),
    ];
    let pending;
    act(() => {
      pending = result.current.handleFileChange({ target: { files } });
    });

    await waitFor(() => {
      expect(gates.length).toBe(2);
    });
    expect(peak).toBeLessThanOrEqual(2);

    await act(async () => {
      gates[0].gate.resolve(parsedReceipt('A', 100));
      gates[1].gate.resolve(parsedReceipt('B', 200));
    });
    await waitFor(() => {
      expect(gates.length).toBe(4);
    });
    expect(peak).toBeLessThanOrEqual(2);

    await act(async () => {
      gates[2].gate.resolve(parsedReceipt('C', 300));
      gates[3].gate.resolve(parsedReceipt('D', 400));
      await pending;
    });
    await waitFor(() => {
      expect(result.current.batchItems.every((item) => item.status === 'ready')).toBe(true);
    });
    expect(peak).toBe(2);
  });

  it('keeps other items moving after a partial failure and succeeds on retry', async () => {
    parseReceipt.mockImplementation(async (file) => {
      if (file.name === 'bad.jpg') {
        throw new Error('scan failed');
      }
      return parsedReceipt(file.name, 700);
    });
    const { result } = renderScanner();
    await pickFiles(result.current, [
      fileFrom('ok-a', 'ok-a.jpg'),
      fileFrom('bad', 'bad.jpg'),
      fileFrom('ok-b', 'ok-b.jpg'),
    ]);
    await waitFor(() => {
      const statuses = result.current.batchItems.map((item) => item.status).sort();
      expect(statuses).toEqual(['error', 'ready', 'ready']);
    });

    const failed = result.current.batchItems.find((item) => item.status === 'error');
    parseReceipt.mockImplementation(async (file) => parsedReceipt(file.name, 700));
    await act(async () => {
      result.current.retryBatchItem(failed.id);
    });
    await waitFor(() => {
      expect(result.current.batchItems.every((item) => item.status === 'ready')).toBe(true);
    });
    expect(result.current.batchItems.filter((item) => item.fileName.startsWith('ok-'))).toHaveLength(
      2,
    );
  });

  it('appends more photos while a batch is already active', async () => {
    parseReceipt.mockImplementation(async (file) => parsedReceipt(file.name, 640));
    const { result } = renderScanner();
    await pickFiles(result.current, [fileFrom('a', 'a.jpg'), fileFrom('b', 'b.jpg')]);
    await waitFor(() => {
      expect(result.current.batchItems).toHaveLength(2);
    });

    act(() => {
      result.current.requestAddMoreToBatch();
    });
    await pickFiles(result.current, [fileFrom('c', 'c.jpg')]);
    await waitFor(() => {
      expect(result.current.batchItems).toHaveLength(3);
      expect(result.current.batchItems.every((item) => item.status === 'ready')).toBe(true);
    });
    expect(result.current.isBatchActive).toBe(true);
  });

  it('preserves 共付, excludeFromSplit, and per-item assignedTo after a batch edit', async () => {
    parseReceipt.mockImplementation(async (file) =>
      parsedReceipt(file.name, 900, {
        items: [
          { name: '茶', price: 300 },
          { name: '飯', price: 600 },
        ],
      }),
    );
    const { result } = renderScanner();
    await pickFiles(result.current, [fileFrom('a', 'a.jpg'), fileFrom('b', 'b.jpg')]);
    await waitFor(() => {
      expect(result.current.batchItems.every((item) => item.status === 'ready')).toBe(true);
    });

    const target = result.current.batchItems[0];
    act(() => {
      result.current.selectBatchItem(target.id);
    });
    expect(result.current.activeBatchItemId).toBe(target.id);

    act(() => {
      result.current.updateBatchItemFormData(target.id, {
        amount: '900',
        originalAmount: 900,
        store: 'Edited',
        payer: '共付',
        excludeFromSplit: true,
        items: [
          { name: '茶', price: 300, assignedTo: 'Oscar' },
          { name: '飯', price: 600, assignedTo: '阿明' },
        ],
      });
    });

    const edited = result.current.batchItems.find((item) => item.id === target.id);
    expect(result.current.activeBatchItemId).toBeNull();
    expect(edited.edited).toBe(true);
    expect(edited.status).toBe('ready');
    expect(edited.formData.payer).toBe('共付');
    expect(edited.formData.excludeFromSplit).toBe(true);
    expect(edited.formData.items.map((row) => row.assignedTo)).toEqual(['Oscar', '阿明']);

    const payload = buildBatchSavePayload(edited, { payerDefault: 'Oscar' });
    expect(payload.payer).toBe('共付');
    expect(payload.excludeFromSplit).toBe(true);
    expect(payload.items[0].assignedTo).toBe('Oscar');
  });

  it('never double-saves after save-one and save-all selection', async () => {
    parseReceipt.mockImplementation(async (file) => parsedReceipt(file.name, 510));
    const { result } = renderScanner();
    await pickFiles(result.current, [fileFrom('a', 'a.jpg'), fileFrom('b', 'b.jpg')]);
    await waitFor(() => {
      expect(result.current.batchItems.every((item) => item.status === 'ready')).toBe(true);
    });

    const [first, second] = result.current.batchItems;
    act(() => {
      result.current.markBatchItemSaved(first.id, 'exp-first');
    });
    const saveable = getSaveableBatchItems(result.current.batchItems);
    expect(saveable.map((item) => item.id)).toEqual([second.id]);
    expect(result.current.batchItems.find((item) => item.id === first.id).status).toBe('saved');

    act(() => {
      result.current.markBatchItemSaved(second.id, 'exp-second');
    });
    expect(getSaveableBatchItems(result.current.batchItems)).toEqual([]);
  });

  it('resolves hash conflicts into the batch queue or the single-file fast path', async () => {
    parseReceipt.mockImplementation(async (file) => parsedReceipt(file.name, 430));
    const dupFile = fileFrom('same-bytes', 'dup.jpg');
    const freshA = fileFrom('fresh-a', 'fresh-a.jpg');
    const freshB = fileFrom('fresh-b', 'fresh-b.jpg');
    const dupHash = await sha256Hex(dupFile);

    const batchHook = renderScanner({
      expenses: [{ id: 1, sourceHash: dupHash, store: 'Saved', date: '2026年10月22日' }],
    });
    await pickFiles(batchHook.result.current, [dupFile, freshA, freshB]);
    await waitFor(() => {
      expect(batchHook.result.current.hashConflicts.length).toBeGreaterThan(0);
    });
    await act(async () => {
      batchHook.result.current.confirmHashConflicts({});
    });
    await waitFor(() => {
      expect(batchHook.result.current.batchItems).toHaveLength(2);
      expect(batchHook.result.current.batchItems.every((item) => item.status === 'ready')).toBe(
        true,
      );
    });
    expect(batchHook.result.current.isBatchActive).toBe(true);
    expect(parseReceipt).toHaveBeenCalledTimes(2);

    parseReceipt.mockClear();
    const singleHook = renderScanner({
      expenses: [{ id: 1, sourceHash: dupHash, store: 'Saved', date: '2026年10月22日' }],
    });
    await pickFiles(singleHook.result.current, [dupFile, freshA]);
    await waitFor(() => {
      expect(singleHook.result.current.hashConflicts.length).toBeGreaterThan(0);
    });
    await act(async () => {
      singleHook.result.current.confirmHashConflicts({});
    });
    await waitFor(() => {
      expect(singleHook.result.current.scanState.status).toBe('ready');
    });
    expect(singleHook.result.current.isBatchActive).toBe(false);
    expect(singleHook.result.current.scanDraft?.originalAmount).toBe(430);
    expect(parseReceipt).toHaveBeenCalledTimes(1);
  });
});
