import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import '../../i18n';
import ReceiptItemsEditor from './ReceiptItemsEditor';
import { itemAssigneeChoice } from './receiptItemDraft';
import {
  formatRecordedAmount,
  normalizeReceiptItemsForDisplay,
} from './receiptItemsDisplay';

const wrapStyle = {
  minWidth: 0,
  maxWidth: '100%',
  overflowWrap: 'anywhere',
  whiteSpace: 'normal',
};

const frameStyle = {
  width: '100%',
  maxWidth: '100%',
  minWidth: 0,
  overflowWrap: 'anywhere',
};

const compactHitStyle = {
  minHeight: 44,
  minWidth: 44,
};

function amountLabel(code, value) {
  const formatted = formatRecordedAmount(value);
  return code ? `${code} ${formatted}` : formatted;
}

export function Chevron({ open }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 20 20"
      className="h-4 w-4 shrink-0"
      style={{ transform: open ? 'rotate(90deg)' : 'none' }}
    >
      <path
        d="M7 4.5 13 10 7 15.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function useDisclosureOpen({ identity, revealToken = 0, editable = false, errors = [] }) {
  const [open, setOpen] = useState(false);
  const [seenIdentity, setSeenIdentity] = useState(identity);
  const [seenReveal, setSeenReveal] = useState(revealToken);

  if (seenIdentity !== identity) {
    setSeenIdentity(identity);
    setOpen(false);
  }

  // A blocked form save can reopen this editor. Saved cards never pass a token.
  if (seenReveal !== revealToken) {
    setSeenReveal(revealToken);
    if (editable && revealToken && Array.isArray(errors) && errors.length) setOpen(true);
  }

  return [open, setOpen];
}

function ReadOnlyReceiptItems({ view, currency, assignedTo = '共同', t }) {
  if (view.empty) {
    return (
      <p data-testid="receipt-items-empty" className="m-0 break-words px-2 py-1 text-sm text-ink-soft" style={wrapStyle}>
        {t('notebook.receiptItems.empty')}
      </p>
    );
  }
  const effectiveAssignees = view.rows.map((row) => itemAssigneeChoice(row.assignedTo, assignedTo));
  // Show pills only when the receipt is actually split per item: at least one item's
  // effective assignee differs from the card assignee. A bill assigned to OSCAR whose
  // items all follow OSCAR stays clean (no repeated OSCAR pill on every row).
  const cardAssignee = itemAssigneeChoice('', assignedTo);
  const showAssignees = effectiveAssignees.some((assignee) => assignee !== cardAssignee);
  return (
    <>
      <ul data-testid="receipt-items-list" className="m-0 list-outside list-disc py-0 pl-4 pr-0">
        {view.rows.map((row, index) => {
          const code = row.currency || currency || '';
          const effective = effectiveAssignees[index];
          const isShared = effective === '共同';
          return (
            <li
              key={row.key}
              data-testid="receipt-item-row"
              className="min-w-0 max-w-full whitespace-normal break-words py-1"
              style={wrapStyle}
            >
              <p className="m-0 min-w-0 max-w-full break-words text-sm text-ink" style={wrapStyle}>
                {row.name ? <span>{row.name}</span> : null}
                {row.quantity !== null && (
                  <span data-testid="receipt-item-qty">
                    {` ×${formatRecordedAmount(row.quantity)}`}
                    <span className="sr-only">
                      {t('notebook.receiptItems.qty', { qty: formatRecordedAmount(row.quantity) })}
                    </span>
                  </span>
                )}
                {showAssignees && (
                  <span
                    data-testid="receipt-item-assignee"
                    data-assignee={effective}
                    className={
                      isShared
                        ? 'ml-1.5 inline-block font-hand text-xs font-normal leading-snug text-ink-muted'
                        : 'ml-1.5 inline-block rounded-sm border border-ink-soft/35 bg-route-soft/75 px-1.5 py-0 font-hand text-xs font-bold leading-snug text-route'
                    }
                  >
                    {isShared ? t('expenseCard.shared') : effective}
                  </span>
                )}
              </p>
              <p className="m-0 min-w-0 max-w-full break-words font-display text-sm tabular-nums text-ink" style={wrapStyle}>
                {row.price === null ? (
                  <span data-testid="receipt-item-price-missing">{t('notebook.receiptItems.priceMissing')}</span>
                ) : (
                  <span data-testid="receipt-item-price">
                    {row.priceActual !== null ? `${t('notebook.receiptItems.listPrice')} ` : ''}
                    {amountLabel(code, row.price)}
                  </span>
                )}
                {row.priceActual !== null && (
                  <span data-testid="receipt-item-actual">
                    {` ${t('notebook.receiptItems.actualPrice')} ${amountLabel(code, row.priceActual)}`}
                  </span>
                )}
              </p>
            </li>
          );
        })}
      </ul>
      <p
        data-testid="receipt-items-disclaimer"
        className="m-0 break-words px-0 py-1 font-hand text-meta text-ink-muted"
        style={wrapStyle}
      >
        {t('notebook.receiptItems.notSum')}
      </p>
    </>
  );
}

