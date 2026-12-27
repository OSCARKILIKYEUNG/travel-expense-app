import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import '../../i18n';
import { JournalIcon } from '../../journal/art/core.jsx';
import { WashBlob, WashiLabel } from '../../journal/art/decor.jsx';
import { commitIncludedTaxDraft, createIncludedTaxDraft } from '../../domain/includedTax';
import { scanResultToFormFields } from '../../notebook/useReceiptScan';
import { formatAccountingAmount } from '../../utils/currency';
import { normalizeDate } from '../../utils/duplicates';
import { REF_CATEGORIES } from './mockRefTrip';
import { Icon } from './parts';
import { formatNotebookDate } from './refLogic';
import IncludedTaxSection from './IncludedTaxSection';
import PaidAmountFormula from './PaidAmountFormula';
import { readIncludedTaxDisplayAmount } from './paidAmountFormula';
import ReceiptItemsDisclosure, { Chevron } from './ReceiptItemsDisclosure';
import { commitItemDrafts, createItemDrafts, itemAssigneeChoice, normalizeBillAssignee } from './receiptItemDraft';
import {
  allowLeave,
  cancelLeave,
  confirmLeave,
  requestLeave,
  setAddFormDirty,
  setLeavePromptHandler,
} from './leaveGuard';
import { resolveReceiptItemSource } from './receiptItemsDisplay';
import { DEFAULT_NEW_EXCLUDE_FROM_SPLIT, defaultNewExpensePayer, defaultPayer, defaultTime, saveBlockReason } from './refRules';
import { isJointPayer, JOINT_PAYER } from './refShares';
import SpendAssignControl from './SpendAssignControl';

const CATEGORY_WASH_TONE = {
  飲食: 'wheat',
  交通: 'sky',
  購物: 'berry',
  住宿: 'wheat',
  娛樂: 'leaf',
  其他: 'leaf',
};

const CATEGORY_WASH_SHAPE = {
  飲食: 1,
  交通: 2,
  購物: 3,
  住宿: 1,
  娛樂: 2,
  其他: 3,
};

function deriveInitialTaxChip(source) {
  if (!source || typeof source !== 'object') return null;
  const incAmt = source.includedTaxAmount ?? source.included_tax_amount;
  const incRows = source.includedTaxBreakdown ?? source.included_tax_breakdown;
  if (
    (typeof incAmt === 'number' && Number.isFinite(incAmt) && incAmt > 0) ||
    (Array.isArray(incRows) && incRows.length > 0) ||
    source.receiptType === 'tax_inclusive'
  ) {
    return 'included';
  }
  const outerTax = Number(source.tax);
  const sub = source.subtotal == null || source.subtotal === '' ? null : Number(source.subtotal);
  const orig =
    source.originalAmount == null || source.originalAmount === ''
      ? null
      : Number(source.originalAmount);
  const isLegacyInclusive =
    source.receiptType !== 'tax_exclusive' &&
    sub !== null &&
    orig !== null &&
    Number.isFinite(sub) &&
    Number.isFinite(orig) &&
    sub === orig;
  if (
    source.receiptType === 'tax_exclusive' ||
    (Number.isFinite(outerTax) && outerTax > 0 && !isLegacyInclusive)
  ) {
    return 'exclusive';
  }
  if (source.receiptType === 'tax_exempt') {
    return 'exempt';
  }
  return null;
}

function isUntouchedBlankManualDrafts(drafts, identity) {
  if (identity !== 'manual' || !Array.isArray(drafts) || drafts.length !== 1) return false;
  const row = drafts[0];
  if (!row || row.kind !== 'edit' || !row.isNew) return false;
  return (
    !String(row.fields?.name?.text ?? '').trim() &&
    !String(row.fields?.price?.text ?? '').trim() &&
    !String(row.fields?.priceActual?.text ?? '').trim() &&
    !String(row.fields?.quantity?.text ?? '').trim()
  );
}

/**
 * Add / edit expense form:
 * - Scan banner at top (add only)
 * - Amount and core details first; receipt accounting and adjustments grouped below payment.
 * - 基本資料 (店舖, 日期 + 時間, 地點, 類別貼紙 + 花費歸屬, 進階 note)
 * - In-flow save bar sits at the bottom of the form content above BottomNav so no field is ever covered.
 */
