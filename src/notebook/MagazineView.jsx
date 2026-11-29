import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { budgetRemaining } from '../proto/ref/homeCost';
import { fmtHKD, formatNotebookDate } from '../proto/ref/refLogic';
import { buildReport, exportTripJSON, isValidISODate } from '../proto/ref/refRules';
import { dayCounter } from '../proto/shared/display';
import { copyTextToClipboard, downloadTextFile } from './exportActions';
import {
  CardWashiStrip,
  InkSeal,
  IssueMasthead,
  LOGIN_COVER_CREDITS_HREF,
  ScenicPlate,
  resolveIssueMastheadCover,
} from './magazineArt';
import { readSavedPlanDraft } from './PlanView';
import { summarizeTripMaterial } from './ReviewView';
import { defaultTripStage } from './tripStage';

const primaryBtn =
  'jr-btn-navy inline-flex min-h-11 w-full items-center justify-center whitespace-nowrap rounded-sm px-3.5 py-2.5 font-hand text-sm font-bold text-paper transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route';
const quickBtn =
  'jr-btn-paper inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-sm px-2.5 py-2 font-hand text-xs font-bold text-ink transition-colors hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route';

function extractFirstStopsPreview(trip, today) {
  const daysObj =
    trip?.days && typeof trip.days === 'object' && !Array.isArray(trip.days) ? trip.days : {};
  const pickStops = (day) =>
    (Array.isArray(day?.itinerary) ? day.itinerary : [])
      .map((s) => String(s?.title || s?.place || '').trim())
      .filter(Boolean)
      .slice(0, 2);

  if (today && daysObj[today]) {
    const todayStops = pickStops(daysObj[today]);
    if (todayStops.length > 0) return todayStops.join(' → ');
  }

  const sortedIsos = Object.keys(daysObj).sort();
  for (const iso of sortedIsos) {
    const stops = pickStops(daysObj[iso]);
    if (stops.length > 0) return stops.join(' → ');
  }
  return '';
}

