import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import '../../i18n';
import ReceiptItemsEditor from './ReceiptItemsEditor';
import { createEmptyRowDraft, itemAssigneeChoice } from './receiptItemDraft';
import { spendAssignOptions } from './refShares';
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

function useDisclosureOpen({ identity, revealToken = 0, editable = false, errors = [], defaultOpen = false }) {
  const [open, setOpen] = useState(Boolean(defaultOpen));
  const [seenIdentity, setSeenIdentity] = useState(identity);
  const [seenReveal, setSeenReveal] = useState(revealToken);

  if (seenIdentity !== identity) {
    setSeenIdentity(identity);
    setOpen(Boolean(defaultOpen));
  }

  // A blocked form save can reopen this editor. Saved cards never pass a token.
  if (seenReveal !== revealToken) {
    setSeenReveal(revealToken);
    if (editable && revealToken && Array.isArray(errors) && errors.length) setOpen(true);
  }

  return [open, setOpen];
}

function inlineAssignOptions(people, assignedTo, rows) {
  const base = spendAssignOptions(people);
  const seen = new Set(base);
  const add = (raw) => {
    const text = String(raw ?? '').trim();
    if (!text || text === '共付' || seen.has(text)) return;
    seen.add(text);
    base.push(text);
  };
  add(assignedTo);
  for (const row of rows || []) {
    add(row?.assignedTo);
  }
  return base;
}

function personFilterActive(personFilter) {
  const text = String(personFilter ?? '').trim();
  return Boolean(text) && text !== '全部';
}

function displayPersonFilterLabel(personFilter, t) {
  return personFilter === '共同' ? t('expenseCard.shared') : personFilter;
}

