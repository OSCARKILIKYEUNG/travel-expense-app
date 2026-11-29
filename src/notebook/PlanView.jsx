import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dayCounter } from '../proto/shared/display';
import { fmtHKD, formatNotebookDate } from '../proto/ref/refLogic';
import { isValidISODate } from '../proto/ref/refRules';
import { adoptPlanDraft, dayHasStops, previewAdoptPlanDraft } from './adoptPlanDraft';
import { ChapterBanner } from './magazineArt';

const inputClass =
  'min-h-11 w-full rounded-sm border border-ink-soft bg-paper px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-route focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route';
const primaryBtn =
  'jr-btn-navy inline-flex h-11 min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-sm px-3.5 font-hand text-sm font-bold text-paper transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route disabled:pointer-events-none disabled:opacity-50';
const paperBtn =
  'jr-btn-paper inline-flex h-11 min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-sm px-3 font-hand text-sm font-bold text-ink transition-colors hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route disabled:pointer-events-none disabled:opacity-40';

const JP_REGION_CHIPS = [
  ['tokyo', '東京'],
  ['kyoto', '京都'],
  ['osaka', '大阪'],
  ['hokkaido', '北海道'],
  ['kyushu', '九州'],
  ['hakone', '箱根／河口湖'],
];

function cloneDraft(draft) {
  return draft ? JSON.parse(JSON.stringify(draft)) : null;
}

function newStop() {
  return { time: '', title: '', place: '' };
}

export function planDraftStorageKey(tripId) {
  return `travel-notebook:plan-draft:${tripId || 'default'}`;
}

