import { useTranslation } from 'react-i18next';
import { buildReport, exportTripJSON } from '../proto/ref/refRules';
import { copyTextToClipboard, downloadTextFile } from './exportActions';

const paperBtn =
  'jr-btn-paper inline-flex min-h-11 min-w-11 items-center justify-center whitespace-nowrap rounded-sm px-3 py-2.5 font-hand text-sm font-bold text-ink transition-colors hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route';

export default function ReviewView({ trip, onToast }) {
  const { t } = useTranslation();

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
    <div data-testid="page-review" className="space-y-4 px-4 pb-10 pt-4 lg:mx-auto lg:max-w-2xl">
      <div className="space-y-1">
        <p className="whitespace-nowrap font-hand text-xs font-bold tracking-wider text-ink-soft">
          {t('notebook.review.eyebrow')}
        </p>
        <h1 className="font-hand text-2xl font-bold text-ink">{t('notebook.review.title')}</h1>
      </div>
      <section className="jr-taped-card jr-grid space-y-3 border border-ink-soft/40 p-4">
        <h2 data-testid="review-empty-title" className="font-hand text-xl font-bold text-ink">
          {t('notebook.review.emptyTitle')}
        </h2>
        <p data-testid="review-empty-body" className="text-sm leading-relaxed text-ink">
          {t('notebook.review.emptyBody')}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" data-testid="review-copy-report" onClick={handleCopy} className={paperBtn}>
            {t('notebook.review.copyReport')}
          </button>
          <button type="button" data-testid="review-export-json" onClick={handleExport} className={paperBtn}>
            {t('notebook.review.exportJson')}
          </button>
        </div>
      </section>
    </div>
  );
}
