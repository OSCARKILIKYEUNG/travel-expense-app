import { useId, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  createEmptyRowDraft,
  itemAssigneeChoice,
  parseDraftAmount,
  withDraftAssignee,
  withDraftField,
  withoutDraftRow,
} from './receiptItemDraft';
import { readCurrencyValue } from './receiptItemsDisplay';
import { isJointPayer } from './refShares';

const MAX_PILL_OPTIONS = 4;
const MAX_PILL_NAME_LENGTH = 10;

function displayAssignee(name, t) {
  return name === '共同' ? t('expenseCard.shared') : name;
}

function buildAssigneeOptions(people, billAssignedTo, extraAssignees = []) {
  const options = ['共同'];
  const seen = new Set(options);
  const add = (value) => {
    const text = String(value ?? '').trim();
    if (!text || isJointPayer(text) || seen.has(text)) return;
    seen.add(text);
    options.push(text);
  };
  if (Array.isArray(people)) people.forEach(add);
  add(billAssignedTo);
  extraAssignees.forEach(add);
  return options;
}

const wrapStyle = {
  minWidth: 0,
  maxWidth: '100%',
  overflowWrap: 'anywhere',
  whiteSpace: 'normal',
};

const inputStyle = {
  fontSize: 16,
  minHeight: 44,
  maxWidth: '100%',
};

const buttonStyle = {
  minHeight: 44,
  minWidth: 44,
};

const fieldClass =
  'box-border min-h-11 w-full min-w-0 max-w-full rounded-sm border border-ink-soft bg-paper px-3 py-2 text-ink';

function rowCurrency(row, receiptCurrency) {
  const raw = row?.raw;
  if (raw && typeof raw === 'object') {
    const own = readCurrencyValue(raw.originalCurrency ?? raw.currency);
    if (own) return own;
  }
  return receiptCurrency || '';
}

function fieldError(errors, key, field) {
  return errors.find((error) => error.key === key && error.field === field) || null;
}

function hasDistinctActual(row) {
  const actual = row?.fields?.priceActual;
  if (!actual?.present) return false;
  const printedText = String(row.fields?.price?.text ?? '').trim();
  const actualText = String(actual.text ?? '').trim();
  if (actualText === '') return true;
  const printed = Number(printedText);
  const paid = Number(actualText);
  if (Number.isFinite(printed) && Number.isFinite(paid)) return paid !== printed;
  return actualText !== printedText;
}

const ERROR_FIELD_ID = {
  name: 'name',
  price: 'price',
  priceActual: 'actual',
  quantity: 'qty',
};

function focusFirstInvalid(uid, errors) {
  const first = Array.isArray(errors) ? errors[0] : null;
  if (!first) return;
  const suffix = ERROR_FIELD_ID[first.field];
  if (!suffix) return;
  document.getElementById(`${uid}-${suffix}-${first.key}`)?.focus();
}

function isCompositionKey(event) {
  const code = event.keyCode || event.which || event.nativeEvent?.keyCode || event.nativeEvent?.which || 0;
  return Boolean(event.isComposing || event.nativeEvent?.isComposing || code === 229);
}

function onRowKeyDown(event) {
  const composing = isCompositionKey(event);
  if (event.key !== 'Enter' && !composing) return;
  if (composing) return;
  if (event.key === 'Enter') event.preventDefault();
}