export function readSavedPlanDraft(tripId) {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(planDraftStorageKey(tripId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const draft =
      parsed.draft && Array.isArray(parsed.draft.days) ? cloneDraft(parsed.draft) : null;
    return {
      places: typeof parsed.places === 'string' ? parsed.places : '',
      needs: typeof parsed.needs === 'string' ? parsed.needs : '',
      draft,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
    };
  } catch {
    return null;
  }
}

export function writeSavedPlanDraft(tripId, { places = '', needs = '', draft = null } = {}) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const cleanPlaces = String(places ?? '');
    const cleanNeeds = String(needs ?? '');
    const validDraft = draft && Array.isArray(draft.days) ? draft : null;
    if (!cleanPlaces.trim() && !cleanNeeds.trim() && !validDraft) {
      window.localStorage.removeItem(planDraftStorageKey(tripId));
      return;
    }
    window.localStorage.setItem(
      planDraftStorageKey(tripId),
      JSON.stringify({
        places: cleanPlaces,
        needs: cleanNeeds,
        draft: validDraft,
        updatedAt: new Date().toISOString(),
      }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function clearSavedPlanDraft(tripId) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(planDraftStorageKey(tripId));
  } catch {
    // Ignore storage errors
  }
}

export default function PlanView({
  trip,
  today,
  onOpenSettings,
  onOpenImportExcel,
  onOpenDuring,
  onOpenDay,
  onGenerateDraft,
  onAdoptDays,
  onToast,
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n?.resolvedLanguage || i18n?.language;

  const initialSaved = useMemo(() => readSavedPlanDraft(trip?.id), [trip?.id]);
  const [places, setPlaces] = useState(() => initialSaved?.places || '');
  const [needs, setNeeds] = useState(() => initialSaved?.needs || '');
  const [draft, setDraft] = useState(() => initialSaved?.draft || null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [confirmPreview, setConfirmPreview] = useState(null);
  const [selectedConflicts, setSelectedConflicts] = useState([]);
  const [adoptedInfo, setAdoptedInfo] = useState(null);
  const [briefCollapsed, setBriefCollapsed] = useState(false);

  const prevTripIdRef = useRef(String(trip?.id || ''));
  useEffect(() => {
    const nextId = String(trip?.id || '');
    if (nextId !== prevTripIdRef.current) {
      prevTripIdRef.current = nextId;
      const saved = readSavedPlanDraft(trip?.id);
      setPlaces(saved?.places || '');
      setNeeds(saved?.needs || '');
      setDraft(saved?.draft || null);
      setError('');
      setConfirmRegenerate(false);
      setConfirmPreview(null);
      setSelectedConflicts([]);
      setAdoptedInfo(null);
      setBriefCollapsed(false);
    }
  }, [trip?.id]);

  useEffect(() => {
    writeSavedPlanDraft(trip?.id, { places, needs, draft });
  }, [trip?.id, places, needs, draft]);

  const budget = trip?.settings?.budget ?? null;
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
    return t('notebook.stage.statusAfter', { total: counter.total });
  }, [trip, today, t]);

  const appendRegionChip = (regionLabel) => {
    setPlaces((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return regionLabel;
      const tokens = trimmed.split(/[、,，\s]+/).filter(Boolean);
      if (tokens.includes(regionLabel)) return prev;
      return `${trimmed}、${regionLabel}`;
    });
  };

  const updateDay = (index, patch) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const days = (prev.days || []).map((day, i) => (i === index ? { ...day, ...patch } : day));
      return { ...prev, days };
    });
  };

  const updateStop = (dayIndex, stopIndex, patch) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const days = (prev.days || []).map((day, i) => {
        if (i !== dayIndex) return day;
        const stops = (day.stops || []).map((stop, j) => (j === stopIndex ? { ...stop, ...patch } : stop));
        return { ...day, stops };
      });
      return { ...prev, days };
    });
  };

  const moveStop = (dayIndex, stopIndex, direction) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const days = (prev.days || []).map((day, i) => {
        if (i !== dayIndex) return day;
        const stops = [...(day.stops || [])];
        const targetIndex = stopIndex + direction;
        if (targetIndex < 0 || targetIndex >= stops.length) return day;
        const temp = stops[stopIndex];
        stops[stopIndex] = stops[targetIndex];
        stops[targetIndex] = temp;
        return { ...day, stops };
      });
      return { ...prev, days };
    });
  };

  const runGenerate = async () => {
    if (!places.trim() && !needs.trim()) {
      setError(t('notebook.plan.needInput'));
      setConfirmRegenerate(false);
      return;
    }
    setError('');
    setConfirmRegenerate(false);
    setConfirmPreview(null);
    setSelectedConflicts([]);
    setAdoptedInfo(null);
    setGenerating(true);
    try {
      const next = await onGenerateDraft?.({
        places: places.trim(),
        needs: needs.trim(),
        startDate: trip?.startDate,
        endDate: trip?.endDate,
        budget,
      });
      if (!next || !Array.isArray(next.days)) {
        setDraft(null);
        setError(t('notebook.plan.errorInvalidDraft'));
        return;
      }
      setDraft(cloneDraft(next));
    } catch (err) {
      setDraft(null);
      setError(err?.message || t('notebook.plan.errorGeneric', { status: '' }));
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateClick = () => {
    if (!places.trim() && !needs.trim()) {
      setError(t('notebook.plan.needInput'));
      return;
    }
    if (draft && Array.isArray(draft.days) && draft.days.length > 0) {
      setConfirmRegenerate(true);
      return;
    }
    runGenerate();
  };

  const handleClearDraft = () => {
    setDraft(null);
    setPlaces('');
    setNeeds('');
    setConfirmRegenerate(false);
    setConfirmPreview(null);
    setSelectedConflicts([]);
    setAdoptedInfo(null);
    setError('');
    clearSavedPlanDraft(trip?.id);
  };

  const applyAdopt = (overwriteDates = []) => {
    const result = adoptPlanDraft(trip, draft, { overwriteDates });
    if (!result.applied.length) {
      onToast?.(t('notebook.plan.adoptedNone'));
      setConfirmPreview(null);
      setSelectedConflicts([]);
      return;
    }
    onAdoptDays?.(result.days);
    onToast?.(t('notebook.plan.adopted', { count: result.applied.length }));
    setConfirmPreview(null);
    setSelectedConflicts([]);
    setAdoptedInfo({
      count: result.applied.length,
      firstIso: result.applied[0],
    });
  };

  const handleAdopt = () => {
    if (!draft) return;
    const preview = previewAdoptPlanDraft(trip, draft);
    if (preview.conflicts.length) {
      setConfirmPreview(preview);
      setSelectedConflicts([...preview.conflicts]);
      return;
    }
    applyAdopt([]);
  };

  const toggleConflictIso = (iso) => {
    setSelectedConflicts((prev) =>
      prev.includes(iso) ? prev.filter((item) => item !== iso) : [...prev, iso],
    );
  };

  const hasDraft = Boolean(draft && Array.isArray(draft.days) && draft.days.length > 0);
  const totalSelectedToWrite = confirmPreview
    ? confirmPreview.empty.length + selectedConflicts.length
    : 0;

  return (
    <div data-testid="page-plan" className="jr-magazine-toc space-y-4 px-4 pb-10 pt-4 lg:mx-auto lg:max-w-5xl">
      <ChapterBanner
        stage="plan"
        eyebrow={t('notebook.plan.eyebrow')}
        title={t('notebook.plan.title')}
        t={t}
      >
        {statusText ? (
          <span
            data-testid="plan-stage-status"
            className="inline-flex min-h-9 items-center rounded-sm border border-stamp/45 bg-paper px-2.5 py-1 font-hand text-xs font-bold text-stamp"
          >
            {statusText}
          </span>
        ) : null}
      </ChapterBanner>

      <div className="space-y-4 lg:grid lg:grid-cols-12 lg:items-start lg:gap-6 lg:space-y-0">
        {/* Left column: Trip Frame & Destination/Pace Brief */}
        <div className="space-y-4 lg:col-span-5">
          <section className="jr-taped-card jr-grid relative space-y-2.5 border border-ink-soft/40 px-4 pb-4 pt-5">
            <h2 className="font-hand text-base font-bold text-ink">
              {t('notebook.plan.frameTitle')}
            </h2>
            <p className="font-hand text-sm font-bold text-ink">
              {t('notebook.plan.datesLabel')}
              <span className="ml-2 font-sans text-sm font-normal text-ink">{dateLine}</span>
            </p>
            <p className="font-hand text-sm font-bold text-ink">
              {t('notebook.plan.budgetLabel')}
              <span className="ml-2 font-sans text-sm font-normal text-ink">
                {budget ? fmtHKD(budget) : t('notebook.plan.budgetUnset')}
              </span>
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                data-testid="plan-open-settings"
                onClick={onOpenSettings}
                className={paperBtn}
              >
                {t('notebook.plan.editInSettings')}
              </button>
              <button
                type="button"
                data-testid="plan-import-excel"
                onClick={onOpenImportExcel || onOpenSettings}
                className={paperBtn}
              >
                {t('notebook.plan.importFromExcel')}
              </button>
            </div>
          </section>

          <section className="jr-taped-card jr-grid relative space-y-2.5 border border-ink-soft/40 px-4 pb-4 pt-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-hand text-base font-bold text-ink">
                {t('notebook.plan.briefTitle')}
              </h2>
              {hasDraft ? (
                <button
                  type="button"
                  data-testid="plan-brief-toggle"
                  onClick={() => setBriefCollapsed((v) => !v)}
                  className="inline-flex min-h-11 items-center px-2 font-hand text-xs font-bold text-route lg:hidden"
                >
                  {briefCollapsed ? t('notebook.plan.briefExpand') : t('notebook.plan.briefCollapse')}
                </button>
              ) : null}
            </div>

            <div className={briefCollapsed ? 'hidden lg:block space-y-2.5' : 'space-y-2.5'}>
              <div className="space-y-1">
                <span className="block font-hand text-xs font-bold text-ink-soft">
                  {t('notebook.plan.regionChipsLabel')}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {JP_REGION_CHIPS.map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      data-testid={`plan-chip-${key}`}
                      onClick={() => appendRegionChip(label)}
                      className="inline-flex min-h-9 items-center rounded-sm border border-ink-soft/40 bg-paper px-2.5 py-1 font-hand text-xs font-bold text-ink hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
                    >
                      ＋ {label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block space-y-1.5">
                <span className="font-hand text-sm font-bold text-ink">{t('notebook.plan.placesLabel')}</span>
                <textarea
                  data-testid="plan-places"
                  value={places}
                  onChange={(e) => setPlaces(e.target.value)}
                  placeholder={t('notebook.plan.placesPlaceholder')}
                  rows={2}
                  className={inputClass}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="font-hand text-sm font-bold text-ink">{t('notebook.plan.needsLabel')}</span>
                <textarea
                  data-testid="plan-needs"
                  value={needs}
                  onChange={(e) => setNeeds(e.target.value)}
                  placeholder={t('notebook.plan.needsPlaceholder')}
                  rows={3}
                  className={inputClass}
                />
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="plan-generate"
                  onClick={handleGenerateClick}
                  disabled={generating}
                  className={primaryBtn}
                >
                  {generating
                    ? t('notebook.plan.generating')
                    : hasDraft
                      ? t('notebook.plan.regenerate')
                      : t('notebook.plan.generate')}
                </button>
                {hasDraft ? (
                  <button
                    type="button"
                    data-testid="plan-clear-draft"
                    onClick={handleClearDraft}
                    className={paperBtn}
                  >
                    {t('notebook.plan.clearDraft')}
                  </button>
                ) : null}
              </div>

              {confirmRegenerate ? (
                <div
                  data-testid="plan-regenerate-confirm"
                  role="dialog"
                  aria-modal="true"
                  className="space-y-2 rounded-sm border border-route/45 bg-paper p-3 shadow-sm"
                >
                  <p className="font-hand text-sm font-bold text-ink">
                    {t('notebook.plan.regenerateConfirmTitle')}
                  </p>
                  <p className="text-xs leading-relaxed text-ink">
                    {t('notebook.plan.regenerateConfirmBody')}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      data-testid="plan-regenerate-cancel"
                      onClick={() => setConfirmRegenerate(false)}
                      className={paperBtn}
                    >
                      {t('notebook.plan.regenerateConfirmCancel')}
                    </button>
                    <button
                      type="button"
                      data-testid="plan-regenerate-confirm-btn"
                      onClick={runGenerate}
                      className={primaryBtn}
                    >
                      {t('notebook.plan.regenerateConfirmAction')}
                    </button>
                  </div>
                </div>
              ) : null}

              {error ? (
                <p role="alert" data-testid="plan-error" className="text-meta font-semibold text-coral-ink">
                  {error}
                </p>
              ) : null}
            </div>
          </section>
        </div>

        {/* Right column: Editable Draft & Post-Adopt Card */}
        <div className="space-y-4 lg:col-span-7">
          {adoptedInfo ? (
            <section
              data-testid="plan-adopted-card"
              className="jr-taped-card jr-grid relative space-y-3 border border-route/50 bg-paper px-4 pb-4 pt-5"
            >
              <h2 className="font-hand text-lg font-bold text-route">
                {t('notebook.plan.adoptedCardTitle')}
              </h2>
              <p className="text-sm leading-relaxed text-ink">
                {t('notebook.plan.adoptedCardBody', { count: adoptedInfo.count })}
              </p>
              <div className="flex flex-wrap gap-2">
                {onOpenDuring ? (
                  <button
                    type="button"
                    data-testid="plan-adopted-go-during"
                    onClick={onOpenDuring}
                    className={primaryBtn}
                  >
                    {t('notebook.plan.adoptedGoDuring')}
                  </button>
                ) : null}
                {onOpenDay && adoptedInfo.firstIso ? (
                  <button
                    type="button"
                    data-testid="plan-adopted-go-day1"
                    onClick={() => onOpenDay(adoptedInfo.firstIso, 'itinerary')}
                    className={paperBtn}
                  >
                    {t('notebook.plan.adoptedGoDay1')}
                  </button>
                ) : null}
              </div>
            </section>
          ) : null}

          {draft ? (
            <section data-testid="plan-draft" className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-hand text-lg font-bold text-ink">
                  {t('notebook.plan.draftTitle')}
                </h2>
                <span className="font-hand text-xs text-ink-soft">
                  {t('notebook.plan.draftAutoSaved')}
                </span>
              </div>
              <p className="text-meta leading-relaxed text-ink-soft">
                {t('notebook.plan.transitDisclaimer')}
              </p>
              {draft.summary ? (
                <p data-testid="plan-summary" className="text-sm leading-relaxed text-ink">
                  {draft.summary}
                </p>
              ) : null}

              {(draft.days || []).map((day, dayIndex) => {
                const liveDay = trip?.days?.[day.date];
                const existingStopsCount = Array.isArray(liveDay?.itinerary)
                  ? liveDay.itinerary.filter(
                      (s) => String(s?.title || '').trim() || String(s?.place || '').trim(),
                    ).length
                  : 0;
                const hasExisting = dayHasStops(liveDay);

                return (
                  <article
                    key={day.date || dayIndex}
                    data-testid={`plan-day-${day.date || dayIndex}`}
                    className="space-y-2.5 rounded-sm border border-ink-soft/40 bg-paper p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-hand text-sm font-bold text-ink">
                        {formatNotebookDate(day.date, { t, lang })}
                      </p>
                      <span
                        className={`rounded-sm border px-2 py-0.5 font-hand text-xs font-bold ${
                          hasExisting
                            ? 'border-stamp/45 bg-paper text-stamp'
                            : 'border-route/35 bg-route-soft/60 text-route'
                        }`}
                      >
                        {hasExisting
                          ? t('notebook.plan.dayHasStopsBadge', { count: existingStopsCount })
                          : t('notebook.plan.dayEmptyBadge')}
                      </span>
                    </div>

                    <label className="block space-y-1">
                      <span className="font-hand text-meta font-bold text-ink">
                        {t('notebook.plan.dayTitleLabel')}
                      </span>
                      <input
                        data-testid={`plan-day-title-${day.date}`}
                        value={day.title || ''}
                        onChange={(e) => updateDay(dayIndex, { title: e.target.value })}
                        className={inputClass}
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-hand text-meta font-bold text-ink">
                        {t('notebook.plan.noteLabel')}
                      </span>
                      <input
                        data-testid={`plan-day-note-${day.date}`}
                        value={day.note || ''}
                        onChange={(e) => updateDay(dayIndex, { note: e.target.value })}
                        className={inputClass}
                      />
                    </label>

                    <ul className="space-y-2">
                      {(day.stops || []).map((stop, stopIndex) => {
                        const stopsLen = (day.stops || []).length;
                        return (
                          <li
                            key={`${day.date}-stop-${stopIndex}`}
                            className="grid grid-cols-1 gap-1.5 sm:grid-cols-[5.5rem_1fr_1fr_auto]"
                          >
                            <input
                              aria-label={t('notebook.plan.stopTimeLabel')}
                              value={stop.time || ''}
                              onChange={(e) => updateStop(dayIndex, stopIndex, { time: e.target.value })}
                              placeholder="09:00"
                              className={inputClass}
                            />
                            <input
                              aria-label={t('notebook.plan.stopTitleLabel')}
                              value={stop.title || ''}
                              onChange={(e) => updateStop(dayIndex, stopIndex, { title: e.target.value })}
                              className={inputClass}
                            />
                            <input
                              aria-label={t('notebook.plan.stopPlaceLabel')}
                              value={stop.place || ''}
                              onChange={(e) => updateStop(dayIndex, stopIndex, { place: e.target.value })}
                              className={inputClass}
                            />
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                data-testid={`plan-stop-up-${day.date}-${stopIndex}`}
                                aria-label={t('notebook.plan.moveStopUp')}
                                disabled={stopIndex === 0}
                                onClick={() => moveStop(dayIndex, stopIndex, -1)}
                                className={paperBtn}
                              >
                                {t('notebook.plan.moveStopUp')}
                              </button>
                              <button
                                type="button"
                                data-testid={`plan-stop-down-${day.date}-${stopIndex}`}
                                aria-label={t('notebook.plan.moveStopDown')}
                                disabled={stopIndex === stopsLen - 1}
                                onClick={() => moveStop(dayIndex, stopIndex, 1)}
                                className={paperBtn}
                              >
                                {t('notebook.plan.moveStopDown')}
                              </button>
                              <button
                                type="button"
                                data-testid={`plan-stop-remove-${day.date}-${stopIndex}`}
                                className={paperBtn}
                                onClick={() =>
                                  updateDay(dayIndex, {
                                    stops: (day.stops || []).filter((_, i) => i !== stopIndex),
                                  })
                                }
                              >
                                {t('notebook.plan.removeStop')}
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>

                    <button
                      type="button"
                      className={paperBtn}
                      onClick={() => updateDay(dayIndex, { stops: [...(day.stops || []), newStop()] })}
                    >
                      {t('notebook.plan.addStop')}
                    </button>

                    {(day.transitEstimates || []).length > 0 ? (
                      <div className="space-y-1 rounded-sm border-l-2 border-route bg-paper-shade/60 px-3 py-2">
                        <p className="font-hand text-meta font-bold text-ink">
                          {t('notebook.plan.transitTitle')}
                        </p>
                        <ul className="space-y-1 text-sm text-ink">
                          {day.transitEstimates.map((item, i) => (
                            <li key={`${day.date}-transit-${i}`}>
                              {item.from} → {item.to}
                              {item.mode ? ` · ${item.mode}` : ''}
                              {item.costJpy != null
                                ? ` · ${t('notebook.plan.transitCost', { amount: Number(item.costJpy).toLocaleString('en-US') })}`
                                : ''}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </article>
                );
              })}

              <button type="button" data-testid="plan-adopt" onClick={handleAdopt} className={primaryBtn}>
                {t('notebook.plan.adopt')}
              </button>
            </section>
          ) : null}

          {confirmPreview ? (
            <div
              data-testid="plan-adopt-confirm"
              className="space-y-3 rounded-sm border border-ink-soft/40 bg-paper p-4 shadow-lg"
              role="dialog"
              aria-modal="true"
            >
              <h2 className="font-hand text-lg font-bold text-ink">
                {t('notebook.plan.adoptConfirmTitle')}
              </h2>
              <p className="text-sm leading-relaxed text-ink">
                {t('notebook.plan.adoptConfirmBody')}
              </p>

              <div data-testid="plan-adopt-empty-section" className="space-y-1">
                <p className="font-hand text-sm font-bold text-route">
                  {t('notebook.plan.adoptEmptyHeading', { count: confirmPreview.empty.length })}
                </p>
                {confirmPreview.empty.length > 0 ? (
                  <ul className="list-disc space-y-0.5 pl-5 text-sm text-ink">
                    {confirmPreview.empty.map((iso) => {
                      const draftDay = (draft?.days || []).find((d) => d.date === iso);
                      return (
                        <li key={iso}>
                          {formatNotebookDate(iso, { t, lang })}
                          {draftDay?.title ? ` — ${draftDay.title}` : ''}
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </div>

              <div data-testid="plan-adopt-conflict-section" className="space-y-1.5">
                <p className="font-hand text-sm font-bold text-stamp">
                  {t('notebook.plan.adoptConflictHeading', { count: confirmPreview.conflicts.length })}
                </p>
                <ul className="space-y-1">
                  {confirmPreview.conflicts.map((iso) => {
                    const checked = selectedConflicts.includes(iso);
                    const existingCount = Array.isArray(trip?.days?.[iso]?.itinerary)
                      ? trip.days[iso].itinerary.filter(
                          (s) => String(s?.title || '').trim() || String(s?.place || '').trim(),
                        ).length
                      : 0;
                    const draftDay = (draft?.days || []).find((d) => d.date === iso);
                    const draftCount = Array.isArray(draftDay?.stops) ? draftDay.stops.length : 0;
                    return (
                      <li key={iso}>
                        <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-sm border border-ink-soft/30 bg-paper-shade/50 px-2.5 py-1.5 text-sm text-ink">
                          <input
                            type="checkbox"
                            data-testid={`plan-conflict-check-${iso}`}
                            checked={checked}
                            onChange={() => toggleConflictIso(iso)}
                            className="h-5 w-5 shrink-0 accent-route"
                          />
                          <span>
                            {formatNotebookDate(iso, { t, lang })}{' '}
                            <span className="text-xs text-ink-soft">
                              {t('notebook.plan.adoptConflictDetail', {
                                existing: existingCount,
                                draft: draftCount,
                              })}
                            </span>
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  data-testid="plan-adopt-cancel"
                  className={paperBtn}
                  onClick={() => {
                    setConfirmPreview(null);
                    setSelectedConflicts([]);
                  }}
                >
                  {t('notebook.plan.adoptConfirmCancel')}
                </button>
                {confirmPreview.empty.length > 0 && confirmPreview.conflicts.length > 0 ? (
                  <button
                    type="button"
                    data-testid="plan-adopt-empty-only"
                    className={paperBtn}
                    onClick={() => applyAdopt([])}
                  >
                    {t('notebook.plan.adoptConfirmEmptyOnly', { count: confirmPreview.empty.length })}
                  </button>
                ) : null}
                <button
                  type="button"
                  data-testid="plan-adopt-overwrite"
                  disabled={totalSelectedToWrite === 0}
                  className={primaryBtn}
                  onClick={() => applyAdopt(selectedConflicts)}
                >
                  {t('notebook.plan.adoptConfirmOverwrite', { count: totalSelectedToWrite })}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
