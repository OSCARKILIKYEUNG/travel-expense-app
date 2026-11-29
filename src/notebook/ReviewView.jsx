import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { dayCounter } from '../proto/shared/display';
import { fmtHKD, fmtJPY, formatNotebookDate } from '../proto/ref/refLogic';
import { buildReport, exportTripJSON, isValidISODate } from '../proto/ref/refRules';
import { dayHasStops } from './adoptPlanDraft';
import { copyTextToClipboard, downloadTextFile } from './exportActions';
import { ChapterBanner } from './magazineArt';

const paperBtn =
  'jr-btn-paper inline-flex min-h-11 min-w-11 items-center justify-center whitespace-nowrap rounded-sm px-3 py-2.5 font-hand text-sm font-bold text-ink transition-colors hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route';

/**
 * Compute real gathered trip material counts from `trip` (`前` + `中` data).
 */
export function summarizeTripMaterial(trip) {
  const daysObj =
    trip?.days && typeof trip.days === 'object' && !Array.isArray(trip.days) ? trip.days : {};
  const expenses = Array.isArray(trip?.expenses) ? trip.expenses : [];

  let itineraryDaysCount = 0;
  let stopsCount = 0;
  let notesCount = 0;
  let stickersCount = 0;

  for (const day of Object.values(daysObj)) {
    if (!day || typeof day !== 'object') continue;
    const stops = (Array.isArray(day.itinerary) ? day.itinerary : []).filter(
      (s) => String(s?.title || '').trim() || String(s?.place || '').trim(),
    );
    const hasTitleOrNote =
      Boolean(String(day.title || '').trim()) || Boolean(String(day.note || '').trim());
    if (stops.length > 0 || hasTitleOrNote || dayHasStops(day)) {
      itineraryDaysCount += 1;
    }
    stopsCount += stops.length;
    if (String(day.journal || '').trim()) {
      notesCount += 1;
    }
    if (String(day.sticker || '').trim()) {
      stickersCount += 1;
    }
  }

  const expensesCount = expenses.length;
  const totalHkd = expenses.reduce((sum, e) => sum + (Number(e?.hkdAmount) || 0), 0);
  const totalJpy = expenses
    .filter((e) => (e?.currency || e?.originalCurrency || 'JPY') === 'JPY')
    .reduce((sum, e) => sum + (Number(e?.originalAmount) || 0), 0);

  return {
    itineraryDaysCount,
    stopsCount,
    notesCount,
    stickersCount,
    notesAndStickersCount: notesCount + stickersCount,
    expensesCount,
    totalHkd,
    totalJpy,
  };
}

