import { useTranslation } from 'react-i18next';
import { useApp } from '../../store/AppContext';
import { reconcileUndoState } from '../../utils/duplicateDecisions';

const CLASSIC_POSITION =
  'fixed bottom-24 lg:bottom-6 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-3 bg-ink text-white animate-slide-up';

const NOTEBOOK_POSITION =
  'fixed bottom-[calc(var(--jr-mobile-nav-clearance)+0.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-6 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-3 bg-ink text-white animate-slide-up';

const NOTEBOOK_POSITION_ABOVE_TOAST =
  'fixed bottom-[calc(var(--jr-mobile-nav-clearance)+5.25rem+env(safe-area-inset-bottom,0px))] lg:bottom-20 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-3 bg-ink text-white animate-slide-up';

function ReplaceUndoBarView({
  replaceUndo,
  onUndo,
  currentTripId,
  expenses,
  className,
  notebook = false,
  aboveToast = false,
}) {
  const { t } = useTranslation();
  const active = reconcileUndoState(replaceUndo, expenses, currentTripId);
  if (!active) return null;
  const notebookPosition = aboveToast ? NOTEBOOK_POSITION_ABOVE_TOAST : NOTEBOOK_POSITION;
  const position = className || (notebook ? notebookPosition : CLASSIC_POSITION);
  return (
    <div
      className={position}
      role="status"
      aria-live="polite"
      data-testid="replace-undo-bar"
    >
      <span className="text-sm font-medium">{t('duplicateDialog.replacedToast', { count: active.entries.length })}</span>
      <button type="button" onClick={onUndo} className="text-sm font-bold underline underline-offset-2">
        {t('duplicateDialog.undo')}
      </button>
    </div>
  );
}

function ReplaceUndoBarFromApp(props) {
  const { replaceUndo, undoLastReplace, currentTripId, expenses } = useApp();
  return (
    <ReplaceUndoBarView
      replaceUndo={props.replaceUndo !== undefined ? props.replaceUndo : replaceUndo}
      onUndo={props.onUndo || undoLastReplace}
      currentTripId={props.currentTripId !== undefined ? props.currentTripId : currentTripId}
      expenses={props.expenses !== undefined ? props.expenses : expenses}
      className={props.className}
      notebook={props.notebook}
      aboveToast={props.aboveToast}
    />
  );
}

/** Floating bar offering 還原 for a short time after 取代舊記錄. */
export default function ReplaceUndoBar(props = {}) {
  const hasLocalUndo = Object.prototype.hasOwnProperty.call(props, 'replaceUndo')
    || typeof props.onUndo === 'function';
  if (hasLocalUndo) {
    return <ReplaceUndoBarView {...props} />;
  }
  return <ReplaceUndoBarFromApp {...props} />;
}