export default function AddForm({
  initial,
  defaultDate,
  startScan,
  people = ['共同'],
  rate = 0.0526,
  accountingCurrency = 'HKD',
  payerDefault,
  paymentDefault,
  now,
  onRequestScan,
  scanState,
  scanDraft,
  onCancel,
  onSave,
  batchContext = null,
  batchInitialForm = null,
}) {
  const { t, i18n: activeI18n } = useTranslation();
  const defaultAssignee = people.includes('共同') ? '共同' : people[0] || '共同';
  const resolvedPayerDefault = payerDefault !== undefined ? payerDefault : defaultPayer(people);
  const newExpensePayerDefault = defaultNewExpensePayer(people);
  const resolvedPaymentDefault = paymentDefault || 'cash';
  const payers = people.filter((p) => p && p !== '共同' && !isJointPayer(p));
  const hasExternalScanner = typeof onRequestScan === 'function';
  const isBatchEdit = Boolean(batchContext);
  const restoredForm = batchInitialForm && typeof batchInitialForm === 'object' ? batchInitialForm : null;
  const activeDraft = scanDraft || scanState?.draft || null;

  const [f, setF] = useState(() => {
    if (restoredForm) {
      const amountSource =
        restoredForm.amount !== undefined && restoredForm.amount !== null && String(restoredForm.amount).trim() !== ''
          ? restoredForm.amount
          : restoredForm.originalAmount;
      return {
        ...restoredForm,
        id: undefined,
        category: restoredForm.category || '飲食',
        date: normalizeDate(restoredForm.date) || restoredForm.date || '',
        time: restoredForm.time || restoredForm.receiptTime || '',
        payer: isJointPayer(restoredForm.payer)
          ? JOINT_PAYER
          : restoredForm.payer || newExpensePayerDefault,
        payment: restoredForm.payment || resolvedPaymentDefault,
        amount: amountSource !== undefined && amountSource !== null ? String(amountSource) : '',
        currency: restoredForm.currency || 'JPY',
        store: restoredForm.store || '',
        place: restoredForm.place || restoredForm.location || '',
        assignedTo: restoredForm.assignedTo || defaultAssignee,
        subtotal: restoredForm.subtotal ? String(restoredForm.subtotal) : '',
        tax: restoredForm.tax ? String(restoredForm.tax) : '',
        taxRefund: restoredForm.taxRefund ? String(restoredForm.taxRefund) : '',
        discount: restoredForm.discount ? String(restoredForm.discount) : '',
        note: restoredForm.note || '',
        excludeFromSplit: Object.prototype.hasOwnProperty.call(restoredForm, 'excludeFromSplit')
          ? restoredForm.excludeFromSplit === true
          : DEFAULT_NEW_EXCLUDE_FROM_SPLIT,
        scanned: true,
      };
    }
    if (initial) {
      return {
        ...initial,
        category: initial.category || '飲食',
        date: normalizeDate(initial.date) || '',
        time: initial.time || initial.receiptTime || '',
        payer: isJointPayer(initial.payer) ? JOINT_PAYER : (initial.payer || resolvedPayerDefault),
        payment: initial.payment || resolvedPaymentDefault,
        amount: String(initial.originalAmount),
        subtotal: initial.subtotal ? String(initial.subtotal) : '',
        tax: initial.tax ? String(initial.tax) : '',
        taxRefund: initial.taxRefund ? String(initial.taxRefund) : '',
        discount: initial.discount ? String(initial.discount) : '',
        note: initial.note || '',
        excludeFromSplit: initial.excludeFromSplit === true,
      };
    }
    const baseForm = {
      currency: 'JPY',
      amount: '',
      store: '',
      date: defaultDate || '',
      time: defaultTime(now),
      payer: newExpensePayerDefault,
      payment: resolvedPaymentDefault,
      place: '',
      category: '飲食',
      assignedTo: defaultAssignee,
      subtotal: '',
      tax: '',
      taxRefund: '',
      discount: '',
      note: '',
      scanned: false,
      excludeFromSplit: DEFAULT_NEW_EXCLUDE_FROM_SPLIT,
    };
    if (activeDraft) {
      return scanResultToFormFields(activeDraft, {
        defaultDate,
        now,
        currentForm: baseForm,
        payerDefault: newExpensePayerDefault,
        paymentDefault: resolvedPaymentDefault,
        defaultAssignee,
      });
    }
    return baseForm;
  });
  const [advanced, setAdvanced] = useState(false);
  const [pricingOpen, setPricingOpen] = useState(Boolean(initial || activeDraft || restoredForm));
  useEffect(() => {
    if (activeDraft) setPricingOpen(true);
  }, [activeDraft]);
  const [demoScanned, setDemoScanned] = useState(() => Boolean(startScan && !hasExternalScanner));
  const itemInitial = restoredForm
    ? {
        ...restoredForm,
        id: undefined,
        items: Array.isArray(restoredForm.items)
          ? restoredForm.items
          : Array.isArray(activeDraft?.items)
            ? activeDraft.items
            : [],
        scanned: true,
      }
    : initial;
  const [itemBundle, setItemBundle] = useState(() => {
    const source = resolveReceiptItemSource({
      initial: itemInitial,
      scanDraft: restoredForm ? null : activeDraft,
      scanToken: scanState?.token,
      demoScanned: Boolean(startScan && !hasExternalScanner),
    });
    return {
      identity: source.identity,
      sourceCount: source.items.length,
      drafts: createItemDrafts(source.items, source.identity),
    };
  });
  const [itemErrors, setItemErrors] = useState([]);
  const [itemReveal, setItemReveal] = useState(0);
  const rowSeq = useRef(0);
  const taxRowSeq = useRef(0);
  const composingRef = useRef(0);
  const taxIdentity = restoredForm
    ? `batch:${batchContext?.fileName ?? 'form'}`
    : initial
      ? `edit:${initial.id ?? 'saved'}`
      : `scan:${scanState?.token ?? activeDraft?.id ?? 'manual'}`;
  const taxSource = restoredForm || initial || activeDraft || null;
  const [taxBundle, setTaxBundle] = useState(() => ({
    identity: taxIdentity,
    draft: createIncludedTaxDraft(taxSource),
  }));
  const [taxChip, setTaxChip] = useState(() => deriveInitialTaxChip(taxSource));
  const [userPickedChip, setUserPickedChip] = useState(false);
  const [explicitZeroTax, setExplicitZeroTax] = useState(false);
  const [explicitZeroIncludedTax, setExplicitZeroIncludedTax] = useState(false);
  const [taxErrors, setTaxErrors] = useState([]);
  const [taxReveal, setTaxReveal] = useState(0);

  const set = (k) => (e) => {
    const val = e.target.value;
    if (k === 'tax') {
      setExplicitZeroTax(false);
    }
    setF((s) => ({ ...s, [k]: val }));
  };
  const amt = Number(f.amount) || 0;
  const activeRate = Number(rate) > 0 ? Number(rate) : 0.0526;
  const hkd = f.currency === 'HKD' ? amt : Math.round(amt * activeRate);

  const mockScan = () => {
    setF((s) => ({
      ...s,
      currency: 'JPY',
      amount: '1680',
      store: 'ローソン 河口湖駅前店',
      place: '河口湖',
      category: '飲食',
      scanned: true,
      date: s.date || defaultDate || '',
      time: '13:05',
    }));
    setDemoScanned(true);
  };

  const handleScanClick = () => {
    if (hasExternalScanner) {
      onRequestScan({ date: f.date || defaultDate || '', fromForm: true, currentForm: f });
      return;
    }
    mockScan();
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!startScan || initial || isBatchEdit || restoredForm) return;
    if (hasExternalScanner) {
      onRequestScan({ date: defaultDate || '', fromForm: true, auto: true });
    } else {
      mockScan();
    }
  }, []);

  const appliedTokenRef = useRef(
    !initial && activeDraft ? scanState?.token || activeDraft : null,
  );

  useEffect(() => {
    if (!activeDraft || initial || restoredForm) return;
    const tokenKey = scanState?.token || activeDraft;
    if (appliedTokenRef.current === tokenKey) return;
    appliedTokenRef.current = tokenKey;
    setF((prev) =>
      scanResultToFormFields(activeDraft, {
        defaultDate,
        now,
        currentForm: prev,
        payerDefault: newExpensePayerDefault,
        paymentDefault: resolvedPaymentDefault,
        defaultAssignee,
      }),
    );
  }, [
    activeDraft,
    scanState?.token,
    initial,
    defaultDate,
    now,
    newExpensePayerDefault,
    resolvedPaymentDefault,
    defaultAssignee,
  ]);

  const saveBarRef = useRef(null);
  const catPillRefs = useRef([]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const html = document.documentElement;
    const body = document.body;
    const prevHtml = html.style.scrollPaddingBottom;
    const prevBody = body.style.scrollPaddingBottom;
    html.style.scrollPaddingBottom = '7rem';
    body.style.scrollPaddingBottom = '7rem';
    return () => {
      html.style.scrollPaddingBottom = prevHtml;
      body.style.scrollPaddingBottom = prevBody;
    };
  }, []);

  const ensureFieldAboveSaveBar = (target) => {
    if (!target || typeof window === 'undefined') return;
    if (saveBarRef.current && saveBarRef.current.contains(target)) return;
    const rect = target.getBoundingClientRect?.();
    if (!rect || (rect.width === 0 && rect.height === 0)) return;
    const navEl =
      typeof document !== 'undefined' ? document.querySelector('[data-testid="nav"]') : null;
    const navRect = navEl?.getBoundingClientRect?.();
    const navTop =
      navRect && navRect.height > 0 && navRect.top > 0 ? navRect.top : window.innerHeight - 68;
    const barRect = saveBarRef.current?.getBoundingClientRect?.();
    const barPos =
      saveBarRef.current && typeof window.getComputedStyle === 'function'
        ? window.getComputedStyle(saveBarRef.current).position
        : '';
    const isFloatingBar = barPos === 'fixed' || barPos === 'sticky';
    const bottomLimit =
      isFloatingBar && barRect && barRect.top > 0 ? Math.min(barRect.top, navTop) : navTop;
    const safeBottom = bottomLimit - 16;
    const safeTop = 76;
    if (rect.bottom > safeBottom) {
      try {
        window.scrollBy({ top: rect.bottom - safeBottom, behavior: 'auto' });
      } catch {
        // Ignore unimplemented window.scrollBy in test environments
      }
    } else if (rect.top < safeTop) {
      try {
        window.scrollBy({ top: rect.top - safeTop, behavior: 'auto' });
      } catch {
        // Ignore unimplemented window.scrollBy in test environments
      }
    }
  };

  const handleFocusCapture = (e) => {
    const target = e.target;
    ensureFieldAboveSaveBar(target);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => ensureFieldAboveSaveBar(target));
    }
  };

  const blockReason = saveBlockReason({ amount: f.amount, store: f.store, t });
  const valid = !blockReason;
  const field =
    'min-h-11 w-full rounded-sm border border-ink-soft bg-paper px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-route focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route';
  const label = 'mb-1 block font-hand text-sm font-bold text-ink-soft';
  const displayCategory = (cat) => t(`categories.${cat}`, { defaultValue: cat });
  const categoryOptions =
    f.category && !REF_CATEGORIES.includes(f.category)
      ? [...REF_CATEGORIES, f.category]
      : REF_CATEGORIES;
  const selectedCatIdx = categoryOptions.indexOf(f.category);
  const rovingCatIndex = selectedCatIdx >= 0 ? selectedCatIdx : 0;

  const submit = (e) => {
    if (e) e.preventDefault();
    if (composingRef.current > 0) return;
    const effectiveItemDrafts = isUntouchedBlankManualDrafts(itemBundle.drafts, itemSource.identity)
      ? []
      : itemBundle.drafts;
    const committed = commitItemDrafts(effectiveItemDrafts, { sourceCount: itemBundle.sourceCount });
    const activeTaxDraft = taxBundle.identity === taxIdentity ? taxBundle.draft : createIncludedTaxDraft(taxSource);
    const taxCommit = commitIncludedTaxDraft(activeTaxDraft);
    if (!committed.ok || !taxCommit.ok) {
      if (!committed.ok) {
        setItemErrors(committed.errors);
        setItemReveal((count) => count + 1);
      }
      if (!taxCommit.ok) {
        setPricingOpen(true);
        setTaxErrors(taxCommit.errors);
        setTaxReveal((count) => count + 1);
      }
      return;
    }
    if (itemErrors.length) setItemErrors([]);
    if (taxErrors.length) setTaxErrors([]);
    if (!valid) return;
    allowLeave();
    const shouldForceZeroTax =
      explicitZeroTax ||
      (Boolean(initial) &&
        Number(initial.tax) !== 0 &&
        String(f.tax ?? '').trim() === '');
    const payload = {
      ...f,
      ...(shouldForceZeroTax ? { tax: 0 } : {}),
      originalAmount: amt,
      hkdAmount: hkd,
      store: f.store.trim(),
      time: f.time || '',
      payer: isJointPayer(f.payer) ? JOINT_PAYER : f.payer,
      payment: f.payment,
      excludeFromSplit: f.excludeFromSplit === true,
    };
    if (committed.dirty) payload.items = committed.items;
    else if (isBatchEdit) {
      if (Array.isArray(f.items)) payload.items = f.items;
      else if (restoredForm && Array.isArray(restoredForm.items)) payload.items = restoredForm.items;
      else if (Array.isArray(activeDraft?.items)) payload.items = activeDraft.items;
    }
    if (explicitZeroIncludedTax) {
      payload.includedTaxAmount = 0;
      payload.includedTaxBreakdown = [];
    } else if (Object.prototype.hasOwnProperty.call(taxCommit.patch, 'includedTaxAmount')) {
      payload.includedTaxAmount = taxCommit.patch.includedTaxAmount;
    } else {
      delete payload.includedTaxAmount;
    }
    if (!explicitZeroIncludedTax) {
      if (Object.prototype.hasOwnProperty.call(taxCommit.patch, 'includedTaxBreakdown')) {
        payload.includedTaxBreakdown = taxCommit.patch.includedTaxBreakdown;
      } else {
        delete payload.includedTaxBreakdown;
      }
    }
    if (isBatchEdit) {
      delete payload.id;
    }
    onSave(payload);
  };

  const stageAndBack = () => {
    if (composingRef.current > 0) return;
    const effectiveItemDrafts = isUntouchedBlankManualDrafts(itemBundle.drafts, itemSource.identity)
      ? []
      : itemBundle.drafts;
    const committed = commitItemDrafts(effectiveItemDrafts, { sourceCount: itemBundle.sourceCount });
    const activeTaxDraft = taxBundle.identity === taxIdentity ? taxBundle.draft : createIncludedTaxDraft(taxSource);
    const taxCommit = commitIncludedTaxDraft(activeTaxDraft);
    if (!committed.ok || !taxCommit.ok) {
      if (!committed.ok) {
        setItemErrors(committed.errors);
        setItemReveal((count) => count + 1);
      }
      if (!taxCommit.ok) {
        setPricingOpen(true);
        setTaxErrors(taxCommit.errors);
        setTaxReveal((count) => count + 1);
      }
      return;
    }
    if (itemErrors.length) setItemErrors([]);
    if (taxErrors.length) setTaxErrors([]);
    if (!valid) return;
    const shouldForceZeroTax =
      explicitZeroTax ||
      (Boolean(initial) &&
        Number(initial.tax) !== 0 &&
        String(f.tax ?? '').trim() === '');
    const payload = {
      ...f,
      ...(shouldForceZeroTax ? { tax: 0 } : {}),
      originalAmount: amt,
      hkdAmount: hkd,
      store: f.store.trim(),
      time: f.time || '',
      payer: isJointPayer(f.payer) ? JOINT_PAYER : f.payer,
      payment: f.payment,
      excludeFromSplit: f.excludeFromSplit === true,
      scanned: true,
    };
    if (committed.dirty) payload.items = committed.items;
    else if (Array.isArray(f.items)) payload.items = f.items;
    else if (restoredForm && Array.isArray(restoredForm.items)) payload.items = restoredForm.items;
    else if (Array.isArray(activeDraft?.items)) payload.items = activeDraft.items;
    if (explicitZeroIncludedTax) {
      payload.includedTaxAmount = 0;
      payload.includedTaxBreakdown = [];
    } else if (Object.prototype.hasOwnProperty.call(taxCommit.patch, 'includedTaxAmount')) {
      payload.includedTaxAmount = taxCommit.patch.includedTaxAmount;
    } else {
      delete payload.includedTaxAmount;
    }
    if (!explicitZeroIncludedTax) {
      if (Object.prototype.hasOwnProperty.call(taxCommit.patch, 'includedTaxBreakdown')) {
        payload.includedTaxBreakdown = taxCommit.patch.includedTaxBreakdown;
      } else {
        delete payload.includedTaxBreakdown;
      }
    }
    delete payload.id;
    batchContext?.onStageAndBack?.(payload);
  };

  const onDraftsChange = (drafts) => {
    setItemBundle((current) => ({ ...current, drafts }));
    setItemErrors((existing) => {
      if (!existing.length) return existing;
      return commitItemDrafts(drafts, { sourceCount: itemBundle.sourceCount }).errors;
    });
  };

  const eyebrow = isBatchEdit
    ? t('notebook.addForm.batchEyebrow', {
        index: batchContext?.index ?? 1,
        total: batchContext?.total ?? 1,
      })
    : t('notebook.addForm.eyebrow');
  const pageTitle = isBatchEdit
    ? t('notebook.addForm.batchTitle')
    : initial
      ? t('notebook.addForm.editTitle')
      : t('notebook.addForm.addTitle');
  const itemSource = resolveReceiptItemSource({
    initial: itemInitial,
    scanDraft: restoredForm ? null : activeDraft,
    scanToken: scanState?.token,
    demoScanned: Boolean(demoScanned),
  });
  if (itemBundle.identity !== itemSource.identity) {
    setItemBundle({
      identity: itemSource.identity,
      sourceCount: itemSource.items.length,
      drafts: createItemDrafts(itemSource.items, itemSource.identity),
    });
    if (itemErrors.length) setItemErrors([]);
  }
  if (taxBundle.identity !== taxIdentity) {
    setTaxBundle({ identity: taxIdentity, draft: createIncludedTaxDraft(taxSource) });
    setTaxChip(deriveInitialTaxChip(taxSource));
    setUserPickedChip(false);
    setExplicitZeroTax(false);
    setExplicitZeroIncludedTax(false);
    if (taxErrors.length) setTaxErrors([]);
  }
  const taxDraft = taxBundle.identity === taxIdentity ? taxBundle.draft : createIncludedTaxDraft(taxSource);
  const receiptTypeEvidence = String(
    restoredForm?.receiptType || initial?.receiptType || (!initial && activeDraft?.receiptType) || '',
  ).trim();
  const isExclusiveMode = taxChip === 'exclusive';
  const isExemptMode = taxChip === 'exempt';
  const subtotalLabel = isExclusiveMode
    ? t('notebook.addForm.subtotalExclusiveLabel')
    : isExemptMode
      ? t('notebook.addForm.subtotalPlainLabel')
      : t('notebook.addForm.subtotalInclusiveLabel');
  const showIncludedTaxInput =
    taxChip !== 'exclusive' && taxChip !== 'exempt' && (taxChip === 'included' || Boolean(taxSource));
  const showOuterTaxInput = taxChip !== 'exempt' && (taxChip === 'exclusive' || Boolean(taxSource));
  const handleSelectTaxChip = (chip) => {
    const nextChip = taxChip === chip ? null : chip;
    setTaxChip(nextChip);
    setUserPickedChip(true);
    if (nextChip === 'included') {
      setExplicitZeroTax(true);
      setExplicitZeroIncludedTax(false);
      setF((s) => ({ ...s, tax: 0 }));
      setTaxBundle((current) => {
        const prevText = String(current.draft?.amount?.text ?? '').trim();
        const shouldBlank = explicitZeroIncludedTax && prevText === '0';
        return {
          ...current,
          identity: taxIdentity,
          draft: shouldBlank
            ? { ...current.draft, amount: { text: '', mode: 'unknown' } }
            : current.draft,
        };
      });
    } else if (nextChip === 'exclusive') {
      setExplicitZeroTax(false);
      setExplicitZeroIncludedTax(true);
      setF((s) => ({ ...s, tax: s.tax === 0 || s.tax === '0' ? '' : s.tax }));
      setTaxBundle((current) => ({
        ...current,
        identity: taxIdentity,
        draft: {
          amount: { text: '0', mode: 'edited' },
          rows: [],
          rowsTouched: Array.isArray(current.draft?.rows) && current.draft.rows.length > 0 ? true : Boolean(current.draft?.rowsTouched),
        },
      }));
      if (taxErrors.length) setTaxErrors([]);
    } else {
      setExplicitZeroTax(true);
      setExplicitZeroIncludedTax(true);
      setF((s) => ({ ...s, tax: 0 }));
      setTaxBundle((current) => ({
        ...current,
        identity: taxIdentity,
        draft: {
          amount: { text: '0', mode: 'edited' },
          rows: [],
          rowsTouched: Array.isArray(current.draft?.rows) && current.draft.rows.length > 0 ? true : Boolean(current.draft?.rowsTouched),
        },
      }));
      if (taxErrors.length) setTaxErrors([]);
    }
  };
  const paidFormula = {
    subtotal: f.subtotal,
    tax: f.tax,
    taxRefund: f.taxRefund,
    discount: f.discount,
    paidAmount: f.amount,
    includedTaxAmount: readIncludedTaxDisplayAmount(taxDraft),
    receiptType: receiptTypeEvidence,
  };
  const editableItems = true;
  const activeItemDrafts =
    itemBundle.identity === itemSource.identity
      ? itemBundle.drafts
      : createItemDrafts(itemSource.items, itemSource.identity);
  const billAssigneeNormalized = normalizeBillAssignee(f.assignedTo);
  const hasPerItemAssignee = activeItemDrafts.some(
    (row) =>
      row.kind === 'edit' &&
      itemAssigneeChoice(row.fields?.assignedTo?.text, f.assignedTo) !== billAssigneeNormalized,
  );
  const nextRowKey = () => {
    rowSeq.current += 1;
    const prefix = String(itemSource.identity).replace(/[^A-Za-z0-9_-]/g, '-') || 'items';
    return `${prefix}-new-${rowSeq.current}`;
  };

  const assignWholeBillSpending = (person) => {
    setF((s) => ({ ...s, assignedTo: person }));
  };

  const [discardOpen, setDiscardOpen] = useState(false);
  const formSnapshot = JSON.stringify({
    f,
    items: activeItemDrafts,
    taxChip,
    taxDraft,
  });
  const baselineRef = useRef(null);
  if (baselineRef.current == null) baselineRef.current = formSnapshot;
  const formDirty = formSnapshot !== baselineRef.current;

  useEffect(() => {
    setAddFormDirty(formDirty);
    setLeavePromptHandler(() => setDiscardOpen(true));
    return () => {
      setAddFormDirty(false);
      setLeavePromptHandler(null);
    };
  }, [formDirty]);

  const requestFormLeave = () => {
    requestLeave(() => {
      allowLeave();
      onCancel?.();
    });
  };

  return (
    <form
      onSubmit={submit}
      onFocusCapture={handleFocusCapture}
      data-testid="expense-form"
      className="w-full max-w-full min-w-0 overflow-x-hidden space-y-3.5 px-4 pb-6 pt-4 scroll-pb-28 lg:mx-auto lg:max-w-2xl"
      style={{ scrollPaddingBottom: '7rem' }}
    >
      <div className="relative flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          data-testid="back"
          aria-label={isBatchEdit ? t('notebook.addForm.batchBackToList') : t('notebook.addForm.backAria')}
          onClick={() => {
            if (isBatchEdit) {
              batchContext?.onBackToBatch?.();
              return;
            }
            requestFormLeave();
          }}
          className="jr-btn-paper inline-flex h-11 w-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-sm p-0 text-ink transition-colors hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
        >
          {Icon.back('h-5 w-5')}
        </button>
        <div className="min-w-0 flex-1">
          {eyebrow && (isBatchEdit || eyebrow !== pageTitle) && (
            <p
              data-testid={isBatchEdit ? 'form-batch-eyebrow' : undefined}
              className="truncate font-hand text-xs font-bold tracking-wider text-ink-soft"
            >
              {eyebrow}
            </p>
          )}
          <h1 className="truncate font-hand text-xl font-bold leading-tight tracking-wider text-ink sm:text-2xl">
            {pageTitle}
          </h1>
        </div>
      </div>

      {!initial && !isBatchEdit && (
        <div className="relative min-w-0">
          <button
            type="button"
            data-testid="form-scan"
            onClick={handleScanClick}
            className="jr-paper flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-sm border border-dashed border-ink-soft/65 bg-paper px-3 py-2.5 text-left transition-colors hover:bg-paper-shade/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
          >
            <WashBlob tone="wheat" shape={1} className="h-9 w-9 shrink-0">
              <JournalIcon name="camera" className="h-5 w-5 text-ink" />
            </WashBlob>
            <span className="min-w-0 flex-1">
              <span className="block break-words font-hand text-sm font-bold text-ink">
                {t('notebook.addForm.scanTitle')}
              </span>
              <span
                data-testid="form-scan-status"
                className={`mt-0.5 block break-words text-meta leading-snug ${
                  scanState?.status === 'error' ? 'font-semibold text-stamp' : 'text-ink-muted'
                }`}
              >
                {scanState?.message ||
                  (activeDraft ? t('notebook.scan.ready') : '') ||
                  (demoScanned ? t('notebook.addForm.scanDemoReady') : '') ||
                  t('notebook.addForm.scanHint')}
              </span>
            </span>
          </button>
        </div>
      )}

      {/* Card 1: Amount & currency first */}
      <div className="jr-taped-card jr-stuck-slip relative min-w-0 space-y-3 bg-paper p-3.5">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 pb-0.5">
          <WashiLabel tone="kraft" tilt={-1}>
            {t('notebook.addForm.amountTitle')}
          </WashiLabel>
          <span className="whitespace-nowrap font-display text-meta font-bold tabular-nums text-route">
            ≈ {formatAccountingAmount(hkd, accountingCurrency)}
          </span>
        </div>
        <div className="grid min-w-0 grid-cols-2 gap-3">
          <div className="min-w-0">
            <label htmlFor="ref-currency" className={label}>
              {t('notebook.addForm.currencyLabel')}
            </label>
            <select
              id="ref-currency"
              aria-label={t('notebook.addForm.currencyAria')}
              value={f.currency}
              onChange={set('currency')}
              className={field}
            >
              <option value="JPY">{t('notebook.addForm.currencyJPY')}</option>
              <option value="HKD">{t('notebook.addForm.currencyHKD')}</option>
              {f.currency && f.currency !== 'JPY' && f.currency !== 'HKD' && (
                <option value={f.currency}>{f.currency}</option>
              )}
            </select>
          </div>
          <div className="min-w-0">
            <label htmlFor="ref-amount" className={label}>
              {t('notebook.addForm.amountPaidLabel')}
            </label>
            <input
              id="ref-amount"
              data-testid="form-amount"
              aria-label={t('notebook.addForm.amountAria')}
              inputMode="decimal"
              value={f.amount}
              onChange={set('amount')}
              placeholder="0"
              className={`${field} font-display text-lg font-bold tabular-nums`}
            />
          </div>
        </div>

      </div>

      {/* Primary transaction information */}
      <div className="jr-taped-card jr-stuck-slip relative min-w-0 space-y-3 bg-paper p-3.5">
        <div className="flex min-w-0 items-center justify-between gap-2 pb-0.5">
          <WashiLabel tone="kraft" tilt={-1}>
            {t('notebook.addForm.basicTitle')}
          </WashiLabel>
        </div>

        <div>
          <label htmlFor="ref-store" className={label}>
            {t('notebook.addForm.storeLabel')}
          </label>
          <input
            id="ref-store"
            className={field}
            value={f.store}
            onChange={set('store')}
            placeholder={t('notebook.addForm.storePlaceholder')}
            autoComplete="off"
          />
        </div>

        <div className="flex min-w-0 items-end gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex h-7 items-center justify-between">
              <label htmlFor="ref-date" className="font-hand text-sm font-bold text-ink-soft">
                {t('notebook.addForm.dateLabel')}
              </label>
              {f.date && (
                <button
                  type="button"
                  data-testid="form-clear-date"
                  onClick={() => setF((s) => ({ ...s, date: '' }))}
                  className="-my-2 inline-flex min-h-11 min-w-11 items-center justify-center whitespace-nowrap rounded-sm px-2 font-hand text-meta font-bold text-route hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
                >
                  {t('notebook.addForm.clearDate')}
                </button>
              )}
            </div>
            <div className={`${field} relative flex min-h-[46px] items-center justify-between`}>
              <span
                className={
                  f.date
                    ? 'whitespace-nowrap font-display tabular-nums text-ink'
                    : 'whitespace-nowrap text-ink-muted'
                }
              >
                {formatNotebookDate(f.date, { t, lang: activeI18n.language })}
              </span>
              <span className="text-ink-muted">{Icon.calendar('h-4 w-4')}</span>
              <input
                id="ref-date"
                type="date"
                value={f.date}
                onChange={set('date')}
                className="absolute inset-0 h-full min-h-11 w-full cursor-pointer opacity-0"
                aria-label={t('notebook.addForm.dateLabel')}
              />
            </div>
          </div>

          <div className="w-28 shrink-0">
            <div className="mb-1 flex h-7 items-center">
              <label htmlFor="ref-time" className="font-hand text-sm font-bold text-ink-soft">
                {t('notebook.addForm.timeLabel')}
              </label>
            </div>
            <div className={`${field} relative flex min-h-[46px] w-28 items-center justify-between`}>
              <span
                className={
                  f.time
                    ? 'whitespace-nowrap font-display tabular-nums text-ink'
                    : 'whitespace-nowrap font-display tabular-nums text-ink-muted'
                }
              >
                {f.time || '--:--'}
              </span>
              <span className="text-ink-muted">{Icon.clock('h-4 w-4')}</span>
              <input
                id="ref-time"
                data-testid="form-time"
                type="time"
                value={f.time || ''}
                onChange={set('time')}
                className="absolute inset-0 h-full min-h-11 w-full cursor-pointer opacity-0"
                aria-label={t('notebook.addForm.timeLabel')}
              />
            </div>
          </div>
        </div>

        <div>
          <label htmlFor="ref-place" className={label}>
            {t('notebook.addForm.placeLabel')}
          </label>
          <input
            id="ref-place"
            className={field}
            value={f.place}
            onChange={set('place')}
            placeholder={t('notebook.addForm.placePlaceholder')}
            autoComplete="off"
          />
        </div>

        <div>
          <span id="ref-cat-label" className={label}>
            {t('notebook.addForm.categoryLabel')}
          </span>
          <div
            data-testid="form-category-pills"
            role="radiogroup"
            aria-labelledby="ref-cat-label"
            className="flex flex-wrap gap-1.5 pt-0.5"
          >
            {categoryOptions.map((c, idx) => {
              const active = f.category === c;
              const washTone = CATEGORY_WASH_TONE[c] || 'leaf';
              const washShape = CATEGORY_WASH_SHAPE[c] || 1;
              return (
                <button
                  key={c}
                  ref={(el) => {
                    catPillRefs.current[idx] = el;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  tabIndex={idx === rovingCatIndex ? 0 : -1}
                  data-testid={`form-cat-${c}`}
                  onClick={() => setF((s) => ({ ...s, category: c }))}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                      e.preventDefault();
                      const nextIdx = (idx + 1) % categoryOptions.length;
                      const nextCat = categoryOptions[nextIdx];
                      setF((s) => ({ ...s, category: nextCat }));
                      catPillRefs.current[nextIdx]?.focus();
                    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                      e.preventDefault();
                      const prevIdx = (idx - 1 + categoryOptions.length) % categoryOptions.length;
                      const prevCat = categoryOptions[prevIdx];
                      setF((s) => ({ ...s, category: prevCat }));
                      catPillRefs.current[prevIdx]?.focus();
                    } else if (e.key === ' ' || e.key === 'Spacebar' || e.key === 'Enter') {
                      e.preventDefault();
                      setF((s) => ({ ...s, category: c }));
                    }
                  }}
                  className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-sm border px-3 py-1.5 font-hand text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route ${
                    active
                      ? 'border-tape-navy bg-route-soft/80 text-route ring-1 ring-tape-navy'
                      : 'border-ink-soft/45 bg-paper text-ink hover:bg-paper-shade'
                  }`}
                >
                  <WashBlob tone={washTone} shape={washShape} className="h-6 w-6 shrink-0">
                    <JournalIcon name={c} className="h-3.5 w-3.5 text-ink" />
                  </WashBlob>
                  <span>{displayCategory(c)}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-sm border border-dashed border-ink-soft/35 bg-paper-shade/30 px-3 py-2">
          <SpendAssignControl
            people={people}
            selected={f.assignedTo}
            mixed={hasPerItemAssignee}
            groupId="ref-who"
            testIdPrefix="form-spend-assign"
            onSelect={assignWholeBillSpending}
          />
          {hasPerItemAssignee && (
            <p data-testid="form-assign-hint" className="m-0 mt-1 font-hand text-xs text-ink-muted">
              {t('notebook.receiptItems.billAssigneeHint')}
            </p>
          )}
        </div>
      </div>

      {/* Payment and ownership are primary transaction fields. */}
      <div className="jr-taped-card relative min-w-0 space-y-3 bg-paper p-3.5">
        {(payers.length > 0 || isJointPayer(f.payer)) && (
          <div className="flex min-w-0 items-center justify-between gap-2 pt-0.5">
            <span className="shrink-0 whitespace-nowrap font-hand text-sm font-bold text-ink-soft">
              {t('notebook.addForm.payerLabel')}
            </span>
            <div
              className="flex min-w-0 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              role="group"
              aria-label={t('notebook.addForm.payerLabel')}
            >
              {payers.map((name) => {
                const active = f.payer === name;
                return (
                  <button
                    key={name}
                    type="button"
                    data-testid={`form-payer-${name}`}
                    aria-pressed={active}
                    onClick={() => setF((s) => ({ ...s, payer: name }))}
                    className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-sm border px-3.5 py-1.5 font-hand text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route ${
                      active
                        ? 'border-ink-soft bg-tape-navy text-paper'
                        : 'border-ink-soft/45 bg-paper text-ink hover:bg-paper-shade'
                    }`}
                  >
                    {name}
                  </button>
                );
              })}
              {(payers.length >= 2 || isJointPayer(f.payer)) && (
                <button
                  type="button"
                  data-testid={`form-payer-${JOINT_PAYER}`}
                  aria-pressed={isJointPayer(f.payer)}
                  onClick={() => setF((s) => ({ ...s, payer: JOINT_PAYER }))}
                  className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-sm border px-3.5 py-1.5 font-hand text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route ${
                    isJointPayer(f.payer)
                      ? 'border-ink-soft bg-tape-navy text-paper'
                      : 'border-ink-soft/45 bg-paper text-ink hover:bg-paper-shade'
                  }`}
                >
                  {t('notebook.addForm.jointPayer')}
                </button>
              )}
            </div>
          </div>
        )}

        {(payers.length >= 2 || f.excludeFromSplit === true) && (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="shrink-0 whitespace-nowrap font-hand text-sm font-bold text-ink-soft">
              {t('notebook.expenseCard.splitConcept')}
            </span>
            <button
              type="button"
              data-testid="exclude-from-split-toggle"
              aria-pressed={f.excludeFromSplit === true}
              onClick={() => setF((s) => ({ ...s, excludeFromSplit: s.excludeFromSplit !== true }))}
              className={`inline-flex min-h-11 min-w-11 items-center justify-center whitespace-nowrap rounded-sm border px-3 py-1.5 font-hand text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route ${
                f.excludeFromSplit === true
                  ? 'border-ink-soft bg-tape-navy text-paper'
                  : 'border-ink-soft/45 bg-paper text-ink hover:bg-paper-shade'
              }`}
            >
              {f.excludeFromSplit === true
                ? t('notebook.addForm.excludeFromSplit')
                : t('notebook.addForm.includeInSplit')}
            </button>
          </div>
        )}

        <div className="flex min-w-0 items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap font-hand text-sm font-bold text-ink-soft">
            {t('notebook.addForm.paymentMethodLabel')}
          </span>
          <div
            className="inline-flex items-center gap-1.5"
            role="group"
            aria-label={t('notebook.addForm.paymentMethodLabel')}
          >
            {[
              { id: 'cash', label: t('notebook.addForm.payCash'), testid: 'form-pay-cash' },
              { id: 'card', label: t('notebook.addForm.payCard'), testid: 'form-pay-card' },
            ].map((opt) => {
              const active = f.payment === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={opt.testid}
                  aria-pressed={active}
                  onClick={() => setF((s) => ({ ...s, payment: opt.id }))}
                  className={`inline-flex min-h-11 min-w-11 items-center justify-center whitespace-nowrap rounded-sm border px-3.5 py-1.5 font-hand text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route ${
                    active
                      ? 'border-ink-soft bg-tape-navy text-paper'
                      : 'border-ink-soft/45 bg-paper text-ink hover:bg-paper-shade'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Optional receipt accounting is grouped after the primary fields. */}
      <div className="jr-taped-card relative min-w-0 space-y-3 bg-paper p-3.5">
        <details
          open={pricingOpen}
          onToggle={(event) => setPricingOpen(event.currentTarget.open)}
          className="jr-pricing-details"
        >
          <summary
            data-testid="tax-section-toggle"
            aria-expanded={pricingOpen}
            onClick={(event) => {
              event.preventDefault();
              setPricingOpen((open) => !open);
            }}
            className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-hand text-sm font-bold text-route"
          >
            <span>{t('notebook.addForm.pricingDetails')}</span>
            <Chevron open={pricingOpen} />
          </summary>
          {pricingOpen && (
            <div className="mt-2.5 min-w-0 space-y-3">
              <div
                role="group"
                aria-label={t('notebook.addForm.taxModeGroupAria')}
                data-testid="tax-mode-group"
                className="flex min-w-0 flex-wrap items-center gap-1.5"
              >
                {[
                  { id: 'included', label: t('notebook.addForm.taxChipIncluded'), testId: 'tax-mode-included' },
                  { id: 'exclusive', label: t('notebook.addForm.taxChipExclusive'), testId: 'tax-mode-exclusive' },
                  { id: 'exempt', label: t('notebook.addForm.taxChipExempt'), testId: 'tax-mode-exempt' },
                ].map((chip) => {
                  const active = taxChip === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      data-testid={chip.testId}
                      aria-pressed={active}
                      onClick={() => handleSelectTaxChip(chip.id)}
                      className={`inline-flex min-h-10 items-center justify-center whitespace-nowrap rounded-sm border px-3 py-1.5 font-hand text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route ${
                        active
                          ? 'border-route bg-route text-paper'
                          : 'border-ink-soft/45 bg-paper text-ink hover:bg-paper-shade'
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>

              {showIncludedTaxInput && (
                <IncludedTaxSection
                  key={`included:${taxIdentity}`}
                  draft={taxDraft}
                  currency={f.currency}
                  errors={taxErrors}
                  revealToken={taxReveal}
                  onChange={(draft) => {
                    setExplicitZeroIncludedTax(false);
                    setTaxBundle((current) => ({ ...current, identity: taxIdentity, draft }));
                    setTaxErrors((existing) => (existing.length ? commitIncludedTaxDraft(draft).errors : existing));
                  }}
                  nextRowKey={() => {
                    taxRowSeq.current += 1;
                    return `included-tax-new-${taxRowSeq.current}`;
                  }}
                  composingRef={composingRef}
                />
              )}

              <div className="grid min-w-0 grid-cols-2 gap-2">
                <div className="min-w-0">
                  <label htmlFor="ref-subtotal" className={label}>
                    {subtotalLabel}
                  </label>
                  <input
                    id="ref-subtotal"
                    type="number"
                    value={f.subtotal}
                    onChange={set('subtotal')}
                    className={`${field} font-display tabular-nums`}
                  />
                </div>
                {showOuterTaxInput && (
                  <div className="min-w-0">
                    <label htmlFor="ref-tax" className={label}>
                      {t('notebook.addForm.taxLabel')}
                    </label>
                    <input
                      id="ref-tax"
                      type="number"
                      value={f.tax}
                      onChange={set('tax')}
                      className={`${field} font-display tabular-nums`}
                    />
                  </div>
                )}
                <div className="min-w-0">
                  <label htmlFor="ref-refund" className={label}>
                    {t('notebook.addForm.taxRefundLabel')}
                  </label>
                  <input
                    id="ref-refund"
                    type="number"
                    value={f.taxRefund}
                    onChange={set('taxRefund')}
                    className={`${field} font-display tabular-nums`}
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="ref-discount" className={label}>
                    {t('notebook.addForm.discountLabel')}
                  </label>
                  <input
                    id="ref-discount"
                    type="number"
                    value={f.discount}
                    onChange={set('discount')}
                    className={`${field} font-display tabular-nums`}
                  />
                </div>
              </div>

              <PaidAmountFormula
                surface={initial ? 'edit' : activeDraft ? 'scan' : 'advanced'}
                {...paidFormula}
              />
            </div>
          )}
        </details>

        <ReceiptItemsDisclosure
          key={itemSource.identity}
          items={itemSource.items}
          currency={itemSource.currency || f.currency}
          paidAmount={f.amount}
          scanned={itemSource.scanned}
          identity={itemSource.identity}
          editable={editableItems}
          drafts={activeItemDrafts}
          onDraftsChange={onDraftsChange}
          nextRowKey={nextRowKey}
          errors={itemErrors}
          revealToken={itemReveal}
          composingRef={composingRef}
          people={people}
          billAssignedTo={f.assignedTo}
          defaultOpen={Boolean(initial && Array.isArray(itemSource.items) && itemSource.items.length > 0)}
        />

        <div className="rounded-sm border border-ink-soft/45 bg-paper">
          <button
            type="button"
            aria-expanded={advanced}
            onClick={() => setAdvanced((v) => !v)}
            className="flex min-h-11 w-full items-center justify-between px-3 py-2.5 text-left font-hand text-sm font-bold text-ink-soft transition-colors hover:bg-paper-shade/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-route"
          >
            <span>{t('notebook.addForm.noteLabel')}</span>
            <span className={`transition-transform ${advanced ? 'rotate-180' : ''}`}>
              {Icon.chevDown('h-3.5 w-3.5')}
            </span>
          </button>
          {advanced && (
            <div className="space-y-2 border-t border-dashed border-ink-soft/35 px-3 pb-3 pt-2">
              <div>
                <label htmlFor="ref-note2" className="mb-0.5 block font-hand text-meta text-ink-muted">
                  {t('notebook.addForm.noteLabel')}
                </label>
                <textarea
                  id="ref-note2"
                  rows={2}
                  className={`${field} resize-none`}
                  value={f.note}
                  onChange={set('note')}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {discardOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-6 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={t('notebook.addForm.discardTitle')}
          data-testid="form-discard-dialog"
        >
          <div className="w-full max-w-xs rounded-sm border border-ink-soft/60 bg-paper p-4 shadow-xl">
            <p className="font-hand text-base font-bold text-ink">{t('notebook.addForm.discardTitle')}</p>
            <p className="mt-1 break-words text-sm text-ink-soft">{t('notebook.addForm.discardBody')}</p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                data-testid="form-discard-stay"
                onClick={() => {
                  cancelLeave();
                  setDiscardOpen(false);
                }}
                className="jr-btn-paper min-h-11 flex-1 whitespace-nowrap rounded-sm py-2.5 font-hand text-sm font-bold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
              >
                {t('notebook.addForm.discardStay')}
              </button>
              <button
                type="button"
                data-testid="form-discard-confirm"
                onClick={() => {
                  setDiscardOpen(false);
                  confirmLeave();
                }}
                className="jr-btn-navy min-h-11 flex-1 whitespace-nowrap rounded-sm py-2.5 font-hand text-sm font-bold text-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
              >
                {t('notebook.addForm.discardLeave')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-flow save bar at the bottom of the form content (above BottomNav on mobile) */}
      <div
        ref={saveBarRef}
        data-testid="form-save-bar"
        className="jr-taped-card relative min-w-0 bg-paper px-3.5 py-3"
      >
        {blockReason && (
          <p
            data-testid="form-save-hint"
            className="mb-2 text-center font-hand text-meta font-semibold text-ink-muted"
          >
            {blockReason}
          </p>
        )}
        <div className="flex min-w-0 items-center gap-2.5">
          {isBatchEdit ? (
            <button
              type="button"
              data-testid="form-batch-stage"
              onClick={stageAndBack}
              disabled={!valid}
              className="jr-btn-paper inline-flex h-11 min-h-11 min-w-0 flex-1 items-center justify-center truncate whitespace-nowrap rounded-sm px-3 py-2 font-hand text-sm font-bold text-ink transition-colors hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route disabled:pointer-events-none disabled:opacity-50"
            >
              {t('notebook.addForm.batchStageBack')}
            </button>
          ) : (
            <button
              type="button"
              data-testid="form-cancel"
              onClick={requestFormLeave}
              className="jr-btn-paper inline-flex h-11 min-h-11 min-w-11 flex-1 items-center justify-center whitespace-nowrap rounded-sm px-4 py-2.5 font-hand text-sm font-bold text-ink transition-colors hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
            >
              {t('notebook.addForm.cancel')}
            </button>
          )}
          <button
            type="submit"
            data-testid="form-save"
            disabled={!valid}
            className="jr-btn-navy inline-flex h-11 min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 truncate whitespace-nowrap rounded-sm px-3 py-2 font-hand text-sm font-bold text-paper transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route disabled:pointer-events-none disabled:opacity-50"
          >
            {Icon.check('h-4 w-4 shrink-0')}
            <span className="truncate">{isBatchEdit ? t('notebook.addForm.batchSaveOne') : t('notebook.addForm.save')}</span>
          </button>
        </div>
      </div>
    </form>
  );
}
