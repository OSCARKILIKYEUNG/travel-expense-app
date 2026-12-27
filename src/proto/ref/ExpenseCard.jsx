import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import '../../i18n';
import { PinIcon } from '../../journal/art/core.jsx';
import { runStickerPop } from '../../motion/stickerKeyframes';
import {
  EXPENSE_MENU_FALLBACK_HEIGHT,
  EXPENSE_MENU_FALLBACK_WIDTH,
  placeExpenseActionMenu,
} from './expenseMenuGeometry';
import { Icon } from './parts';
import { IncludedTaxSummary } from './IncludedTaxSection';
import { SavedAdjustments } from './PaidAmountFormula';
import { Chevron, useSavedReceiptItems } from './ReceiptItemsDisclosure';
import { isKnownScan, readSourceCurrency } from './receiptItemsDisplay';
import { formatAccountingAmount, formatMoney } from '../../utils/currency';
import { ledgerExpenseShare } from './refLedgerTotal';
import { billSplitByItems, isJointPayer } from './refShares';
import SpendAssignControl from './SpendAssignControl';

function hasIndividualItemAssignees(expense) {
  const items = expense?.items;
  if (!Array.isArray(items)) return false;
  return items.some((item) => item && typeof item === 'object' && String(item.assignedTo ?? '').trim());
}

const useClientLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function readMenuViewport() {
  const visual = window.visualViewport;
  return {
    width: visual?.width || window.innerWidth,
    height: visual?.height || window.innerHeight,
    offsetLeft: visual?.offsetLeft || 0,
    offsetTop: visual?.offsetTop || 0,
  };
}

function focusWithoutScroll(element) {
  element?.focus({ preventScroll: true });
}

function measureExpenseMenu(button, menuEl) {
  if (!button || !menuEl) return null;
  const rect = button.getBoundingClientRect();
  // Raw layout-space rect. The visible origin is readMenuViewport's offsets.
  const width = menuEl.offsetWidth || EXPENSE_MENU_FALLBACK_WIDTH;
  const height = Math.max(menuEl.scrollHeight || 0, menuEl.offsetHeight || 0) || EXPENSE_MENU_FALLBACK_HEIGHT;
  return placeExpenseActionMenu({
    trigger: {
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      left: rect.left,
      width: rect.width,
      height: rect.height,
    },
    menu: { width, height },
    viewport: readMenuViewport(),
  });
}

function sameMenuBox(prev, next) {
  if (!prev) return false;
  return prev.top === next.top
    && prev.left === next.left
    && prev.width === next.width
    && prev.maxHeight === next.maxHeight
    && prev.placement === next.placement
    && prev.measurable === next.measurable
    && prev.triggerVisible === next.triggerVisible;
}

const TICKET_HEAD_TONE = {
  飲食: 'is-food',
  住宿: 'is-stay',
  交通: 'is-transit',
  購物: 'is-shop',
  娛樂: 'is-fun',
  其他: 'is-other',
  未分類: 'is-other',
};

function ticketHeadTone(category) {
  return TICKET_HEAD_TONE[category] || 'is-other';
}

function ticketHeadLabel(t, expense) {
  const categoryLabel = t(`categories.${expense.category}`, {
    defaultValue: expense.category || t('categories.其他'),
  });
  const assigneeLabel = billSplitByItems(expense)
    ? t('notebook.receiptItems.splitSummaryLabel')
    : expense.assignedTo === '共同'
      ? t('expenseCard.shared')
      : (expense.assignedTo || '');
  return assigneeLabel ? `${categoryLabel} · ${assigneeLabel}` : categoryLabel;
}

