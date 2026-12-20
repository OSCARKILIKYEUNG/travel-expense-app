import { DEFAULT_NEW_EXCLUDE_FROM_SPLIT, defaultNewExpensePayer } from '../proto/ref/refRules';
import { scanResultToFormFields } from './useReceiptScan';

export const BATCH_SCAN_CONCURRENCY = 2;

let batchItemSeq = 0;

function nextBatchItemId() {
  batchItemSeq += 1;
  return `batch-${Date.now()}-${batchItemSeq}`;
}

function safeCreateObjectURL(file) {
  if (!file) return '';
  try {
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return '';
    }
    return URL.createObjectURL(file) || '';
  } catch {
    return '';
  }
}

function safeRevokeObjectURL(url) {
  if (!url) return;
  try {
    if (typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') {
      return;
    }
    URL.revokeObjectURL(url);
  } catch {
    // Ignore revoke failures in non-browser or already-revoked URLs.
  }
}

function cloneItems(items) {
  if (!Array.isArray(items)) return [];
  return items.map((item) => (item && typeof item === 'object' ? { ...item } : item));
}

function paidAmountOf(item) {
  const raw = item?.formData?.amount ?? item?.draft?.originalAmount ?? 0;
  const amount = Number(raw);
  return Number.isFinite(amount) ? amount : 0;
}

/**
 * Build a queued batch receipt row.
 *
 * @param {{
 *   file?: File | { name?: string } | null,
 *   hash?: string,
 *   index?: number,
 *   id?: string,
 * }} [input]
 */
export function createBatchItem({ file, hash, index, id, sourceHashForced = false } = {}) {
  return {
    id: id || nextBatchItemId(),
    status: 'queued',
    file: file || null,
    fileName: file?.name || 'receipt',
    hash: hash || '',
    sourceHashForced: Boolean(sourceHashForced),
    index: Number.isInteger(index) ? index : 0,
    thumbnailUrl: safeCreateObjectURL(file),
    draft: null,
    formData: null,
    edited: false,
    error: '',
    savedExpenseId: null,
    dateFallbackApplied: false,
  };
}

export function revokeBatchItemThumbnail(item) {
  safeRevokeObjectURL(item?.thumbnailUrl);
}

export function revokeBatchThumbnails(items) {
  for (const item of items || []) {
    revokeBatchItemThumbnail(item);
  }
}

export function isBatchItemSaveable(item) {
  if (!item || item.status !== 'ready') return false;
  if (item.savedExpenseId) return false;
  return paidAmountOf(item) > 0;
}

export function getSaveableBatchItems(items) {
  return (Array.isArray(items) ? items : []).filter(isBatchItemSaveable);
}

export function getBatchSummary(items) {
  const list = Array.isArray(items) ? items : [];
  const summary = {
    total: list.length,
    queued: 0,
    scanning: 0,
    ready: 0,
    error: 0,
    saved: 0,
    doneCount: 0,
    inFlightCount: 0,
    saveableCount: 0,
  };
  for (const item of list) {
    const status = item?.status;
    if (status === 'queued') summary.queued += 1;
    else if (status === 'scanning') summary.scanning += 1;
    else if (status === 'ready') summary.ready += 1;
    else if (status === 'error') summary.error += 1;
    else if (status === 'saved') summary.saved += 1;
  }
  summary.inFlightCount = summary.scanning;
  summary.doneCount = summary.ready + summary.error + summary.saved;
  summary.saveableCount = getSaveableBatchItems(list).length;
  return summary;
}

/**
 * Decide whether a resolved parse queue should enter/append Batch Mode.
 * Hash gating must already have produced `queue`.
 */
export function shouldEnterBatchMode({
  queueLength = 0,
  batchActive = false,
  appendToBatch = false,
} = {}) {
  if (appendToBatch || batchActive) return queueLength > 0;
  return queueLength >= 2;
}

export function shouldUseSinglePhotoFastPath({
  queueLength = 0,
  batchActive = false,
  appendToBatch = false,
} = {}) {
  return !appendToBatch && !batchActive && queueLength === 1;
}

/**
 * Convert a ready batch item into the same payload AddForm would save.
 */