export default function MagazineView({
  trip,
  today,
  loginCoverId,
  onOpenPlan,
  onOpenDuring,
  onOpenReview,
  onOpenPlanSettings,
  onOpenPlanImport,
  onOpenAdd,
  onOpenLedger,
  onOpenCharts,
  onToast,
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n?.resolvedLanguage || i18n?.language;

  const focusStage = useMemo(() => defaultTripStage(trip, today), [trip, today]);
  const [activeTocStage, setActiveTocStage] = useState(focusStage);
  const issueCover = useMemo(
    () => resolveIssueMastheadCover(loginCoverId, trip),
    [loginCoverId, trip],
  );

  const pageRefs = {
    plan: useRef(null),
    during: useRef(null),
    review: useRef(null),
  };

  useEffect(() => {
    setActiveTocStage(focusStage);
    const targetEl = pageRefs[focusStage]?.current;
    if (targetEl && typeof targetEl.scrollIntoView === 'function') {
      try {
        targetEl.scrollIntoView({ behavior: 'auto', inline: 'center', block: 'nearest' });
      } catch {
        // Ignore in environments where scrollIntoView options are unsupported
      }
    }
  }, [focusStage, trip?.id]);

  const handleTocJump = (stage) => {
    setActiveTocStage(stage);
    const targetEl = pageRefs[stage]?.current;
    if (targetEl && typeof targetEl.scrollIntoView === 'function') {
      try {
        targetEl.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      } catch {
        // Ignore in environments where scrollIntoView options are unsupported
      }
    }
  };

  const dateLine = useMemo(() => {
    const start = formatNotebookDate(trip?.startDate, { t, lang });
    const end = formatNotebookDate(trip?.endDate, { t, lang });
    return `${start} – ${end}`;
  }, [trip?.startDate, trip?.endDate, t, lang]);

  const counter = useMemo(() => {
    if (
      !isValidISODate(trip?.startDate) ||
      !isValidISODate(trip?.endDate) ||
      !isValidISODate(today)
    ) {
      return { phase: 'during', n: 1, total: 1 };
    }
    return dayCounter(trip, today);
  }, [trip, today]);

  const statusLine = useMemo(() => {
    if (counter.phase === 'before') {
      return t('notebook.stage.statusBefore', { n: counter.n });
    }
    if (counter.phase === 'after') {
      return t('notebook.stage.statusAfterFull', { total: counter.total });
    }
    return t('notebook.stage.statusDuring', { n: counter.n, total: counter.total });
  }, [counter, t]);

  const budget = trip?.settings?.budget ?? null;
  const savedDraft = useMemo(() => readSavedPlanDraft(trip?.id), [trip?.id]);
  const draftDaysCount = Array.isArray(savedDraft?.draft?.days)
    ? savedDraft.draft.days.length
    : 0;

  const material = useMemo(() => summarizeTripMaterial(trip), [trip]);
  const budgetState = useMemo(
    () => budgetRemaining(budget, material.totalHkd),
    [budget, material.totalHkd],
  );
  const firstStopsPreview = useMemo(() => extractFirstStopsPreview(trip, today), [trip, today]);

  const duringSpendLine = useMemo(() => {
    if (budgetState) {
      if (budgetState.over) {
        return t('notebook.magazine.duringSpendOverBudget', {
          pct: budgetState.pct,
          over: fmtHKD(budgetState.overBy),
          count: material.expensesCount,
        });
      }
      return t('notebook.magazine.duringSpendWithBudget', {
        pct: budgetState.pct,
        remaining: fmtHKD(budgetState.remaining),
        count: material.expensesCount,
      });
    }
    return t('notebook.magazine.duringSpendNoBudget', {
      total: fmtHKD(material.totalHkd),
      count: material.expensesCount,
    });
  }, [budgetState, material.expensesCount, material.totalHkd, t]);

  const handleCopyReport = async () => {
    const report = buildReport(trip);
    const ok = await copyTextToClipboard(report);
    if (ok) onToast?.(t('notebook.toast.reportCopied'));
    else onToast?.(t('notebook.toast.reportCopyFailed'));
  };

  const handleExportJson = () => {
    const payload = exportTripJSON(trip);
    downloadTextFile(payload);
    onToast?.(t('notebook.toast.exportedTrip', { filename: payload.filename }));
  };

  const tocItems = [
    ['plan', 'notebook.magazine.tocPlan'],
    ['during', 'notebook.magazine.tocDuring'],
    ['review', 'notebook.magazine.tocReview'],
  ];

  const cardClass = (stage) =>
    `jr-taped-card jr-grid jr-magazine-page relative mt-2 flex w-[85vw] max-w-[22rem] shrink-0 snap-center flex-col justify-between space-y-4 border px-4 pb-4 pt-6 lg:mt-1 lg:w-auto lg:max-w-none lg:shrink ${
      focusStage === stage
        ? 'jr-magazine-page--focused border-route bg-paper ring-1 ring-route/45'
        : 'border-ink-soft/45 bg-paper/95'
    }`;

  return (
    <div
      data-testid="page-magazine"
      className="jr-magazine-toc space-y-4 px-4 pb-10 pt-4 lg:mx-auto lg:max-w-6xl"
    >
      <IssueMasthead
        tripName={trip?.name}
        dateLine={dateLine}
        eyebrow={t('notebook.magazine.eyebrow')}
        subtitle={t('notebook.magazine.subtitle')}
        volLabel={t('notebook.magazine.issueVol')}
        issueCover={issueCover}
        t={t}
      />

      {/* Mobile & quick-jump 44px index strip */}
      <nav
        data-testid="magazine-toc"
        aria-label={t('notebook.magazine.tocAria')}
        className="grid grid-cols-3 gap-1.5 rounded-sm border border-ink-soft/40 bg-paper-shade/85 p-1"
      >
        {tocItems.map(([stage, labelKey]) => {
          const isCurrent = activeTocStage === stage;
          const isFocus = focusStage === stage;
          return (
            <button
              key={stage}
              type="button"
              data-testid={`magazine-toc-${stage}`}
              aria-current={isCurrent ? 'true' : undefined}
              onClick={() => handleTocJump(stage)}
              className={`flex min-h-11 min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-sm px-2 font-hand text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route sm:text-sm ${
                isCurrent
                  ? 'bg-paper font-bold text-route shadow-sm'
                  : 'font-medium text-ink-soft hover:bg-paper/70 hover:text-ink'
              }`}
            >
              <span className="truncate">{t(labelKey)}</span>
              {isFocus ? (
                <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-stamp" />
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* Three magazine pages: horizontal snap-scroll on mobile, 3-col editorial spread on lg */}
      <div className="-mx-4 flex snap-x snap-mandatory gap-3.5 overflow-x-auto px-4 pb-2 pt-1 lg:mx-0 lg:grid lg:grid-cols-3 lg:items-stretch lg:gap-5 lg:overflow-visible lg:px-0 lg:pb-0">
        {/* Page 01 · 前 (Plan — Tokyo scenic ink plate) */}
        <article
          ref={pageRefs.plan}
          data-testid="magazine-page-plan"
          data-focus={focusStage === 'plan' ? 'true' : undefined}
          className={cardClass('plan')}
        >
          <CardWashiStrip tone={focusStage === 'plan' ? 'navy' : 'kraft'} tilt={-1.5} />

          <div className="space-y-3">
            <ScenicPlate stage="plan" variant="card" t={t} />

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="font-hand text-xs font-bold tracking-widest text-route">
                {t('notebook.magazine.numeralPlan')}
              </span>
              {focusStage === 'plan' ? (
                <InkSeal testId="magazine-focus">
                  {t('notebook.magazine.focusBadge')}
                </InkSeal>
              ) : null}
            </div>

            <div className="space-y-0.5">
              <p className="font-hand text-xs font-bold text-ink-soft">
                {t('notebook.magazine.planEyebrow')}
              </p>
              <h2 className="font-hand text-xl font-bold text-ink">
                {t('notebook.magazine.planTitle')}
              </h2>
            </div>

            <p className="font-sans text-sm leading-relaxed text-ink">
              {t('notebook.magazine.planDesc')}
            </p>

            <div className="space-y-1.5 rounded-sm border border-ink-soft/35 bg-paper-shade/65 p-3 font-sans text-xs text-ink">
              <p className="tabular-nums">
                <span className="font-hand font-bold text-ink-soft">
                  {t('notebook.plan.datesLabel')}：
                </span>
                {dateLine}
              </p>
              <p className="font-semibold text-route">{statusLine}</p>
              <p className="tabular-nums">
                <span className="font-hand font-bold text-ink-soft">
                  {t('notebook.plan.budgetLabel')}：
                </span>
                {budget ? fmtHKD(budget) : t('notebook.plan.budgetUnset')}
              </p>
              <p>
                {draftDaysCount > 0
                  ? t('notebook.magazine.planDraftSaved', { count: draftDaysCount })
                  : t('notebook.magazine.planDraftEmpty')}
              </p>
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <button
              type="button"
              data-testid="magazine-open-plan"
              onClick={onOpenPlan}
              className={primaryBtn}
            >
              {t('notebook.magazine.planCta')} →
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-testid="magazine-plan-settings"
                onClick={onOpenPlanSettings}
                className={quickBtn}
              >
                {t('notebook.magazine.planQuickSettings')}
              </button>
              <button
                type="button"
                data-testid="magazine-plan-import"
                onClick={onOpenPlanImport}
                className={quickBtn}
              >
                {t('notebook.magazine.planQuickImport')}
              </button>
            </div>
          </div>
        </article>

        {/* Page 02 · 中 (During — Kyoto scenic ink plate) */}
        <article
          ref={pageRefs.during}
          data-testid="magazine-page-during"
          data-focus={focusStage === 'during' ? 'true' : undefined}
          className={cardClass('during')}
        >
          <CardWashiStrip tone={focusStage === 'during' ? 'navy' : 'kraft'} tilt={1.2} />

          <div className="space-y-3">
            <ScenicPlate stage="during" variant="card" t={t} />

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="font-hand text-xs font-bold tracking-widest text-route">
                {t('notebook.magazine.numeralDuring')}
              </span>
              {focusStage === 'during' ? (
                <InkSeal testId="magazine-focus">
                  {t('notebook.magazine.focusBadge')}
                </InkSeal>
              ) : null}
            </div>

            <div className="space-y-0.5">
              <p className="font-hand text-xs font-bold text-ink-soft">
                {t('notebook.magazine.duringEyebrow')}
              </p>
              <h2 className="font-hand text-xl font-bold text-ink">
                {t('notebook.magazine.duringTitle')}
              </h2>
            </div>

            <p className="font-sans text-sm leading-relaxed text-ink">
              {t('notebook.magazine.duringDesc')}
            </p>

            <div className="space-y-1.5 rounded-sm border border-ink-soft/35 bg-paper-shade/65 p-3 font-sans text-xs text-ink">
              <p className="font-semibold text-route">{statusLine}</p>
              <p className="tabular-nums">{duringSpendLine}</p>
              <p className="truncate text-ink-soft">
                {firstStopsPreview
                  ? t('notebook.magazine.duringTodayStops', { stops: firstStopsPreview })
                  : t('notebook.magazine.duringNoStops')}
              </p>
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <button
              type="button"
              data-testid="magazine-open-during"
              onClick={onOpenDuring}
              className={primaryBtn}
            >
              {t('notebook.magazine.duringCta')} →
            </button>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                data-testid="magazine-during-add"
                onClick={onOpenAdd}
                className={quickBtn}
              >
                {t('notebook.magazine.duringQuickAdd')}
              </button>
              <button
                type="button"
                data-testid="magazine-during-ledger"
                onClick={onOpenLedger}
                className={quickBtn}
              >
                {t('notebook.magazine.duringQuickLedger')}
              </button>
              <button
                type="button"
                data-testid="magazine-during-charts"
                onClick={onOpenCharts}
                className={quickBtn}
              >
                {t('notebook.magazine.duringQuickCharts')}
              </button>
            </div>
          </div>
        </article>

        {/* Page 03 · 後 (Review — Kyushu scenic ink plate) */}
        <article
          ref={pageRefs.review}
          data-testid="magazine-page-review"
          data-focus={focusStage === 'review' ? 'true' : undefined}
          className={cardClass('review')}
        >
          <CardWashiStrip tone={focusStage === 'review' ? 'navy' : 'kraft'} tilt={-1.8} />

          <div className="space-y-3">
            <ScenicPlate stage="review" variant="card" t={t} />

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="font-hand text-xs font-bold tracking-widest text-route">
                {t('notebook.magazine.numeralReview')}
              </span>
              <div className="flex items-center gap-1.5">
                {counter.phase === 'after' ? (
                  <InkSeal ariaHidden>
                    {t('notebook.magazine.completeSeal')}
                  </InkSeal>
                ) : null}
                {focusStage === 'review' ? (
                  <InkSeal testId="magazine-focus">
                    {t('notebook.magazine.focusBadge')}
                  </InkSeal>
                ) : null}
              </div>
            </div>

            <div className="space-y-0.5">
              <p className="font-hand text-xs font-bold text-ink-soft">
                {t('notebook.magazine.reviewEyebrow')}
              </p>
              <h2 className="font-hand text-xl font-bold text-ink">
                {t('notebook.magazine.reviewTitle')}
              </h2>
            </div>

            <p className="font-sans text-sm leading-relaxed text-ink">
              {t('notebook.magazine.reviewDesc')}
            </p>

            <div className="space-y-1.5 rounded-sm border border-ink-soft/35 bg-paper-shade/65 p-3 font-sans text-xs text-ink">
              <p className="font-semibold text-route">
                {counter.phase === 'after'
                  ? statusLine
                  : t('notebook.magazine.reviewGathering')}
              </p>
              <p className="tabular-nums">
                {t('notebook.magazine.reviewMaterialSummary', {
                  days: material.itineraryDaysCount,
                  expenses: material.expensesCount,
                  notes: material.notesAndStickersCount,
                })}
              </p>
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <button
              type="button"
              data-testid="magazine-open-review"
              onClick={onOpenReview}
              className={primaryBtn}
            >
              {t('notebook.magazine.reviewCta')} →
            </button>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                data-testid="magazine-review-copy"
                onClick={handleCopyReport}
                className={quickBtn}
              >
                {t('notebook.magazine.reviewQuickCopy')}
              </button>
              <button
                type="button"
                data-testid="magazine-review-export"
                onClick={handleExportJson}
                className={quickBtn}
              >
                {t('notebook.magazine.reviewQuickExport')}
              </button>
              <button
                type="button"
                data-testid="magazine-review-ledger"
                onClick={onOpenLedger}
                className={quickBtn}
              >
                {t('notebook.magazine.reviewQuickLedger')}
              </button>
            </div>
          </div>
        </article>
      </div>

      {/* Discreet scenic-ink cover illustration credits link */}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-soft/30 pt-2 text-xs text-ink-soft">
        <span className="font-hand text-xs text-ink-soft">
          {t('notebook.magazine.issueVol')}
        </span>
        <a
          data-testid="magazine-cover-credits"
          href={LOGIN_COVER_CREDITS_HREF}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center px-2 font-hand text-xs font-bold text-route underline underline-offset-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
        >
          {t('notebook.magazine.coverCredits')}
        </a>
      </footer>
    </div>
  );
}
