import { useTranslation } from 'react-i18next';
import '../../i18n';
import { getBatchSummary, getSaveableBatchItems } from '../../notebook/batchScanQueue';
import { formatNumber } from '../../utils/currency';
import { normalizeDate } from '../../utils/duplicates';
import { Icon } from './parts';
import { defaultNewExpensePayer } from './refRules';
import { isJointPayer } from './refShares';

const COMPACT_CURRENCY_PREFIX = {
  JPY: '¥',
  HKD: 'HK$',
  USD: 'US$',
  TWD: 'NT$',
  EUR: '€',
  GBP: '£',
  KRW: '₩',
  THB: '฿',
  CNY: 'CN¥',
};

function formatCompactMoney(amount, currency = 'JPY') {
  const code = String(currency || 'JPY').trim().toUpperCase() || 'JPY';
  const prefix = COMPACT_CURRENCY_PREFIX[code];
  const digits = formatNumber(amount, 'auto');
  return prefix ? `${prefix}${digits}` : `${code} ${digits}`;
}

function itemAmount(item) {
  const raw = item?.formData?.amount ?? item?.formData?.originalAmount ?? item?.draft?.originalAmount ?? '';
  const amount = Number(raw);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function itemCurrency(item, fallback = 'JPY') {
  const raw = item?.formData?.currency || item?.draft?.currency || item?.draft?.originalCurrency || fallback;
  return String(raw || fallback).trim().toUpperCase() || 'JPY';
}

function itemStore(item) {
  return String(item?.formData?.store || item?.draft?.store || '').trim();
}

function formatShortDate(item) {
  const raw = String(item?.formData?.date ?? item?.draft?.date ?? '').trim();
  if (!raw) return '';
  const normalized = normalizeDate(raw) || raw;
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalized);
  if (isoMatch) {
    return `${Number(isoMatch[2])}/${Number(isoMatch[3])}`;
  }
  if (/^\d{1,2}\/\d{1,2}$/.test(normalized)) {
    return normalized;
  }
  return '';
}

function resolvePayerText(item, people, t) {
  const raw = String(item?.formData?.payer ?? item?.draft?.payer ?? '').trim();
  if (isJointPayer(raw)) return t('notebook.addForm.jointPayer');
  if (raw && raw !== '共同') return raw;
  const fallback = defaultNewExpensePayer(Array.isArray(people) ? people : []);
  return fallback && fallback !== '共同' ? fallback : '';
}

function resolveItemCount(item) {
  if (Array.isArray(item?.formData?.items)) return item.formData.items.length;
  if (Array.isArray(item?.draft?.items)) return item.draft.items.length;
  return 0;
}

function resolveSummaryText(summary, t) {
  const isScanning = summary.queued > 0 || summary.scanning > 0;
  if (isScanning) {
    return t('notebook.batchScan.summaryScanning', {
      done: summary.doneCount,
      total: summary.total,
    });
  }
  if (summary.error > 0) {
    return t('notebook.batchScan.summaryWithErrors', {
      ok: summary.ready + summary.saved,
      error: summary.error,
    });
  }
  if (summary.saved > 0) {
    return t('notebook.batchScan.summarySavedProgress', {
      ready: summary.saveableCount,
      saved: summary.saved,
    });
  }
  return t('notebook.batchScan.summaryDone', {
    count: summary.total,
  });
}

function buildTotalPreview(items, accountingCurrency, activeRate, t) {
  const saveable = getSaveableBatchItems(items);
  const pool =
    saveable.length > 0
      ? saveable
      : (Array.isArray(items) ? items : []).filter(
          (item) => item?.status === 'ready' && itemAmount(item) != null,
        );
  if (pool.length === 0) return '';

  let homeTotal = 0;
  let foreignTotal = 0;
  const currencies = new Set();

  for (const item of pool) {
    const amt = itemAmount(item);
    if (amt == null) continue;
    const cur = itemCurrency(item, 'JPY');
    currencies.add(cur);
    foreignTotal += amt;
    homeTotal += cur === accountingCurrency ? Math.round(amt) : Math.round(amt * activeRate);
  }

  if (homeTotal <= 0) return '';
  const singleCurrency = currencies.size === 1 ? [...currencies][0] : null;
  if (singleCurrency && singleCurrency !== accountingCurrency) {
    return t('notebook.batchScan.totalPreview', {
      foreign: formatCompactMoney(foreignTotal, singleCurrency),
      home: formatCompactMoney(homeTotal, accountingCurrency),
    });
  }
  return t('notebook.batchScan.totalPreviewHomeOnly', {
    home: formatCompactMoney(homeTotal, accountingCurrency),
  });
}