export function buildBatchSavePayload(
  item,
  {
    defaultDate = '',
    payerDefault = '',
    paymentDefault = 'cash',
    defaultAssignee = '共同',
    now = new Date(),
    people,
  } = {},
) {
  if (item?.formData && typeof item.formData === 'object') {
    return { ...item.formData, scanned: true };
  }

  const draft = item?.draft && typeof item.draft === 'object' ? item.draft : {};
  const newPayerDefault =
    people !== undefined ? defaultNewExpensePayer(people) : payerDefault;
  const fields = scanResultToFormFields(draft, {
    defaultDate,
    now,
    currentForm: {
      payer: newPayerDefault,
      excludeFromSplit: DEFAULT_NEW_EXCLUDE_FROM_SPLIT,
    },
    payerDefault: newPayerDefault,
    paymentDefault,
    defaultAssignee,
  });
  const originalAmount = Number(fields.amount) || Number(draft.originalAmount) || 0;
  const payload = {
    ...fields,
    originalAmount,
    excludeFromSplit: Boolean(fields.excludeFromSplit),
    scanned: true,
    items: cloneItems(draft.items),
  };

  if (draft.includedTax !== undefined) payload.includedTax = draft.includedTax;
  if (draft.taxSummary !== undefined) payload.taxSummary = draft.taxSummary;
  if (Object.prototype.hasOwnProperty.call(draft, 'includedTaxAmount')) {
    payload.includedTaxAmount = draft.includedTaxAmount;
  }
  if (Object.prototype.hasOwnProperty.call(draft, 'includedTaxBreakdown')) {
    payload.includedTaxBreakdown = draft.includedTaxBreakdown;
  }
  if (draft.receiptType !== undefined) payload.receiptType = draft.receiptType;
  if (draft.sourceHash) payload.sourceHash = draft.sourceHash;
  if (item?.sourceHashForced || draft.sourceHashForced) payload.sourceHashForced = true;
  return payload;
}

function resolveRunOptions(concurrencyOrOptions, maybeOptions) {
  if (typeof concurrencyOrOptions === 'number') {
    return {
      concurrency: concurrencyOrOptions,
      ...(maybeOptions && typeof maybeOptions === 'object' ? maybeOptions : {}),
    };
  }
  if (concurrencyOrOptions && typeof concurrencyOrOptions === 'object') {
    return concurrencyOrOptions;
  }
  return maybeOptions && typeof maybeOptions === 'object' ? maybeOptions : {};
}

/**
 * Run `workerFn` over `items` with a max concurrency (default 2).
 * Stops starting new work after `err?.code === 'quota_exceeded'`.
 */
export async function runConcurrentBatch(
  items,
  workerFn,
  concurrencyOrOptions = BATCH_SCAN_CONCURRENCY,
  maybeOptions,
) {
  const options = resolveRunOptions(concurrencyOrOptions, maybeOptions);
  const concurrency = Math.max(
    1,
    Number(options.concurrency) || BATCH_SCAN_CONCURRENCY,
  );
  const list = Array.isArray(items) ? items : [];
  const onItemStart = options.onItemStart;
  const onItemSuccess = options.onItemSuccess;
  const onItemError = options.onItemError;
  let nextIndex = 0;
  let stopNew = false;
  const outcomes = new Array(list.length);

  async function worker() {
    while (!stopNew) {
      const current = nextIndex;
      nextIndex += 1;
      if (current >= list.length) return;
      const item = list[current];
      const id = item?.id ?? current;
      onItemStart?.(id, item);
      try {
        const result = await workerFn(item, current);
        outcomes[current] = { ok: true, result };
        onItemSuccess?.(id, result, item);
      } catch (err) {
        outcomes[current] = { ok: false, err };
        onItemError?.(id, err, item);
        if (err?.code === 'quota_exceeded') {
          stopNew = true;
        }
      }
    }
  }

  const workerCount = Math.min(concurrency, list.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return outcomes;
}

/**
 * Live worker pool so newly queued / retried items can join without exceeding concurrency.
 */
export function createBatchWorkerPool({
  concurrency = BATCH_SCAN_CONCURRENCY,
  workerFn,
  onItemStart,
  onItemSuccess,
  onItemError,
  getQueuedItems,
} = {}) {
  const limit = Math.max(1, Number(concurrency) || BATCH_SCAN_CONCURRENCY);
  let inFlight = 0;
  let stopped = false;
  let stopNew = false;
  const activeIds = new Set();

  const pump = () => {
    if (stopped || stopNew || typeof workerFn !== 'function') return;
    const queued = typeof getQueuedItems === 'function' ? getQueuedItems() || [] : [];
    for (const item of queued) {
      if (stopped || stopNew) break;
      if (inFlight >= limit) break;
      const id = item?.id;
      if (id != null && activeIds.has(id)) continue;
      inFlight += 1;
      if (id != null) activeIds.add(id);
      onItemStart?.(id, item);
      Promise.resolve()
        .then(() => workerFn(item))
        .then((result) => {
          if (!stopped) onItemSuccess?.(id, result, item);
        })
        .catch((err) => {
          if (!stopped) onItemError?.(id, err, item);
          if (err?.code === 'quota_exceeded') stopNew = true;
        })
        .finally(() => {
          inFlight = Math.max(0, inFlight - 1);
          if (id != null) activeIds.delete(id);
          if (!stopped) pump();
        });
    }
  };

  return {
    kick: pump,
    stop() {
      stopped = true;
      stopNew = true;
    },
    resetStopNew() {
      if (!stopped) stopNew = false;
    },
    getInFlight() {
      return inFlight;
    },
    isStopped() {
      return stopped;
    },
  };
}