/** Ticket/label sticker: category header, perforated stub, store and amounts, details inside. */
export default function ExpenseCard({
  expense,
  accountingCurrency = 'HKD',
  highlighted = false,
  stickerPop = false,
  onStickerPlayed,
  onEdit,
  onDelete,
  onAssignExpense,
  onSaveExpenseItems,
  people,
  itemPersonFilter = '全部',
  exchangeRates = null,
}) {
  const { t } = useTranslation();
  const receiptItems = useSavedReceiptItems({
    items: expense?.items,
    currency: readSourceCurrency(expense),
    scanned: isKnownScan(expense),
    identity: expense?.id != null ? String(expense.id) : 'expense',
    assignedTo: expense?.assignedTo,
    people,
    itemPersonFilter,
    onSaveItems:
      typeof onSaveExpenseItems === 'function'
        ? (updatedItems) => onSaveExpenseItems(expense, updatedItems)
        : null,
  });
  const [menu, setMenu] = useState(false);
  const [menuBox, setMenuBox] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [assignConfirm, setAssignConfirm] = useState(null);
  const cardRef = useRef(null);
  const poppedIdRef = useRef(null);
  const ref = useRef(null);
  const moreBtnRef = useRef(null);
  const menuRef = useRef(null);
  const editItemRef = useRef(null);
  const deleteItemRef = useRef(null);
  const menuId = `expense-actions-${expense.id}`;

  useEffect(() => {
    if (!stickerPop) {
      poppedIdRef.current = null;
      return undefined;
    }
    if (!cardRef.current || poppedIdRef.current === expense.id) return undefined;
    poppedIdRef.current = expense.id;
    let cancelled = false;
    runStickerPop(cardRef.current, {
      stickerPop: true,
      expenseId: expense.id,
      onStickerPlayed: (id) => {
        if (!cancelled) onStickerPlayed?.(id);
      },
    });
    return () => {
      cancelled = true;
    };
  }, [stickerPop, expense.id, onStickerPlayed]);

  useClientLayoutEffect(() => {
    if (!menu) return undefined;
    const apply = () => {
      const next = measureExpenseMenu(moreBtnRef.current, menuRef.current);
      if (!next) return 'missing';
      if (next.measurable && !next.triggerVisible) {
        const focusInside = menuRef.current?.contains(document.activeElement);
        setMenu(false);
        if (focusInside) focusWithoutScroll(moreBtnRef.current);
        return 'closed';
      }
      const el = menuRef.current;
      if (next.measurable && el) {
        el.style.top = `${next.top}px`;
        el.style.left = `${next.left}px`;
        el.style.width = `${next.width}px`;
        el.style.maxHeight = `${next.maxHeight}px`;
      }
      setMenuBox((prev) => (sameMenuBox(prev, next) ? prev : next));
      return 'open';
    };
    const status = apply();
    window.addEventListener('resize', apply);
    window.addEventListener('scroll', apply, true);
    const visual = window.visualViewport;
    visual?.addEventListener('resize', apply);
    visual?.addEventListener('scroll', apply);
    if (status === 'open') focusWithoutScroll(editItemRef.current);
    return () => {
      window.removeEventListener('resize', apply);
      window.removeEventListener('scroll', apply, true);
      visual?.removeEventListener('resize', apply);
      visual?.removeEventListener('scroll', apply);
    };
  }, [menu]);

  useEffect(() => {
    if (!menu) return undefined;
    const closePointer = (event) => {
      const target = event.target;
      if (ref.current?.contains(target) || menuRef.current?.contains(target)) return;
      const focusInside = menuRef.current?.contains(document.activeElement);
      setMenu(false);
      if (focusInside) focusWithoutScroll(moreBtnRef.current);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenu(false);
        focusWithoutScroll(moreBtnRef.current);
        return;
      }
      const menuEl = menuRef.current;
      const inMenu = Boolean(menuEl && (event.target === menuEl || menuEl.contains(event.target)));
      if (!inMenu) return;
      if (event.key === 'Tab') {
        focusWithoutScroll(moreBtnRef.current);
        setMenu(false);
        return;
      }
      const items = [editItemRef.current, deleteItemRef.current].filter(Boolean);
      if (!items.length) return;
      const current = items.indexOf(document.activeElement);
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        focusWithoutScroll(items[(current + 1) % items.length]);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        focusWithoutScroll(items[(current - 1 + items.length) % items.length]);
      } else if (event.key === 'Home') {
        event.preventDefault();
        focusWithoutScroll(items[0]);
      } else if (event.key === 'End') {
        event.preventDefault();
        focusWithoutScroll(items[items.length - 1]);
      }
    };
    document.addEventListener('pointerdown', closePointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', closePointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  useEffect(() => {
    if (!confirm) return undefined;
    const closeKey = (e) => {
      if (e.key === 'Escape') setConfirm(false);
    };
    document.addEventListener('keydown', closeKey);
    return () => document.removeEventListener('keydown', closeKey);
  }, [confirm]);

  const sourceCurrency = readSourceCurrency(expense);
  const personFilterOn = Boolean(itemPersonFilter && itemPersonFilter !== '全部');
  const personShare = personFilterOn
    ? ledgerExpenseShare(expense, { person: itemPersonFilter, people: people || [], exchangeRates })
    : null;
  const displayHkd = personFilterOn && personShare ? personShare.hkd : expense.hkdAmount;
  const fullHkd = Number(expense.hkdAmount || 0);
  const displayOriginal =
    personFilterOn && personShare && fullHkd > 0
      ? (personShare.hkd / fullHkd) * Number(expense.originalAmount || 0)
      : expense.originalAmount;
  const displayPersonName =
    itemPersonFilter === '共同' ? t('expenseCard.shared') : itemPersonFilter;
  const headTone = ticketHeadTone(expense.category);
  const headLabel = ticketHeadLabel(t, expense);

  return (
    <div
      ref={cardRef}
      className="relative"
      data-testid={`expense-${expense.id}`}
      data-expense-id={expense.id}
      data-highlighted={highlighted ? 'true' : undefined}
      data-sticker-pop={stickerPop ? 'true' : undefined}
    >
      <article className={`jr-ticket jr-ticket--compact${highlighted ? ' is-highlighted' : ''}`}>
        <div className="jr-ticket-body min-w-0 max-w-full">
          <div className="jr-ticket-row expense-row flex-wrap sm:flex-nowrap">
            <div className="expense-body min-w-0 flex-1">
              <h3 className="expense-title story-critical line-clamp-2 break-words font-display text-base font-bold leading-snug text-ink">
                {expense.store}
              </h3>
              <div className={`jr-ticket-head font-hand ${headTone}`} data-testid="expense-ticket-head">
                {headLabel}
              </div>
              {expense.place && (
                <div className="expense-loc meta-quiet mt-0.5 flex min-w-0 items-start gap-1 text-xs text-ink-muted">
                  <PinIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stamp/80" />
                  <span className="min-w-0 break-words">{expense.place}</span>
                </div>
              )}
              <p data-testid="expense-concept-payer" className="meta-quiet mt-0.5 text-xs text-ink-muted">
                {t('notebook.addForm.payerLabel')}
                {' · '}
                {isJointPayer(expense.payer)
                  ? t('notebook.addForm.jointPayer')
                  : expense.payer || '—'}
              </p>
              {isJointPayer(expense.payer) && (
                <p data-testid="expense-payer" className="meta-quiet mt-0.5 text-xs text-ink-muted">
                  {t('notebook.addForm.jointPayer')}
                </p>
              )}
              <p data-testid="expense-concept-assign" className="meta-quiet mt-0.5 text-xs text-ink-muted">
                {t('notebook.expenseCard.spendAssignLabel')}
                {' · '}
                {billSplitByItems(expense)
                  ? t('notebook.receiptItems.splitSummaryLabel')
                  : expense.assignedTo === '共同' || !expense.assignedTo
                    ? t('expenseCard.shared')
                    : expense.assignedTo}
              </p>
              <p data-testid="expense-concept-split" className="meta-quiet mt-0.5 text-xs text-ink-muted">
                {t('notebook.expenseCard.splitConcept')}
                {' · '}
                {expense.excludeFromSplit === true
                  ? t('notebook.addForm.excludeFromSplit')
                  : t('notebook.addForm.includeInSplit')}
              </p>
              {expense.excludeFromSplit === true && (
                <p data-testid="expense-exclude-split" className="meta-quiet mt-0.5 text-xs text-ink-muted">
                  {t('notebook.expenseCard.excludeFromSplit')}
                </p>
              )}
            </div>

            <div className="expense-amt-col flex shrink-0 flex-col items-end text-right font-display tabular-nums">
              <p className="expense-amount font-money story-critical whitespace-nowrap text-base font-bold leading-snug text-ink">
                {formatAccountingAmount(displayHkd, accountingCurrency)}
              </p>
              {personFilterOn && (
                <>
                  <p data-testid="expense-person-share-label" className="expense-amount-sub font-hand meta-quiet whitespace-nowrap text-xs font-normal text-ink-muted">
                    {t('notebook.expenseCard.personShare', { name: displayPersonName })}
                  </p>
                  <p data-testid="expense-full-bill" className="expense-amount-sub font-money meta-quiet whitespace-nowrap text-xs font-normal text-ink-muted">
                    {t('notebook.expenseCard.fullBill', {
                      amount: formatAccountingAmount(expense.hkdAmount, accountingCurrency),
                    })}
                  </p>
                </>
              )}
              {sourceCurrency && sourceCurrency !== accountingCurrency && (
                <p className="expense-amount-sub font-money meta-quiet whitespace-nowrap text-meta font-normal text-ink-muted">
                  {formatMoney(displayOriginal, { code: sourceCurrency, prefix: sourceCurrency === 'JPY' ? '¥' : '', decimals: 'auto' })}
                </p>
              )}
              {receiptItems.toggle || (
                <button
                  type="button"
                  data-noswipe
                  data-testid="expense-detail-toggle"
                  aria-expanded={receiptItems.open}
                  aria-controls={`expense-details-${expense.id}`}
                  onClick={() => receiptItems.setOpen((value) => !value)}
                  className="expense-detail-toggle inline-flex min-h-11 min-w-11 items-center gap-1 rounded-md px-2 text-xs font-semibold text-route focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
                >
                  {t('notebook.receiptItems.cardTab')}<Chevron open={receiptItems.open} />
                </button>
              )}
            </div>

            <div className="shrink-0" ref={ref}>
              <button
                ref={moreBtnRef}
                type="button"
                aria-label={t('notebook.expenseCard.moreActionsAria')}
                aria-haspopup="menu"
                aria-expanded={menu}
                aria-controls={menu ? menuId : undefined}
                onClick={() => setMenu((v) => !v)}
                className="-mr-1.5 flex h-11 w-11 min-h-11 min-w-11 items-center justify-center rounded-sm text-ink-soft hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
              >
                {Icon.dots()}
              </button>
              {menu &&
                createPortal(
                  // Body portal escapes the ticket's overflow clip. z-40 paints above the z-30 cover band and bottom nav; confirm dialogs stay at z-50.
                  <div
                    ref={menuRef}
                    id={menuId}
                    role="menu"
                    aria-orientation="vertical"
                    data-expense-menu="true"
                    data-placement={menuBox?.placement || 'below'}
                    data-measured={menuBox?.measurable ? 'true' : 'false'}
                    onPointerDown={(event) => event.stopPropagation()}
                    style={
                      menuBox?.measurable
                        ? {
                            top: `${menuBox.top}px`,
                            left: `${menuBox.left}px`,
                            width: `${menuBox.width}px`,
                            maxHeight: `${menuBox.maxHeight}px`,
                          }
                        : undefined
                    }
                    className="fixed z-40 w-32 overflow-x-hidden overflow-y-auto rounded-sm border border-ink-soft/60 bg-paper shadow-lg"
                  >
                    <button
                      ref={editItemRef}
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      onClick={() => {
                        setMenu(false);
                        onEdit(expense);
                      }}
                      className="flex min-h-11 w-full items-center gap-2 whitespace-nowrap px-3 py-2.5 text-sm text-ink hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-route"
                    >
                      {Icon.pencil()} {t('expenseCard.edit')}
                    </button>
                    <button
                      ref={deleteItemRef}
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      onClick={() => {
                        setMenu(false);
                        setConfirm(true);
                      }}
                      className="mt-1 flex min-h-11 w-full items-center gap-2 whitespace-nowrap border-t-2 border-stamp/35 bg-coral-soft/40 px-3 py-2.5 text-sm text-stamp hover:bg-coral-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-stamp"
                    >
                      {Icon.trash()} {t('expenseCard.delete')}
                    </button>
                  </div>,
                  document.body,
                )}
            </div>
          </div>
          <div id={`expense-details-${expense.id}`} className="jr-ticket-inside min-w-0 max-w-full" data-testid="expense-ticket-inside" hidden={!receiptItems.open}>
            <dl className="expense-detail-meta grid grid-cols-2 gap-x-3 gap-y-2 pb-2 text-sm">
              <div className="min-w-0">
                <dt className="text-xs text-ink-muted">{t('notebook.addForm.payerLabel')}</dt>
                <dd className="break-words font-semibold text-ink">{isJointPayer(expense.payer) ? t('notebook.addForm.jointPayer') : expense.payer || '—'}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs text-ink-muted">{t('notebook.addForm.paymentMethodLabel')}</dt>
                <dd className="break-words font-semibold text-ink">{expense.payment === 'card' ? t('notebook.addForm.payCard') : expense.payment === 'cash' ? t('notebook.addForm.payCash') : '—'}</dd>
              </div>
            </dl>
            {receiptItems.panel}
            <IncludedTaxSummary
              includedTaxAmount={expense?.includedTaxAmount}
              includedTaxBreakdown={expense?.includedTaxBreakdown}
              tax={expense?.tax}
              subtotal={expense?.subtotal}
              originalAmount={expense?.originalAmount}
              receiptType={expense?.receiptType}
              currency={readSourceCurrency(expense)}
            />
            <SavedAdjustments taxRefund={expense?.taxRefund} discount={expense?.discount} />
            {typeof onAssignExpense === 'function' && (
              <div
                className="mt-1.5 -mb-1 border-t border-dashed border-ink-soft/25 pt-1.5"
                data-testid="expense-spend-assign-row"
              >
                <SpendAssignControl
                  people={people}
                  selected={expense?.assignedTo}
                  mixed={billSplitByItems(expense)}
                  wholeBill={Array.isArray(expense?.items) && expense.items.length > 0}
                  hasPendingDraft={Boolean(receiptItems.hasDirtyDraft)}
                  compact
                  testIdPrefix="expense-spend-assign"
                  onSelect={(person) => {
                    if (billSplitByItems(expense) || hasIndividualItemAssignees(expense)) {
                      setAssignConfirm(person);
                      return;
                    }
                    receiptItems.clearDraft?.();
                    onAssignExpense(expense, person);
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </article>

      {confirm &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-6 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label={t('deleteDialog.title')}
            onClick={(e) => {
              if (e.target === e.currentTarget) setConfirm(false);
            }}
          >
            <div className="w-full max-w-xs rounded-sm border border-ink-soft/60 bg-paper p-4 shadow-xl">
              <p className="whitespace-nowrap font-hand text-lg font-bold text-ink">
                {t('notebook.expenseCard.confirmDeleteTitle')}
              </p>
              <p className="mt-1 truncate whitespace-nowrap font-display text-sm tabular-nums text-ink-soft">
                {expense.store} · {formatAccountingAmount(expense.hkdAmount, accountingCurrency)}
              </p>
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirm(false)}
                  className="jr-btn-paper min-h-11 flex-1 whitespace-nowrap rounded-sm py-2.5 font-hand text-sm font-bold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
                >
                  {t('deleteDialog.cancel')}
                </button>
                <button
                  type="button"
                  data-testid="confirm-delete"
                  onClick={() => {
                    setConfirm(false);
                    onDelete(expense);
                  }}
                  className="min-h-11 flex-1 whitespace-nowrap rounded-sm border border-ink-soft bg-stamp py-2.5 font-hand text-sm font-bold text-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stamp"
                >
                  {t('deleteDialog.confirm')}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {assignConfirm &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-6 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label={t('notebook.expenseCard.assignOverwriteTitle')}
            data-testid="expense-assign-overwrite"
            onClick={(e) => {
              if (e.target === e.currentTarget) setAssignConfirm(null);
            }}
          >
            <div className="w-full max-w-xs rounded-sm border border-ink-soft/60 bg-paper p-4 shadow-xl">
              <p className="font-hand text-base font-bold text-ink">
                {t('notebook.expenseCard.assignOverwriteTitle')}
              </p>
              <p className="mt-1 break-words text-sm text-ink-soft">
                {t('notebook.expenseCard.assignOverwriteBody', { name: assignConfirm })}
              </p>
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  data-testid="expense-assign-overwrite-cancel"
                  onClick={() => setAssignConfirm(null)}
                  className="jr-btn-paper min-h-11 flex-1 whitespace-nowrap rounded-sm py-2.5 font-hand text-sm font-bold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
                >
                  {t('notebook.addForm.cancel')}
                </button>
                <button
                  type="button"
                  data-testid="expense-assign-overwrite-confirm"
                  onClick={() => {
                    const person = assignConfirm;
                    setAssignConfirm(null);
                    receiptItems.clearDraft?.();
                    onAssignExpense(expense, person);
                  }}
                  className="jr-btn-navy min-h-11 flex-1 whitespace-nowrap rounded-sm py-2.5 font-hand text-sm font-bold text-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
                >
                  {t('notebook.expenseCard.assignOverwriteConfirm')}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

/** Contained single-line horizontal segmented control row that scrolls within its parent and never widens the page. */
export function ChipRow({ children, label }) {
  return (
    <div
      data-noswipe
      className="jr-chip-row seg-control flex w-full max-w-full min-w-0 flex-nowrap items-stretch gap-0 overflow-x-auto p-0 snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      role="group"
      aria-label={label}
    >
      {children}
    </div>
  );
}

export function Chip({ active, onClick, children, testid }) {
  return (
    <button
      type="button"
      data-testid={testid}
      aria-pressed={active}
      onClick={onClick}
      className={`seg-item btn-secondary-shell inline-flex flex-1 min-h-11 min-w-11 max-w-full shrink-0 snap-start items-center justify-center truncate whitespace-nowrap rounded-sm border px-2.5 py-1.5 font-hand text-xs tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-route ${
        active
          ? 'is-selected border-ink-soft bg-tape-navy font-bold text-paper'
          : 'border-ink-soft/45 bg-paper font-medium text-ink-soft hover:bg-paper-shade hover:text-ink'
      }`}
    >
      {children}
    </button>
  );
}

/** Loading skeleton matching the ticket sticker (header, perforation, body). */
export function ExpenseSkeletonRow({ wide = true }) {
  return (
    <div className="jr-ticket skeleton-ticket" aria-hidden="true" data-testid="expense-skeleton-row">
      <div className="jr-ticket-head is-other skeleton-ticket-head">
        <div className="skeleton-blob skeleton-line w-40" />
      </div>
      <div className="jr-ticket-perf" />
      <div className="jr-ticket-body">
        <div className="skeleton-row">
          <div className="min-w-0 flex-1 space-y-2">
            <div className={`skeleton-blob skeleton-line ${wide ? 'w-80' : 'w-60'}`} />
            <div className="skeleton-blob skeleton-line w-40" />
          </div>
          <div className="skeleton-blob skeleton-amt" />
        </div>
      </div>
    </div>
  );
}
