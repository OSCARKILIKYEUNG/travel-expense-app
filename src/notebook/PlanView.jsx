import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fmtHKD, formatNotebookDate } from '../proto/ref/refLogic';
import { adoptPlanDraft, previewAdoptPlanDraft } from './adoptPlanDraft';

const inputClass =
  'min-h-11 w-full rounded-sm border border-ink-soft bg-paper px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-route focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route';
const primaryBtn =
  'jr-btn-navy inline-flex h-11 min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-sm px-3.5 font-hand text-sm font-bold text-paper transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route disabled:pointer-events-none disabled:opacity-50';
const paperBtn =
  'jr-btn-paper inline-flex h-11 min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-sm px-3 text-sm font-semibold text-ink transition-colors hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route';

function cloneDraft(draft) {
  return draft ? JSON.parse(JSON.stringify(draft)) : null;
}

function newStop() {
  return { time: '', title: '', place: '' };
}

export default function PlanView({
  trip,
  onOpenSettings,
  onGenerateDraft,
  onAdoptDays,
  onToast,
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n?.resolvedLanguage || i18n?.language;
  const [places, setPlaces] = useState('');
  const [needs, setNeeds] = useState('');
  const [draft, setDraft] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [confirmConflicts, setConfirmConflicts] = useState(null);

  const budget = trip?.settings?.budget ?? null;
  const dateLine = useMemo(() => {
    const start = formatNotebookDate(trip?.startDate, { t, lang });
    const end = formatNotebookDate(trip?.endDate, { t, lang });
    return `${start} – ${end}`;
  }, [trip?.startDate, trip?.endDate, t, lang]);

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

  const handleGenerate = async () => {
    if (!places.trim() && !needs.trim()) {
      setError(t('notebook.plan.needInput'));
      return;
    }
    setError('');
    setConfirmConflicts(null);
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

  const applyAdopt = (overwriteDates = []) => {
    const result = adoptPlanDraft(trip, draft, { overwriteDates });
    if (!result.applied.length) {
      onToast?.(t('notebook.plan.adoptedNone'));
      setConfirmConflicts(null);
      return;
    }
    onAdoptDays?.(result.days);
    onToast?.(t('notebook.plan.adopted', { count: result.applied.length }));
    setConfirmConflicts(null);
  };

  const handleAdopt = () => {
    if (!draft) return;
    const preview = previewAdoptPlanDraft(trip, draft);
    if (preview.conflicts.length) {
      setConfirmConflicts(preview.conflicts);
      return;
    }
    applyAdopt([]);
  };

  return (
    <div data-testid="page-plan" className="space-y-4 px-4 pb-10 pt-4 lg:mx-auto lg:max-w-2xl">
      <div className="space-y-1">
        <p className="whitespace-nowrap font-hand text-xs font-bold tracking-wider text-ink-soft">
          {t('notebook.plan.eyebrow')}
        </p>
        <h1 className="font-hand text-2xl font-bold text-ink">{t('notebook.plan.title')}</h1>
      </div>

      <section className="jr-taped-card jr-grid space-y-2 border border-ink-soft/40 p-4">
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
        <button type="button" data-testid="plan-open-settings" onClick={onOpenSettings} className={paperBtn}>
          {t('notebook.plan.editInSettings')}
        </button>
      </section>

      <section className="jr-taped-card jr-grid space-y-2.5 border border-ink-soft/40 p-4">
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
        <button
          type="button"
          data-testid="plan-generate"
          onClick={handleGenerate}
          disabled={generating}
          className={primaryBtn}
        >
          {generating ? t('notebook.plan.generating') : t('notebook.plan.generate')}
        </button>
        {error ? (
          <p role="alert" data-testid="plan-error" className="text-meta font-semibold text-coral-ink">
            {error}
          </p>
        ) : null}
      </section>

      {draft ? (
        <section data-testid="plan-draft" className="space-y-3">
          <h2 className="font-hand text-lg font-bold text-ink">{t('notebook.plan.draftTitle')}</h2>
          <p className="text-meta leading-relaxed text-ink-soft">{t('notebook.plan.transitDisclaimer')}</p>
          {draft.summary ? (
            <p data-testid="plan-summary" className="text-sm leading-relaxed text-ink">
              {draft.summary}
            </p>
          ) : null}
          {(draft.days || []).map((day, dayIndex) => (
            <article
              key={day.date || dayIndex}
              data-testid={`plan-day-${day.date || dayIndex}`}
              className="space-y-2 rounded-sm border border-ink-soft/40 bg-paper p-3"
            >
              <p className="font-hand text-sm font-bold text-ink">
                {formatNotebookDate(day.date, { t, lang })}
              </p>
              <label className="block space-y-1">
                <span className="font-hand text-meta font-bold text-ink">{t('notebook.plan.dayTitleLabel')}</span>
                <input
                  data-testid={`plan-day-title-${day.date}`}
                  value={day.title || ''}
                  onChange={(e) => updateDay(dayIndex, { title: e.target.value })}
                  className={inputClass}
                />
              </label>
              <label className="block space-y-1">
                <span className="font-hand text-meta font-bold text-ink">{t('notebook.plan.noteLabel')}</span>
                <input
                  data-testid={`plan-day-note-${day.date}`}
                  value={day.note || ''}
                  onChange={(e) => updateDay(dayIndex, { note: e.target.value })}
                  className={inputClass}
                />
              </label>
              <ul className="space-y-2">
                {(day.stops || []).map((stop, stopIndex) => (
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
                    <button
                      type="button"
                      className={paperBtn}
                      onClick={() =>
                        updateDay(dayIndex, {
                          stops: (day.stops || []).filter((_, i) => i !== stopIndex),
                        })
                      }
                    >
                      {t('notebook.plan.removeStop')}
                    </button>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className={paperBtn}
                onClick={() => updateDay(dayIndex, { stops: [...(day.stops || []), newStop()] })}
              >
                {t('notebook.plan.addStop')}
              </button>
              {(day.transitEstimates || []).length > 0 ? (
                <div className="space-y-1">
                  <p className="font-hand text-meta font-bold text-ink">{t('notebook.plan.transitTitle')}</p>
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
          ))}
          <button type="button" data-testid="plan-adopt" onClick={handleAdopt} className={primaryBtn}>
            {t('notebook.plan.adopt')}
          </button>
        </section>
      ) : null}

      {confirmConflicts ? (
        <div
          data-testid="plan-adopt-confirm"
          className="rounded-sm border border-ink-soft/40 bg-paper p-4 shadow-lg"
          role="dialog"
          aria-modal="true"
        >
          <h2 className="font-hand text-lg font-bold text-ink">{t('notebook.plan.adoptConfirmTitle')}</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink">{t('notebook.plan.adoptConfirmBody')}</p>
          <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-ink">
            {confirmConflicts.map((iso) => (
              <li key={iso}>{formatNotebookDate(iso, { t, lang })}</li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" data-testid="plan-adopt-cancel" className={paperBtn} onClick={() => setConfirmConflicts(null)}>
              {t('notebook.plan.adoptConfirmCancel')}
            </button>
            <button
              type="button"
              data-testid="plan-adopt-overwrite"
              className={primaryBtn}
              onClick={() => applyAdopt(confirmConflicts)}
            >
              {t('notebook.plan.adoptConfirmOverwrite')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