function ItemsRegion({ panelId, buttonId, open, children }) {
  return (
    <div
      id={panelId}
      role="region"
      aria-labelledby={buttonId}
      hidden={open ? undefined : true}
      data-testid="receipt-items-panel"
      className="min-w-0 max-w-full"
      style={wrapStyle}
    >
      {children}
    </div>
  );
}

/** Collapsed chevron for scan lines. Saved cards stay read-only. The form can pass an editor draft. */
export default function ReceiptItemsDisclosure({
  items,
  currency = '',
  scanned = false,
  identity = '',
  editable = false,
  drafts = null,
  onDraftsChange,
  nextRowKey,
  errors = [],
  revealToken = 0,
  composingRef,
  people = ['共同'],
  billAssignedTo = '共同',
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'zh-TW';
  const view = normalizeReceiptItemsForDisplay(items, { lang, scanned });
  const reactId = useId();
  const panelId = `${reactId}-panel`;
  const buttonId = `${reactId}-button`;
  const [open, setOpen] = useDisclosureOpen({ identity, revealToken, editable, errors });

  const editorDrafts = Array.isArray(drafts) ? drafts : [];
  if (!view.show && !editable) return null;

  return (
    <div
      data-noswipe
      data-testid="receipt-items"
      className="mt-1 min-w-0 max-w-full"
      style={frameStyle}
    >
      <button
        id={buttonId}
        type="button"
        data-noswipe
        data-testid="receipt-items-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={t(open ? 'notebook.receiptItems.collapseAria' : 'notebook.receiptItems.expandAria')}
        onClick={() => setOpen((value) => !value)}
        className="jr-btn-paper flex w-full min-h-11 min-w-11 max-w-full items-center gap-2 rounded-sm px-2 py-1 text-left font-hand text-sm font-bold text-ink hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
        style={{ minHeight: 44, minWidth: 44, maxWidth: '100%', whiteSpace: 'normal' }}
      >
        <Chevron open={open} />
        <span className="min-w-0 break-words" style={wrapStyle}>{t('notebook.receiptItems.toggle')}</span>
      </button>
      <ItemsRegion panelId={panelId} buttonId={buttonId} open={open}>
        {!open ? null : editable ? (
          <>
            {editorDrafts.length === 0 && scanned ? (
              <p data-testid="receipt-items-empty" className="m-0 break-words px-2 py-1 text-sm text-ink-soft" style={wrapStyle}>
                {t('notebook.receiptItems.empty')}
              </p>
            ) : null}
            <ReceiptItemsEditor
              drafts={editorDrafts}
              currency={currency}
              errors={errors}
              onChange={onDraftsChange}
              nextRowKey={nextRowKey}
              revealToken={revealToken}
              composingRef={composingRef}
              people={people}
              billAssignedTo={billAssignedTo}
            />
            {editorDrafts.length > 0 ? (
              <p
                data-testid="receipt-items-disclaimer"
                className="m-0 break-words px-0 py-1 font-hand text-meta text-ink-muted"
                style={wrapStyle}
              >
                {t('notebook.receiptItems.notSum')}
              </p>
            ) : null}
          </>
        ) : (
          <ReadOnlyReceiptItems view={view} currency={currency} assignedTo={billAssignedTo} t={t} />
        )}
      </ItemsRegion>
    </div>
  );
}

/**
 * Saved ticket only. The paper slip and chevron are one control in the amount column.
 * The line list stays in the ticket body and is hidden until opened.
 */
export function useSavedReceiptItems({
  items,
  currency = '',
  scanned = false,
  identity = '',
  assignedTo = '共同',
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'zh-TW';
  const view = normalizeReceiptItemsForDisplay(items, { lang, scanned });
  const reactId = useId();
  const panelId = `${reactId}-panel`;
  const buttonId = `${reactId}-button`;
  const [open, setOpen] = useDisclosureOpen({ identity });

  if (!view.show) return { show: false, toggle: null, panel: null, open, setOpen };

  const toggle = (
    <button
      id={buttonId}
      type="button"
      data-noswipe
      data-testid="receipt-items-toggle"
      aria-expanded={open}
      aria-controls={panelId}
      aria-label={t(open ? 'notebook.receiptItems.collapseAria' : 'notebook.receiptItems.expandAria')}
      onClick={() => setOpen((value) => !value)}
      className="inline-flex min-h-11 min-w-11 max-w-full shrink-0 items-center justify-center gap-1 self-end rounded-sm px-1 text-ink-soft hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
      style={compactHitStyle}
    >
      <span
        data-testid="receipt-items-tab"
        aria-hidden="true"
        className="jr-receipt-slip font-hand"
      >
        {t('notebook.receiptItems.cardTab')}
      </span>
      <Chevron open={open} />
    </button>
  );

  const panel = (
    <div
      data-noswipe
      data-testid="receipt-items"
      hidden={open ? undefined : true}
      className="min-w-0 max-w-full"
      style={frameStyle}
    >
      <ItemsRegion panelId={panelId} buttonId={buttonId} open={open}>
        {open ? <ReadOnlyReceiptItems view={view} currency={currency} assignedTo={assignedTo} t={t} /> : null}
      </ItemsRegion>
    </div>
  );

  return { show: true, toggle, panel, open, setOpen };
}