function ReadOnlyReceiptItems({
  view,
  currency,
  assignedTo = '共同',
  people = ['共同'],
  draftAssignees = null,
  onDraftChange = null,
  dirtyCount = 0,
  onCancelDraft = null,
  onSaveDraft = null,
  itemPersonFilter = '全部',
  showAllPersonItems = false,
  onToggleShowAllPersonItems = null,
  t,
}) {
  if (view.empty) {
    return (
      <p data-testid="receipt-items-empty" className="m-0 break-words px-2 py-1 text-sm text-ink-soft" style={wrapStyle}>
        {t('notebook.receiptItems.empty')}
      </p>
    );
  }
  const interactive = typeof onDraftChange === 'function';
  const savedAssignees = view.rows.map((row) => itemAssigneeChoice(row.assignedTo, assignedTo));
  const effectiveAssignees = view.rows.map((_, index) => (
    draftAssignees && Object.prototype.hasOwnProperty.call(draftAssignees, index)
      ? draftAssignees[index]
      : savedAssignees[index]
  ));
  const options = interactive ? inlineAssignOptions(people, assignedTo, view.rows) : [];
  // Show pills only when the receipt is actually split per item: at least one item's
  // effective assignee differs from the card assignee. A bill assigned to OSCAR whose
  // items all follow OSCAR stays clean (no repeated OSCAR pill on every row).
  const cardAssignee = itemAssigneeChoice('', assignedTo);
  const showAssignees = !interactive && effectiveAssignees.some((assignee) => assignee !== cardAssignee);
  const filterOn = personFilterActive(itemPersonFilter);
  const matchingCount = filterOn
    ? effectiveAssignees.filter((assignee) => assignee === itemPersonFilter).length
    : view.rows.length;
  const hiddenByFilter = filterOn && matchingCount < view.rows.length;
  const itemVisible = (index) => {
    if (!filterOn || showAllPersonItems) return true;
    if (effectiveAssignees[index] === itemPersonFilter) return true;
    // Keep a row the user edited in this unsaved draft, even after 顯示全部 then back.
    return Boolean(draftAssignees && Object.prototype.hasOwnProperty.call(draftAssignees, index));
  };
  const visibleCount = view.rows.reduce((count, _, index) => count + (itemVisible(index) ? 1 : 0), 0);
  const personLabel = filterOn ? displayPersonFilterLabel(itemPersonFilter, t) : '';
  return (
    <>
      {hiddenByFilter && (
        <div
          data-testid="receipt-items-person-filter"
          className="mb-1.5 flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2 rounded-sm border border-dashed border-ink-soft/35 bg-paper-shade/55 px-2.5 py-1.5"
        >
          <span
            data-testid="receipt-items-person-filter-label"
            className="min-w-0 font-hand text-xs font-bold text-ink"
          >
            {showAllPersonItems
              ? t('notebook.receiptItems.personFilterShowingAll', { total: view.rows.length })
              : t('notebook.receiptItems.personFilterShowing', {
                  person: personLabel,
                  shown: matchingCount,
                  total: view.rows.length,
                })}
          </span>
          {typeof onToggleShowAllPersonItems === 'function' && (
            <button
              type="button"
              data-noswipe
              data-testid="receipt-items-person-filter-toggle"
              onClick={onToggleShowAllPersonItems}
              className="jr-btn-paper inline-flex min-h-10 shrink-0 items-center justify-center rounded-sm px-3 py-1 font-hand text-xs font-bold text-ink-soft hover:bg-paper-shade hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
            >
              {showAllPersonItems
                ? t('notebook.receiptItems.personFilterShowOnly', { person: personLabel })
                : t('notebook.receiptItems.personFilterShowAll')}
            </button>
          )}
        </div>
      )}
      {visibleCount > 0 && (
        <ul
          data-testid="receipt-items-list"
          className={
            interactive
              ? 'm-0 list-none space-y-2 p-0'
              : 'm-0 list-outside list-disc py-0 pl-4 pr-0'
          }
        >
        {view.rows.map((row, index) => {
          if (!itemVisible(index)) return null;
          const code = row.currency || currency || '';
          const effective = effectiveAssignees[index];
          const isShared = effective === '共同';
          if (interactive) {
            return (
              <li
                key={row.key}
                data-testid="receipt-item-row"
                className="min-w-0 max-w-full whitespace-normal break-words rounded-sm border border-ink-soft/20 bg-paper/60 px-2.5 py-2"
                style={wrapStyle}
              >
                <div className="flex min-w-0 max-w-full flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                  <p className="m-0 min-w-0 flex-1 break-words text-sm text-ink" style={wrapStyle}>
                    {row.name ? <span>{row.name}</span> : null}
                    {row.quantity !== null && (
                      <span data-testid="receipt-item-qty">
                        {` ×${formatRecordedAmount(row.quantity)}`}
                        <span className="sr-only">
                          {t('notebook.receiptItems.qty', { qty: formatRecordedAmount(row.quantity) })}
                        </span>
                      </span>
                    )}
                  </p>
                  <p className="m-0 shrink-0 font-display text-sm tabular-nums text-ink" style={wrapStyle}>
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
                </div>
                <div
                  role="group"
                  aria-label={t('notebook.receiptItems.assignToAria', { name: row.name || `${index + 1}` })}
                  data-testid="receipt-item-inline-assign-group"
                  className="mt-1.5 flex w-full min-w-0 max-w-full flex-wrap items-center gap-1"
                >
                  {options.map((choice) => {
                    const active = effective === choice;
                    const isNamed = choice !== '共同';
                    return (
                      <button
                        key={choice}
                        type="button"
                        data-noswipe
                        data-testid={`receipt-item-assign-${index}-${choice}`}
                        data-assignee={choice}
                        aria-pressed={active}
                        onClick={() => onDraftChange(index, choice)}
                        className={`inline-flex min-h-6 min-w-0 items-center justify-center rounded-sm border px-2.5 py-0.5 leading-tight font-hand text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route ${
                          active
                            ? isNamed
                              ? 'border-route bg-route font-bold text-paper'
                              : 'border-tape-navy bg-tape-navy font-bold text-paper'
                            : isNamed
                              ? 'border-ink-soft/35 bg-paper-shade/35 font-medium text-ink hover:bg-paper-shade'
                              : 'border-ink-soft/35 bg-paper font-medium text-ink-soft hover:bg-paper-shade hover:text-ink'
                        }`}
                      >
                        {choice === '共同' ? t('expenseCard.shared') : choice}
                      </button>
                    );
                  })}
                </div>
              </li>
            );
          }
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
      )}
      {interactive && dirtyCount > 0 && (
        <div
          data-testid="receipt-items-dirty-footer"
          className="sticky bottom-16 z-20 mt-2 flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2 rounded-sm border border-ink-soft/35 bg-paper px-2.5 py-2 shadow-sm"
        >
          <span
            data-testid="receipt-items-dirty-count"
            className="font-hand text-xs font-bold text-ink"
          >
            {t('notebook.receiptItems.dirtyCount', { count: dirtyCount })}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              data-noswipe
              data-testid="receipt-items-draft-cancel"
              onClick={onCancelDraft}
              className="jr-btn-paper inline-flex min-h-10 items-center justify-center rounded-sm px-3 py-1 font-hand text-xs font-bold text-ink-soft hover:bg-paper-shade hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
            >
              {t('notebook.receiptItems.cancelDraft')}
            </button>
            <button
              type="button"
              data-noswipe
              data-testid="receipt-items-draft-save"
              onClick={onSaveDraft}
              className="inline-flex min-h-10 items-center justify-center rounded-sm border border-route bg-route px-3 py-1 font-hand text-xs font-bold text-paper hover:bg-route/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
            >
              {t('notebook.receiptItems.saveDraft')}
            </button>
          </div>
        </div>
      )}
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
  paidAmount = '',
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
  defaultOpen = false,
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'zh-TW';
  const view = normalizeReceiptItemsForDisplay(items, { lang, scanned });
  const reactId = useId();
  const panelId = `${reactId}-panel`;
  const buttonId = `${reactId}-button`;
  const [open, setOpen] = useDisclosureOpen({ identity, revealToken, editable, errors, defaultOpen });

  const editorDrafts = Array.isArray(drafts) ? drafts : [];
  if (!view.show && !editable) return null;

  const isManualEmptyAdd = editable && identity === 'manual' && editorDrafts.length === 0;
  const toggleLabel = isManualEmptyAdd && !open
    ? t('notebook.receiptItems.manualAddToggle')
    : t('notebook.receiptItems.toggle');

  const handleToggleClick = () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (
      nextOpen &&
      isManualEmptyAdd &&
      typeof onDraftsChange === 'function'
    ) {
      const key = typeof nextRowKey === 'function' ? nextRowKey() : 'item-new-0';
      onDraftsChange([createEmptyRowDraft(key)]);
    }
  };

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
        onClick={handleToggleClick}
        className="jr-btn-paper flex w-full min-h-11 min-w-11 max-w-full items-center gap-2 rounded-sm px-2 py-1 text-left font-hand text-sm font-bold text-ink hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
        style={{ minHeight: 44, minWidth: 44, maxWidth: '100%', whiteSpace: 'normal' }}
      >
        <Chevron open={open} />
        <span className="min-w-0 break-words" style={wrapStyle}>{toggleLabel}</span>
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
              paidAmount={paidAmount}
              scanned={scanned}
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
  people = ['共同'],
  itemPersonFilter = '全部',
  onSaveItems = null,
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'zh-TW';
  const view = normalizeReceiptItemsForDisplay(items, { lang, scanned });
  const reactId = useId();
  const panelId = `${reactId}-panel`;
  const buttonId = `${reactId}-button`;
  const [open, setOpen] = useDisclosureOpen({ identity });
  const [draftAssignees, setDraftAssignees] = useState({});
  const [draftIdentity, setDraftIdentity] = useState(identity);
  const [showAllPersonItems, setShowAllPersonItems] = useState(false);
  const [seenPersonFilter, setSeenPersonFilter] = useState(itemPersonFilter);

  if (draftIdentity !== identity) {
    setDraftIdentity(identity);
    setDraftAssignees({});
    setShowAllPersonItems(false);
  }

  if (seenPersonFilter !== itemPersonFilter) {
    setSeenPersonFilter(itemPersonFilter);
    setShowAllPersonItems(false);
  }

  const interactive = typeof onSaveItems === 'function' && !view.empty;
  const savedAssignees = view.rows.map((row) => itemAssigneeChoice(row.assignedTo, assignedTo));
  const dirtyCount = interactive
    ? view.rows.reduce((acc, _, idx) => {
        if (!Object.prototype.hasOwnProperty.call(draftAssignees, idx)) return acc;
        return draftAssignees[idx] !== savedAssignees[idx] ? acc + 1 : acc;
      }, 0)
    : 0;
  const hasDirtyDraft = dirtyCount > 0;

  const clearDraft = () => {
    setDraftAssignees({});
  };

  const handleDraftChange = (index, choice) => {
    const saved = savedAssignees[index];
    setDraftAssignees((prev) => {
      const next = { ...prev };
      if (choice === saved) {
        delete next[index];
      } else {
        next[index] = choice;
      }
      return next;
    });
  };

  const handleSaveDraft = () => {
    if (typeof onSaveItems !== 'function' || !Array.isArray(items)) return;
    const sourceByRowIndex = new Map();
    view.rows.forEach((row, viewIndex) => {
      if (
        Object.prototype.hasOwnProperty.call(draftAssignees, viewIndex) &&
        draftAssignees[viewIndex] !== savedAssignees[viewIndex]
      ) {
        const srcIdx = typeof row.sourceIndex === 'number' ? row.sourceIndex : viewIndex;
        sourceByRowIndex.set(srcIdx, draftAssignees[viewIndex]);
      }
    });
    if (sourceByRowIndex.size === 0) return;
    const bill = itemAssigneeChoice('', assignedTo);
    const updatedItems = items.map((raw, idx) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
      if (!sourceByRowIndex.has(idx)) return { ...raw };
      const picked = String(sourceByRowIndex.get(idx) ?? '').trim();
      const copy = { ...raw };
      if (!picked || picked === bill) {
        delete copy.assignedTo;
      } else {
        copy.assignedTo = picked;
      }
      return copy;
    });
    setDraftAssignees({});
    onSaveItems(updatedItems);
  };

  if (!view.show) {
    return {
      show: false,
      toggle: null,
      panel: null,
      open,
      setOpen,
      hasDirtyDraft: false,
      clearDraft,
    };
  }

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
      {!open && hasDirtyDraft && (
        <span
          data-testid="receipt-items-unsaved-badge"
          className="ml-0.5 inline-flex shrink-0 items-center rounded-sm border border-stamp/40 bg-coral-soft/75 px-1.5 py-0 font-hand text-xs font-bold text-stamp"
        >
          {t('notebook.receiptItems.unsavedBadge')}
        </span>
      )}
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
        {open ? (
          <ReadOnlyReceiptItems
            view={view}
            currency={currency}
            assignedTo={assignedTo}
            people={people}
            draftAssignees={interactive ? draftAssignees : null}
            onDraftChange={interactive ? handleDraftChange : null}
            dirtyCount={dirtyCount}
            onCancelDraft={interactive ? clearDraft : null}
            onSaveDraft={interactive ? handleSaveDraft : null}
            itemPersonFilter={itemPersonFilter}
            showAllPersonItems={showAllPersonItems}
            onToggleShowAllPersonItems={() => setShowAllPersonItems((value) => !value)}
            t={t}
          />
        ) : null}
      </ItemsRegion>
    </div>
  );

  return {
    show: true,
    toggle,
    panel,
    open,
    setOpen,
    hasDirtyDraft,
    clearDraft,
  };
}