function ReceiptThumb({ thumbnailUrl }) {
  if (thumbnailUrl) {
    return (
      <img
        src={thumbnailUrl}
        alt=""
        className="h-12 w-12 shrink-0 rounded-sm border border-ink-soft/30 bg-paper-shade object-cover"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-sm border border-ink-soft/30 bg-paper-shade text-ink-muted"
    >
      {Icon.camera('h-4 w-4')}
    </span>
  );
}

export default function BatchScanPanel({
  items = [],
  rate = 0.0526,
  accountingCurrency = 'HKD',
  people = [],
  onInspect,
  onRetry,
  onRemove,
  onAddMore,
  onSaveAll,
  onCancel,
}) {
  const { t } = useTranslation();
  const list = Array.isArray(items) ? items : [];
  const summary = getBatchSummary(list);
  const homeCode = String(accountingCurrency || 'HKD').trim().toUpperCase() || 'HKD';
  const activeRate = Number(rate) > 0 ? Number(rate) : 0.0526;
  const isScanning = summary.queued > 0 || summary.scanning > 0;
  const summaryText = resolveSummaryText(summary, t);
  const totalPreview = buildTotalPreview(list, homeCode, activeRate, t);
  const progressPct =
    summary.total > 0
      ? Math.min(
          100,
          Math.max(
            isScanning ? 12 : 0,
            Math.round((summary.doneCount / summary.total) * 100),
          ),
        )
      : 0;

  return (
    <section
      data-testid="batch-scan-panel"
      data-people-count={Array.isArray(people) ? people.length : 0}
      className="w-full max-w-full min-w-0 space-y-2.5 px-4 pb-6 pt-3.5 lg:mx-auto lg:max-w-2xl"
    >
      {/* 1. Compact Header Row: Back icon + single crisp title + Add more pill */}
      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            data-testid="batch-scan-cancel"
            aria-label={t('notebook.batchScan.cancel')}
            onClick={onCancel}
            className="jr-btn-paper inline-flex h-10 w-10 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-sm p-0 text-ink transition-colors hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
          >
            {Icon.back('h-5 w-5')}
          </button>
          <h1 className="min-w-0 truncate font-hand text-xl font-bold leading-tight tracking-wider text-ink sm:text-2xl">
            {t('notebook.batchScan.title')}
          </h1>
        </div>
        <button
          type="button"
          data-testid="batch-scan-add-more"
          onClick={onAddMore}
          className="jr-btn-paper inline-flex h-10 min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-sm px-2.5 py-1 font-hand text-xs font-bold text-ink transition-colors hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
        >
          {t('notebook.batchScan.addMore')}
        </button>
      </div>

      {/* Single compact progress strip */}
      <div
        data-testid="batch-scan-summary"
        data-scanning={isScanning ? 'true' : 'false'}
        className="space-y-1.5 rounded-sm border border-ink-soft/35 bg-cream-soft/85 px-3 py-2"
      >
        <div className="flex min-w-0 items-center justify-between gap-2">
          <span className="min-w-0 truncate font-hand text-xs font-bold text-ink">
            {summaryText}
          </span>
          <span className="shrink-0 whitespace-nowrap font-display text-xs tabular-nums text-ink-muted">
            {summary.doneCount}/{summary.total}
          </span>
        </div>
        <div className="h-[3px] w-full overflow-hidden rounded-full bg-paper-shade">
          <div
            className={`h-full rounded-full transition-all duration-200 ${
              summary.error > 0 && !isScanning ? 'bg-stamp' : 'bg-route'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* 2. Compact Receipt Queue Rows */}
      <ul className="m-0 list-none space-y-2 p-0">
        {list.map((item) => {
          const amount = itemAmount(item);
          const currency = itemCurrency(item, 'JPY');
          const homeAmount =
            amount == null
              ? null
              : currency === homeCode
                ? Math.round(amount)
                : Math.round(amount * activeRate);
          const store = itemStore(item);
          const displayTitle =
            store ||
            item.fileName ||
            (item.status === 'scanning' || item.status === 'queued'
              ? t('notebook.batchScan.scanning')
              : t('common.unnamedStore'));
          const shortDate = formatShortDate(item);
          const payerText = resolvePayerText(item, people, t);
          const itemCount = resolveItemCount(item);
          const excludeFromSplit = Boolean(
            item?.formData?.excludeFromSplit ?? item?.draft?.excludeFromSplit,
          );
          const metaParts = [];
          if (shortDate) metaParts.push(shortDate);
          if (payerText) metaParts.push(payerText);
          if (itemCount > 0) {
            metaParts.push(t('notebook.batchScan.itemCount', { count: itemCount }));
          }
          const metaText = metaParts.join(' · ');
          const isSaved = item.status === 'saved';
          const isError = item.status === 'error';
          const isPending = item.status === 'queued' || item.status === 'scanning';
          const canInspect = !isSaved && !isError && (item.status === 'ready' || Boolean(item.formData));

          const centerContent = (
            <div className="min-w-0 flex-1 space-y-0.5">
              {/* Line 1: Store name (left) + tabular amount (right) */}
              <div className="flex min-w-0 items-baseline justify-between gap-2">
                <p
                  className={`m-0 min-w-0 flex-1 truncate font-hand text-sm font-bold leading-snug ${
                    isSaved ? 'text-ink-soft' : 'text-ink'
                  }`}
                >
                  {displayTitle}
                </p>
                {amount != null ? (
                  <span className="shrink-0 whitespace-nowrap font-display text-sm font-bold tabular-nums text-ink">
                    {formatCompactMoney(amount, currency)}
                    {currency !== homeCode && homeAmount != null ? (
                      <span className="ml-1 text-xs font-normal text-ink-muted">
                        / {formatCompactMoney(homeAmount, homeCode)}
                      </span>
                    ) : null}
                  </span>
                ) : isPending ? (
                  <span
                    aria-hidden="true"
                    className="skeleton-blob inline-block h-3.5 w-14 shrink-0 animate-pulse rounded-sm"
                  />
                ) : null}
              </div>

              {/* Line 2: Compact metadata or status pill */}
              <div className="flex min-w-0 items-center gap-1.5 text-xs leading-tight text-ink-muted">
                {item.status === 'queued' && (
                  <span className="inline-flex shrink-0 items-center rounded-sm border border-ink-soft/35 bg-paper-shade px-1.5 py-0.5 font-hand text-xs font-bold leading-none text-ink-soft">
                    {t('notebook.batchScan.queued')}
                  </span>
                )}
                {item.status === 'scanning' && (
                  <span className="inline-flex shrink-0 items-center rounded-sm border border-route/35 bg-route-soft/75 px-1.5 py-0.5 font-hand text-xs font-bold leading-none text-route">
                    {t('notebook.batchScan.scanning')}
                  </span>
                )}
                {isSaved && (
                  <span className="inline-flex shrink-0 items-center rounded-sm border border-sage-ink/35 bg-sage-soft px-1.5 py-0.5 font-hand text-xs font-bold leading-none text-sage-ink">
                    {t('notebook.batchScan.saved')}
                  </span>
                )}
                {isError && (
                  <>
                    <span className="inline-flex shrink-0 items-center rounded-sm border border-stamp/45 bg-coral-soft/65 px-1.5 py-0.5 font-hand text-xs font-bold leading-none text-stamp">
                      {t('notebook.batchScan.error')}
                    </span>
                    <span className="min-w-0 truncate font-semibold text-stamp">
                      {item.error || t('notebook.scan.errorDefault')}
                    </span>
                  </>
                )}
                {!isError && item.edited && !isSaved && (
                  <span className="inline-flex shrink-0 items-center rounded-sm border border-route/35 bg-route-soft/65 px-1.5 py-0.5 font-hand text-xs font-bold leading-none text-route">
                    {t('notebook.batchScan.edited')}
                  </span>
                )}
                {!isError && !isPending && metaText && (
                  <span className="min-w-0 truncate font-display tabular-nums text-ink-muted">
                    {metaText}
                  </span>
                )}
                {!isError && !isPending && !isSaved && !metaText && !item.edited && (
                  <span className="min-w-0 truncate font-hand text-ink-muted">
                    {t('notebook.batchScan.ready')}
                  </span>
                )}
                {!isError && excludeFromSplit && (
                  <span className="inline-flex shrink-0 items-center rounded-sm border border-ink-soft/35 bg-paper-shade/85 px-1.5 py-0.5 font-hand text-xs font-bold leading-none text-ink-soft">
                    {t('notebook.addForm.excludeFromSplit')}
                  </span>
                )}
              </div>
            </div>
          );

          const rowCardClass = isSaved
            ? 'jr-taped-card flex min-w-0 items-center gap-2 border-dashed border-ink-soft/35 bg-paper-shade/45 px-2.5 py-2 opacity-80'
            : isError
              ? 'jr-taped-card flex min-w-0 items-center gap-2 border-stamp/55 bg-coral-soft/15 px-2.5 py-2'
              : 'jr-taped-card jr-paper flex min-w-0 items-center gap-1.5 bg-paper px-2.5 py-2';

          return (
            <li
              key={item.id}
              data-testid="batch-scan-row"
              data-status={item.status}
              className={rowCardClass}
            >
              {canInspect ? (
                <button
                  type="button"
                  data-testid="batch-scan-inspect"
                  onClick={() => onInspect?.(item.id)}
                  className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-sm py-0.5 text-left transition-colors hover:bg-paper-shade/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
                >
                  <ReceiptThumb thumbnailUrl={item.thumbnailUrl} />
                  {centerContent}
                  <span aria-hidden="true" className="shrink-0 text-ink-muted">
                    {Icon.chevR('h-4 w-4')}
                  </span>
                </button>
              ) : (
                <div className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 py-0.5">
                  <ReceiptThumb thumbnailUrl={item.thumbnailUrl} />
                  {centerContent}
                </div>
              )}

              {!isSaved && (
                <div className="flex shrink-0 items-center gap-1">
                  {isError && (
                    <button
                      type="button"
                      data-testid="batch-scan-retry"
                      onClick={() => onRetry?.(item.id)}
                      className="jr-btn-paper inline-flex h-9 min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-sm px-2.5 py-1 font-hand text-xs font-bold text-ink transition-colors hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
                    >
                      {t('notebook.batchScan.retry')}
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="batch-scan-remove"
                    aria-label={t('notebook.batchScan.removeAria', {
                      store: displayTitle,
                    })}
                    onClick={() => onRemove?.(item.id)}
                    className="inline-flex h-9 w-9 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-paper-shade hover:text-stamp focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
                  >
                    {Icon.x('h-4 w-4')}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {/* 3. In-flow Bottom Action Bar (Above BottomNav) */}
      <div className="jr-taped-card space-y-2 bg-paper px-3 py-2.5">
        {totalPreview && (
          <p
            data-testid="batch-scan-total"
            className="text-right font-display text-xs font-bold tabular-nums text-ink-soft"
          >
            {totalPreview}
          </p>
        )}
        <button
          type="button"
          data-testid="batch-scan-save-all"
          onClick={onSaveAll}
          disabled={summary.saveableCount <= 0}
          className="jr-btn-navy inline-flex h-11 min-h-11 w-full items-center justify-center rounded-sm px-4 font-hand text-sm font-bold text-paper transition-opacity disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
        >
          {summary.saveableCount > 0
            ? t('notebook.batchScan.saveAllCount', { count: summary.saveableCount })
            : t('notebook.batchScan.saveAll')}
        </button>
      </div>
    </section>
  );
}