export default function ReceiptItemsEditor({
  drafts,
  currency = '',
  paidAmount = '',
  scanned = false,
  errors = [],
  onChange,
  nextRowKey,
  revealToken = 0,
  composingRef,
  people = ['共同'],
  billAssignedTo = '共同',
}) {
  const { t } = useTranslation();
  const uid = useId().replace(/:/g, '');
  const addId = `${uid}-add`;
  const focusRef = useRef(null);
  const errorsRef = useRef(errors);
  errorsRef.current = errors;
  const list = Array.isArray(drafts) ? drafts : [];

  const editRows = list.filter((row) => row.kind === 'edit');
  const effectiveAssignees = editRows.map((row) =>
    itemAssigneeChoice(row.fields?.assignedTo?.text, billAssignedTo),
  );
  const hasMixedAssignees = new Set(effectiveAssignees).size > 1;
  const hasExplicitNamedAssignee = editRows.some((row) => {
    const stored = String(row.fields?.assignedTo?.text ?? '').trim();
    return Boolean(stored) && stored !== '共同';
  });
  const showAssigneeSummary = editRows.length > 0 && (hasMixedAssignees || hasExplicitNamedAssignee);
  const summaryOptionOrder = buildAssigneeOptions(people, billAssignedTo, effectiveAssignees);
  const orderedSummaryKeys = [
    ...summaryOptionOrder.filter((key) => key !== '共同'),
    '共同',
  ];
  const summaryCounts = new Map();
  effectiveAssignees.forEach((assignee) => {
    summaryCounts.set(assignee, (summaryCounts.get(assignee) || 0) + 1);
  });
  const summaryEntries = orderedSummaryKeys
    .filter((key) => summaryCounts.has(key))
    .map((key) => [key, summaryCounts.get(key)]);

  useLayoutEffect(() => {
    const pending = focusRef.current;
    if (!pending) return;
    focusRef.current = null;
    const id = pending === 'add' ? addId : `${uid}-name-${pending}`;
    document.getElementById(id)?.focus();
  }, [list, addId, uid]);

  useLayoutEffect(() => {
    if (!revealToken) return;
    focusFirstInvalid(uid, errorsRef.current);
  }, [revealToken, uid]);

  const markComposing = (delta) => {
    if (!composingRef) return;
    composingRef.current = Math.max(0, composingRef.current + delta);
  };

  const changeField = (key, field) => (event) => {
    onChange(withDraftField(list, key, field, event.target.value));
  };

  const addRow = () => {
    const row = createEmptyRowDraft(nextRowKey());
    focusRef.current = row.key;
    onChange([...list, row]);
  };

  const removeRow = (key) => {
    const index = list.findIndex((row) => row.key === key);
    const next = withoutDraftRow(list, key);
    const neighbor = next[index] || next[index - 1] || null;
    focusRef.current = neighbor ? neighbor.key : 'add';
    onChange(next);
  };

  const paidParsed = parseDraftAmount(paidAmount);
  const paidNum = paidParsed.ok && paidParsed.value > 0 ? paidParsed.value : null;
  let itemsSumRaw = 0;
  let hasValidItemPrice = false;
  for (const row of editRows) {
    const actualField = row.fields?.priceActual;
    const priceField = row.fields?.price;
    if (actualField?.present && String(actualField.text ?? '').trim() !== '') {
      const parsedActual = parseDraftAmount(actualField.text);
      if (parsedActual.ok) {
        itemsSumRaw += parsedActual.value;
        hasValidItemPrice = true;
        continue;
      }
    }
    const parsedPrice = parseDraftAmount(priceField?.text);
    if (parsedPrice.ok) {
      itemsSumRaw += parsedPrice.value;
      hasValidItemPrice = true;
    }
  }
  const itemsSum = Math.round(itemsSumRaw * 100) / 100;
  const showReconciliation = editRows.length > 0 && paidNum !== null && (!scanned || hasValidItemPrice);
  const reconcileDiff = showReconciliation ? Math.round((paidNum - itemsSum) * 100) / 100 : 0;
  const reconcileCode = String(currency || '').trim() || (editRows[0] ? rowCurrency(editRows[0], '') : '');
  const fmtMoney = (val) => {
    const clean = Object.is(val, -0) ? '0' : String(val);
    return reconcileCode ? `${reconcileCode} ${clean}` : clean;
  };
  const addOtherRow = () => {
    if (!(reconcileDiff > 0)) return;
    const key = typeof nextRowKey === 'function' ? nextRowKey() : `item-other-${Date.now()}`;
    const empty = createEmptyRowDraft(key);
    const named = withDraftField([empty], key, 'name', t('notebook.receiptItems.otherItemName'))[0];
    const priced = withDraftField([named], key, 'price', String(reconcileDiff))[0];
    focusRef.current = key;
    onChange([...list, priced]);
  };

  const compositionHandlers = {
    onCompositionStart: () => markComposing(1),
    onCompositionEnd: () => markComposing(-1),
    onBlur: () => {
      if (composingRef) composingRef.current = 0;
    },
  };

  return (
    <div data-noswipe data-testid="receipt-item-editor" className="min-w-0 max-w-full" style={wrapStyle}>
      {showAssigneeSummary && (
        <div
          data-testid="receipt-items-assignee-summary"
          className="mb-1.5 flex min-w-0 max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto whitespace-nowrap py-0.5 font-hand text-xs text-ink-soft [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <span className="shrink-0 font-bold text-ink-soft">
            {t('notebook.receiptItems.splitSummaryLabel')}
          </span>
          {summaryEntries.map(([name, count]) => (
            <span
              key={name}
              data-testid={`receipt-items-summary-pill-${name}`}
              className={`inline-flex shrink-0 items-center rounded-sm border px-1.5 py-0 text-xs tabular-nums ${
                name === '共同'
                  ? 'border-ink-soft/30 bg-paper text-ink-muted'
                  : 'border-ink-soft/35 bg-route-soft/75 font-bold text-route'
              }`}
            >
              {`${displayAssignee(name, t)} ×${count}`}
            </span>
          ))}
        </div>
      )}
      <ul data-testid="receipt-item-editor-list" className="m-0 list-none space-y-2 p-0" style={wrapStyle}>
        {list.map((row) => {
          if (row.kind === 'passthrough') {
            return (
              <li
                key={row.key}
                data-noswipe
                data-testid="receipt-item-preserved"
                className="flex min-w-0 max-w-full items-center gap-2 py-1"
                style={wrapStyle}
              >
                <p className="m-0 min-w-0 flex-1 break-words text-sm text-ink-soft" style={wrapStyle}>
                  {t('notebook.receiptItems.preserved')}
                </p>
                <button
                  type="button"
                  data-testid="receipt-item-remove"
                  onClick={() => removeRow(row.key)}
                  className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-sm border border-ink-soft px-3 py-2 text-left font-hand text-sm font-bold text-ink"
                  style={buttonStyle}
                >
                  {t('notebook.receiptItems.removeRow')}
                </button>
              </li>
            );
          }
          const code = rowCurrency(row, currency);
          const nameId = `${uid}-name-${row.key}`;
          const priceId = `${uid}-price-${row.key}`;
          const actualId = `${uid}-actual-${row.key}`;
          const qtyId = `${uid}-qty-${row.key}`;
          const nameError = fieldError(errors, row.key, 'name');
          const priceError = fieldError(errors, row.key, 'price');
          const actualError = fieldError(errors, row.key, 'priceActual');
          const qtyError = fieldError(errors, row.key, 'quantity');
          const amountLabel = code
            ? t('notebook.receiptItems.printedAmountLabel', { currency: code })
            : t('notebook.receiptItems.printedAmountLabelPlain');
          const showActual = hasDistinctActual(row);
          const showQty = Boolean(row.fields.quantity.present);
          const storedAssignee = row.fields?.assignedTo?.text ?? '';
          const rowOptions = buildAssigneeOptions(people, billAssignedTo, [storedAssignee]);
          const selectedAssignee = itemAssigneeChoice(storedAssignee, billAssignedTo);
          const useCompactSelect =
            rowOptions.length > MAX_PILL_OPTIONS ||
            rowOptions.some((opt) => opt.length > MAX_PILL_NAME_LENGTH);
          const assignAriaLabel = t('notebook.receiptItems.assignToAria', {
            name: row.fields.name.text.trim() || t('notebook.receiptItems.namePlaceholder'),
          });
          const selectAssignee = (choice) => {
            onChange(withDraftAssignee(list, row.key, choice, billAssignedTo));
          };
          return (
            <li
              key={row.key}
              data-noswipe
              data-testid="receipt-item-editor-row"
              className="min-w-0 max-w-full space-y-1 py-1"
              style={wrapStyle}
            >
              <div className="flex min-w-0 items-start gap-2">
                <div className="min-w-0 flex-1" style={wrapStyle}>
                  <label htmlFor={nameId} className="sr-only">
                    {t('notebook.receiptItems.nameLabel')}
                  </label>
                  <input
                    id={nameId}
                    data-testid="receipt-item-name"
                    type="text"
                    autoComplete="off"
                    placeholder={t('notebook.receiptItems.namePlaceholder')}
                    value={row.fields.name.text}
                    onChange={changeField(row.key, 'name')}
                    onKeyDown={onRowKeyDown}
                    {...compositionHandlers}
                    aria-invalid={nameError ? 'true' : 'false'}
                    aria-describedby={nameError ? `${nameId}-error` : undefined}
                    className={fieldClass}
                    style={inputStyle}
                  />
                  {nameError && (
                    <p id={`${nameId}-error`} role="alert" className="m-0 mt-1 break-words text-sm text-stamp" style={wrapStyle}>
                      {t(`notebook.receiptItems.${nameError.code}`)}
                    </p>
                  )}
                </div>
                <div className="w-24 shrink-0 sm:w-28" style={wrapStyle}>
                  <label htmlFor={priceId} className="sr-only">
                    {amountLabel}
                  </label>
                  {code ? (
                    <span data-testid="receipt-item-currency" className="sr-only">
                      {code}
                    </span>
                  ) : null}
                  <p id={`${priceId}-hint`} className="sr-only">
                    {t('notebook.receiptItems.printedAmountHint')}
                  </p>
                  <input
                    id={priceId}
                    data-testid="receipt-item-price-input"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder={t('notebook.receiptItems.amountPlaceholder')}
                    value={row.fields.price.text}
                    onChange={changeField(row.key, 'price')}
                    onKeyDown={onRowKeyDown}
                    {...compositionHandlers}
                    aria-invalid={priceError ? 'true' : 'false'}
                    aria-describedby={priceError ? `${priceId}-error` : `${priceId}-hint`}
                    className={`${fieldClass} font-display tabular-nums`}
                    style={inputStyle}
                  />
                  {priceError && (
                    <p id={`${priceId}-error`} role="alert" className="m-0 mt-1 break-words text-sm text-stamp" style={wrapStyle}>
                      {t(`notebook.receiptItems.${priceError.code}`)}
                    </p>
                  )}
                </div>
              </div>
              {showActual && (
                <div className="min-w-0" style={wrapStyle}>
                  <label htmlFor={actualId} className="mb-1 block font-hand text-sm font-bold text-ink-soft">
                    {t('notebook.receiptItems.actualAmountLabel', { currency: code })}
                  </label>
                  <input
                    id={actualId}
                    data-testid="receipt-item-actual-input"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={row.fields.priceActual.text}
                    onChange={changeField(row.key, 'priceActual')}
                    onKeyDown={onRowKeyDown}
                    {...compositionHandlers}
                    aria-invalid={actualError ? 'true' : 'false'}
                    aria-describedby={actualError ? `${actualId}-error` : undefined}
                    className={`${fieldClass} font-display tabular-nums`}
                    style={inputStyle}
                  />
                  {actualError && (
                    <p id={`${actualId}-error`} role="alert" className="m-0 mt-1 break-words text-sm text-stamp" style={wrapStyle}>
                      {t(`notebook.receiptItems.${actualError.code}`)}
                    </p>
                  )}
                </div>
              )}
              {showQty && (
                <div className="min-w-0" style={wrapStyle}>
                  <label htmlFor={qtyId} className="mb-1 block font-hand text-sm font-bold text-ink-soft">
                    {t('notebook.receiptItems.quantityLabel')}
                  </label>
                  <input
                    id={qtyId}
                    data-testid="receipt-item-qty-input"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={row.fields.quantity.text}
                    onChange={changeField(row.key, 'quantity')}
                    onKeyDown={onRowKeyDown}
                    {...compositionHandlers}
                    aria-invalid={qtyError ? 'true' : 'false'}
                    aria-describedby={qtyError ? `${qtyId}-error` : undefined}
                    className={`${fieldClass} font-display tabular-nums`}
                    style={inputStyle}
                  />
                  {qtyError && (
                    <p id={`${qtyId}-error`} role="alert" className="m-0 mt-1 break-words text-sm text-stamp" style={wrapStyle}>
                      {t(`notebook.receiptItems.${qtyError.code}`)}
                    </p>
                  )}
                </div>
              )}
              <div className="flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2 pt-0.5">
                {useCompactSelect ? (
                  <select
                    data-testid="receipt-item-assignee-select"
                    aria-label={assignAriaLabel}
                    value={selectedAssignee}
                    onChange={(event) => selectAssignee(event.target.value)}
                    className="box-border min-h-6 max-w-full truncate rounded-sm border border-ink-soft/55 bg-paper px-2.5 py-0 leading-tight font-hand text-xs font-bold text-ink focus:outline-none focus:ring-2 focus-visible:ring-route"
                  >
                    {rowOptions.map((choice) => (
                      <option key={choice} value={choice}>
                        {displayAssignee(choice, t)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div
                    role="group"
                    aria-label={assignAriaLabel}
                    data-testid="receipt-item-assignee-group"
                    className="inline-flex min-w-0 max-w-full items-center overflow-hidden rounded-sm border border-ink-soft/45 bg-paper"
                  >
                    {rowOptions.map((choice) => {
                      const active = selectedAssignee === choice;
                      const isNamed = choice !== '共同';
                      return (
                        <button
                          key={choice}
                          type="button"
                          data-testid={`receipt-item-assignee-${choice}`}
                          data-assignee={choice}
                          aria-pressed={active}
                          onClick={() => selectAssignee(choice)}
                          className={`inline-flex min-h-6 min-w-11 max-w-[6.5rem] items-center justify-center truncate border-r border-ink-soft/30 px-2.5 py-0.5 leading-tight font-hand text-xs transition-colors last:border-r-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-route ${
                            active
                              ? isNamed
                                ? 'bg-route font-bold text-paper'
                                : 'bg-tape-navy font-bold text-paper'
                              : isNamed
                                ? 'bg-paper-shade/35 font-medium text-ink hover:bg-paper-shade'
                                : 'bg-paper font-medium text-ink-soft hover:bg-paper-shade hover:text-ink'
                          }`}
                        >
                          <span className="truncate">{displayAssignee(choice, t)}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
                <button
                  type="button"
                  data-testid="receipt-item-remove"
                  onClick={() => removeRow(row.key)}
                  className="ml-auto inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-sm border border-ink-soft px-3 py-2 text-left font-hand text-sm font-bold text-ink"
                  style={buttonStyle}
                >
                  {t('notebook.receiptItems.removeRow')}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {showReconciliation && (
        <div
          data-testid="receipt-items-reconciliation"
          className="mt-2 min-w-0 max-w-full space-y-1.5 rounded-sm border border-ink-soft/35 bg-paper-shade/55 px-2.5 py-2"
          style={wrapStyle}
        >
          <p
            data-testid="receipt-items-reconcile-summary"
            className="m-0 break-words font-display text-xs tabular-nums text-ink"
            style={wrapStyle}
          >
            {t('notebook.receiptItems.reconcileSummary', {
              sum: fmtMoney(itemsSum),
              paid: fmtMoney(paidNum),
              diff: fmtMoney(reconcileDiff),
            })}
          </p>
          {reconcileDiff > 0 && (
            <button
              type="button"
              data-noswipe
              data-testid="receipt-items-add-other"
              onClick={addOtherRow}
              className="jr-btn-paper inline-flex min-h-10 items-center justify-center rounded-sm px-2.5 py-1 font-hand text-xs font-bold text-route hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
            >
              {t('notebook.receiptItems.reconcileAddOther', { amount: fmtMoney(reconcileDiff) })}
            </button>
          )}
          {reconcileDiff < 0 && (
            <p
              data-testid="receipt-items-over-warning"
              className="m-0 break-words font-hand text-xs font-bold text-stamp"
              style={wrapStyle}
            >
              {t('notebook.receiptItems.reconcileOverPaid', { amount: fmtMoney(Math.abs(reconcileDiff)) })}
            </p>
          )}
          {reconcileDiff === 0 && (
            <p
              data-testid="receipt-items-match"
              className="m-0 break-words font-hand text-xs text-ink-soft"
              style={wrapStyle}
            >
              {t('notebook.receiptItems.reconcileMatched')}
            </p>
          )}
        </div>
      )}
      <button
        id={addId}
        type="button"
        data-testid="receipt-item-add"
        onClick={addRow}
        className="mt-1 inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm border border-ink-soft px-3 py-2 font-hand text-sm font-bold text-ink"
        style={buttonStyle}
      >
        {t('notebook.receiptItems.addRow')}
      </button>
    </div>
  );
}