export default function ReviewView({
  trip,
  today,
  onOpenLedger,
  onOpenDuring,
  onToast,
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n?.resolvedLanguage || i18n?.language;

  const material = useMemo(() => summarizeTripMaterial(trip), [trip]);

  const dateLine = useMemo(() => {
    const start = formatNotebookDate(trip?.startDate, { t, lang });
    const end = formatNotebookDate(trip?.endDate, { t, lang });
    return `${start} – ${end}`;
  }, [trip?.startDate, trip?.endDate, t, lang]);

  const statusText = useMemo(() => {
    if (
      !isValidISODate(trip?.startDate) ||
      !isValidISODate(trip?.endDate) ||
      !isValidISODate(today)
    ) {
      return '';
    }
    const counter = dayCounter(trip, today);
    if (counter.phase === 'before') {
      return t('notebook.stage.statusBefore', { n: counter.n });
    }
    if (counter.phase === 'during') {
      return t('notebook.stage.statusDuring', { n: counter.n, total: counter.total });
    }
    return t('notebook.stage.statusAfterFull', { total: counter.total });
  }, [trip, today, t]);

  const handleExport = () => {
    const payload = exportTripJSON(trip);
    downloadTextFile(payload);
    onToast?.(t('notebook.toast.exportedTrip', { filename: payload.filename }));
  };

  const handleCopy = async () => {
    const report = buildReport(trip);
    const ok = await copyTextToClipboard(report);
    if (ok) onToast?.(t('notebook.toast.reportCopied'));
    else onToast?.(t('notebook.toast.reportCopyFailed'));
  };

  return (
    <div data-testid="page-review" className="jr-magazine-toc space-y-4 px-4 pb-10 pt-4 lg:mx-auto lg:max-w-5xl">
      <ChapterBanner
        stage="review"
        eyebrow={t('notebook.review.eyebrow')}
        title={t('notebook.review.title')}
        t={t}
      >
        <div
          data-testid="review-stage-status"
          className="flex flex-wrap items-center gap-2 rounded-sm border border-ink-soft/40 bg-paper-shade/85 px-3 py-1.5"
        >
          {statusText ? (
            <span className="font-hand text-xs font-bold text-stamp">{statusText}</span>
          ) : null}
          {material.expensesCount > 0 ? (
            <span className="font-sans text-xs tabular-nums text-ink">
              {t('notebook.review.statusSpendSummary', {
                hkd: fmtHKD(material.totalHkd),
                jpy: fmtJPY(material.totalJpy),
                count: material.expensesCount,
              })}
            </span>
          ) : null}
          {onOpenLedger ? (
            <button
              type="button"
              data-testid="review-status-ledger"
              onClick={onOpenLedger}
              className="inline-flex min-h-11 items-center px-2 font-hand text-xs font-bold text-route underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
            >
              {t('notebook.review.statusOpenLedger')}
            </button>
          ) : null}
        </div>
      </ChapterBanner>

      <div className="space-y-4 lg:grid lg:grid-cols-12 lg:items-start lg:gap-6 lg:space-y-0">
        {/* Left page: Gathered trip material */}
        <section
          data-testid="review-material-card"
          className="jr-taped-card jr-grid relative space-y-3 border border-ink-soft/40 px-4 pb-4 pt-5 lg:col-span-6"
        >
          <h2 className="font-hand text-xl font-bold text-ink">
            {t('notebook.review.materialTitle')}
          </h2>

          <div className="rounded-sm border border-ink-soft/40 bg-paper p-3">
            <p className="font-hand text-base font-bold text-ink">{trip?.name}</p>
            <p className="mt-0.5 font-sans text-xs tabular-nums text-ink-soft">{dateLine}</p>
          </div>

          <p className="text-sm leading-relaxed text-ink-soft">
            {t('notebook.review.materialSubtitle')}
          </p>

          <ul className="space-y-2 rounded-sm border border-ink-soft/30 bg-paper/90 p-3 text-sm text-ink">
            <li data-testid="review-material-itinerary" className="font-sans tabular-nums">
              {t('notebook.review.materialItinerary', {
                days: material.itineraryDaysCount,
                stops: material.stopsCount,
              })}
            </li>
            <li data-testid="review-material-expenses" className="font-sans tabular-nums">
              <span>{t('notebook.review.materialExpenses', { count: material.expensesCount })}</span>
              <span className="ml-2 font-semibold text-route">
                {t('notebook.review.materialExpensesTotal', {
                  hkd: fmtHKD(material.totalHkd),
                  jpy: fmtJPY(material.totalJpy),
                })}
              </span>
            </li>
            <li data-testid="review-material-notes" className="font-sans tabular-nums">
              {t('notebook.review.materialNotes', {
                notes: material.notesCount,
                stickers: material.stickersCount,
              })}
            </li>
          </ul>

          <div className="flex flex-wrap gap-2 pt-1">
            {onOpenLedger ? (
              <button
                type="button"
                data-testid="review-open-ledger"
                onClick={onOpenLedger}
                className={paperBtn}
              >
                {t('notebook.review.openLedgerLink')}
              </button>
            ) : null}
            {onOpenDuring ? (
              <button
                type="button"
                data-testid="review-open-during"
                onClick={onOpenDuring}
                className={paperBtn}
              >
                {t('notebook.review.openDuringLink')}
              </button>
            ) : null}
          </div>
        </section>

        {/* Right page: Phase-2 Diary Studio Preview & Appendix Export */}
        <section
          data-testid="review-studio-card"
          className="jr-taped-card jr-grid relative space-y-3 border border-ink-soft/40 px-4 pb-4 pt-5 lg:col-span-6"
        >
          <h2 data-testid="review-empty-title" className="font-hand text-xl font-bold text-ink">
            {t('notebook.review.emptyTitle')}
          </h2>
          <p data-testid="review-empty-body" className="text-sm leading-relaxed text-ink">
            {t('notebook.review.emptyBody')}
          </p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
            <li>{t('notebook.review.studioFeature1')}</li>
            <li>{t('notebook.review.studioFeature2')}</li>
            <li>{t('notebook.review.studioFeature3')}</li>
          </ul>

          <div className="space-y-2 border-t border-dashed border-ink-soft/40 pt-3">
            <p className="font-hand text-xs font-bold text-ink-soft">
              {t('notebook.review.exportHeading')}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="review-copy-report"
                onClick={handleCopy}
                className={paperBtn}
              >
                {t('notebook.review.copyReport')}
              </button>
              <button
                type="button"
                data-testid="review-export-json"
                onClick={handleExport}
                className={paperBtn}
              >
                {t('notebook.review.exportJson')}
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
