import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import {
  applyUndo,
  defaultPayer,
  isReservedPersonName,
  nextExpensePayer,
  parseRate,
  resolveToday,
  setTripDates,
} from '../proto/ref/refRules';
import { useApp } from '../store/AppContext';
import { normalizeUiLanguage } from '../utils/locale';
import { createSyncToastLimiter } from '../utils/syncNotice';
import { getTripCurrencyCode } from '../utils/tripMoney';
import { applyCalendarImport } from './importCalendar';
import NotebookApp from './NotebookApp';
import { buildAccountView } from './accountView';
import {
  adaptTripForNotebook,
  mergeDayPatch,
  preparePersistedExpense,
  refRateToForeignPerHome,
  tripRate,
} from './tripRate';
import { assignExpenseItems, assignWholeBill } from '../proto/ref/refShares';
import { routeScannedSave, useReceiptScan } from './useReceiptScan';

function useOptionalAuth() {
  try {
    return useAuth();
  } catch {
    return { session: null, user: null };
  }
}

/**
 * Authenticated notebook shell: bridges `useApp()` real store state, writers,
 * and the production AI receipt scan pipeline into `NotebookApp`.
 */
export default function NotebookShell() {
  const { t } = useTranslation();
  const { session, user, signOut } = useOptionalAuth();
  const {
    trips,
    currentTrip,
    currentTripId,
    createTrip,
    switchTrip,
    updateTrip,
    resetAccountTrialData,
    commitCalendarImport,
    expenses,
    setExpenses,
    addExpense,
    updateExpense,
    removeExpense,
    addSettlement,
    updateSettlement,
    removeSettlement,
    resolveDuplicateConflicts,
    replaceUndo,
    undoLastReplace,
    people,
    setPeople,
    renamePerson,
    removePersonWithReassign,
    exchangeRates,
    homeCurrencyCode,
    tripCurrency,
    defaultAssignee,
    settings,
    updateSettings,
    planView,
    applyBillingSnapshot,
    refreshBilling,
    notify,
    syncEvent,
    retrySync,
  } = useApp();

  const uiLanguage = normalizeUiLanguage(settings?.uiLanguage);

  const account = useMemo(
    () => buildAccountView({ user, planView }),
    [user, planView],
  );

  const handleChangeUiLanguage = useCallback(
    (nextLang) => {
      updateSettings?.({ uiLanguage: normalizeUiLanguage(nextLang) });
    },
    [updateSettings],
  );

  const notebookActionsRef = useRef(null);

  // Cloud sync status -> notebook Toast. AppContext's own `toast` only renders in
  // the classic layout, so without this a failed save is silent in notebook mode.
  const syncToastLimiterRef = useRef(null);
  if (!syncToastLimiterRef.current) syncToastLimiterRef.current = createSyncToastLimiter();
  const retrySyncRef = useRef(retrySync);
  retrySyncRef.current = retrySync;
  useEffect(() => {
    if (!syncEvent) return;
    const limiter = syncToastLimiterRef.current;
    const show = (msg, options) => notebookActionsRef.current?.showToast?.(msg, null, options);
    if (syncEvent.type === 'error') {
      if (!limiter.allow(syncEvent.phase)) return;
      show(t(syncEvent.phase === 'load' ? 'notebook.sync.loadFailed' : 'notebook.sync.saveFailed'), {
        tone: 'error',
        action: {
          label: t('notebook.sync.retry'),
          testId: 'toast-sync-retry',
          onClick: () => retrySyncRef.current?.(),
        },
      });
    } else if (syncEvent.type === 'recovered') {
      limiter.reset(syncEvent.phase);
      show(t('notebook.sync.recovered'), { tone: 'info' });
    } else if (syncEvent.type === 'remote-applied') {
      show(t('notebook.sync.remoteApplied'), { tone: 'info' });
    } else if (syncEvent.type === 'local-kept') {
      show(t('notebook.sync.localKept'), { tone: 'info' });
    }
  }, [syncEvent, t]);

  const today = useMemo(
    () => resolveToday(typeof window !== 'undefined' ? window.location.search : ''),
    [],
  );

  const scanner = useReceiptScan({
    planView,
    expenses,
    settings,
    session,
    homeCurrencyCode,
    tripCurrency,
    exchangeRates,
    defaultAssignee,
    applyBillingSnapshot,
    refreshBilling,
    notify,
    t,
    today,
    onOpenForm: ({ date, fromForm }) => {
      notebookActionsRef.current?.openFormForScan?.({ date, fromForm });
    },
    onToast: (msg) => {
      notebookActionsRef.current?.showToast?.(msg);
    },
  });

  const activeRawTrip = useMemo(
    () => (currentTrip ? { ...currentTrip, expenses } : { expenses }),
    [currentTrip, expenses],
  );

  const refTrip = useMemo(
    () => adaptTripForNotebook(activeRawTrip, { people, exchangeRates, today }),
    [activeRawTrip, people, exchangeRates, today],
  );

  const refTrips = useMemo(() => {
    if (!Array.isArray(trips) || trips.length === 0) return [refTrip];
    return trips.map((tr) =>
      String(tr.id) === String(currentTripId)
        ? refTrip
        : adaptTripForNotebook(tr, { exchangeRates: tr.exchangeRates, today }),
    );
  }, [trips, currentTripId, refTrip, today]);

  const rate = useMemo(
    () => tripRate(activeRawTrip, exchangeRates),
    [activeRawTrip, exchangeRates],
  );

  const handleSelectTrip = useCallback(
    (tripId) => {
      const target = (trips || []).find((tr) => String(tr.id) === String(tripId));
      switchTrip(target ? target.id : tripId);
    },
    [trips, switchTrip],
  );

  const handleCreateTrip = useCallback(
    ({ name, startDate, tripCurrency } = {}) =>
      createTrip(name, startDate, tripCurrency, {}),
    [createTrip],
  );

  const handleUpdateDay = useCallback(
    (iso, patch) => {
      if (!currentTripId || !iso) return;
      const nextDays = mergeDayPatch(currentTrip?.days, iso, patch);
      updateTrip(currentTripId, { days: nextDays });
    },
    [currentTripId, currentTrip, updateTrip],
  );

  const handleSaveExpense = useCallback(
    (data, { scanBase, keepBatch = false, existingExpenses } = {}) => {
      const existing =
        data?.id != null && data.id !== ''
          ? (expenses || []).find((x) => String(x.id) === String(data.id)) || null
          : null;
      const effectiveScanBase = !existing ? scanBase || scanner.scanDraft || null : null;
      const tripCurr = getTripCurrencyCode(currentTrip);
      const { record, refRecord, isEdit, lastPayment } = preparePersistedExpense(data, {
        existing,
        scanBase: effectiveScanBase,
        tripCurrency: tripCurr,
        exchangeRates,
      });

      if (lastPayment && currentTripId) {
        updateTrip(currentTripId, { lastPayment });
      }

      const isScanned = Boolean(!isEdit && (effectiveScanBase || data?.scanned));
      const compareAgainst = Array.isArray(existingExpenses) ? existingExpenses : expenses;
      const routed = routeScannedSave(record, compareAgainst, { isEdit, isScanned });
      if (!keepBatch) {
        scanner.clearScan();
      }

      if (routed.action === 'update' && existing) {
        updateExpense(record);
        return { record, savedRecord: refRecord, isEdit: true, action: 'update', conflicts: [] };
      }

      if (routed.action === 'conflict') {
        return {
          record,
          savedRecord: refRecord,
          isEdit: false,
          action: 'conflict',
          conflicts: routed.conflicts,
        };
      }

      addExpense(record);
      return { record, savedRecord: refRecord, isEdit: false, action: 'add', conflicts: [] };
    },
    [
      expenses,
      currentTrip,
      currentTripId,
      exchangeRates,
      scanner,
      addExpense,
      updateExpense,
      updateTrip,
    ],
  );

  const handleDeleteExpense = useCallback(
    (expenseOrId) => {
      const rawId =
        expenseOrId && typeof expenseOrId === 'object' ? expenseOrId.id : expenseOrId;
      const target = (expenses || []).find((x) => String(x.id) === String(rawId));
      removeExpense(target ? target.id : rawId);
    },
    [expenses, removeExpense],
  );

  const handleUndo = useCallback(
    (undoOp) => {
      if (!undoOp) return;
      setExpenses((prev) => applyUndo(prev, undoOp));
    },
    [setExpenses],
  );

  const handleSaveBudget = useCallback(
    (nextBudget) => {
      if (!currentTripId) return;
      updateTrip(currentTripId, { settings: { budget: nextBudget } });
    },
    [currentTripId, updateTrip],
  );

  const handleSaveDates = useCallback(
    ({ startDate, endDate } = {}) => {
      if (!currentTripId) return { ok: false, errorKey: 'notebook.settings.datesInvalid' };
      const res = setTripDates(currentTrip || {}, startDate, endDate);
      if (!res.ok) return res;
      updateTrip(currentTripId, {
        startDate: res.startDate,
        endDate: res.endDate,
      });
      return res;
    },
    [currentTripId, currentTrip, updateTrip],
  );

  const handleApplyCalendarImport = useCallback(
    (payload) => {
      if (!payload?.preview) return null;
      // Rebuild here (mergeDayPatch) so confirm, not file pick, is what persists.
      const applied = applyCalendarImport({
        preview: payload.preview,
        trip: currentTrip || null,
        trips: Array.isArray(trips) ? trips : [],
        now: new Date(),
        setDates: Boolean(payload.setDates),
        createTrip: Boolean(payload.createTrip),
        newTripName: payload.newTrip?.name || '新旅程',
      });
      return commitCalendarImport(applied);
    },
    [currentTrip, trips, commitCalendarImport],
  );

  const handleUpdateTrip = useCallback(
    (updaterOrNext) => {
      if (!currentTripId) return;
      const base = currentTrip || refTrip || {};
      const next =
        typeof updaterOrNext === 'function' ? updaterOrNext(base) : updaterOrNext;
      if (!next || typeof next !== 'object') return;
      const patch = {};
      if (next.name !== undefined && next.name !== base.name) {
        patch.name = next.name;
      }
      if (next.startDate !== undefined && next.startDate !== base.startDate) {
        patch.startDate = next.startDate;
      }
      if (next.endDate !== undefined && next.endDate !== base.endDate) {
        patch.endDate = next.endDate;
      }
      if (next.settings && typeof next.settings === 'object') {
        patch.settings = next.settings;
      }
      if (Object.keys(patch).length > 0) {
        updateTrip(currentTripId, patch);
      }
    },
    [currentTripId, currentTrip, refTrip, updateTrip],
  );

  const handleAddPerson = useCallback(
    (cleanName) => {
      const clean = String(cleanName ?? '').trim();
      if (!clean || isReservedPersonName(clean)) return;
      if ((people || []).includes(clean)) return;
      const nextPeople = [...(people || ['共同']), clean];
      setPeople(nextPeople);
      if (currentTripId) {
        updateTrip(currentTripId, { settings: { people: nextPeople } });
      }
    },
    [people, setPeople, currentTripId, updateTrip],
  );

  const handleRenamePerson = useCallback(
    (from, to) => {
      const res = renamePerson(from, to);
      if (res?.ok) {
        setExpenses((prev) =>
          prev.map((e) => {
            const next = nextExpensePayer(e?.payer, from, to);
            return next === e?.payer ? e : { ...e, payer: next };
          }),
        );
      }
      return res;
    },
    [renamePerson, setExpenses],
  );

  const handleRemovePerson = useCallback(
    (name) => {
      if (!name || name === '共同' || isReservedPersonName(name)) return { droppedSettlements: 0 };
      const remaining = (people || ['共同']).filter((p) => p !== name);
      const fallbackPayer = defaultPayer(remaining);
      const res = removePersonWithReassign(name, '共同');
      setExpenses((prev) =>
        prev.map((e) => {
          const next = nextExpensePayer(e?.payer, name, fallbackPayer);
          return next === e?.payer ? e : { ...e, payer: next };
        }),
      );
      return res;
    },
    [people, removePersonWithReassign, setExpenses],
  );

  const handleAddSettlement = useCallback(
    (settlement) => {
      if (!currentTripId) return null;
      return addSettlement(currentTripId, settlement);
    },
    [currentTripId, addSettlement],
  );

  const handleUpdateSettlement = useCallback(
    (id, patch) => {
      if (!currentTripId) return null;
      return updateSettlement(currentTripId, id, patch);
    },
    [currentTripId, updateSettlement],
  );

  const handleSetExcludeFromSplit = useCallback((expenseId, excludeFromSplit) => {
    const flag = excludeFromSplit === true;
    const editedAt = new Date().toISOString();
    setExpenses((prev) => (prev || []).map((expense) => (
      String(expense?.id) === String(expenseId)
        ? { ...expense, excludeFromSplit: flag, editedAt }
        : expense
    )));
  }, [setExpenses]);

  const handleAssignExpense = useCallback((expense, nextAssignee) => {
    const expenseId = expense?.id;
    if (expenseId == null || expenseId === '') return;
    const editedAt = new Date().toISOString();
    setExpenses((prev) => (prev || []).map((row) => (
      String(row?.id) === String(expenseId)
        ? { ...assignWholeBill(row, nextAssignee), editedAt }
        : row
    )));
  }, [setExpenses]);

  const handleSaveExpenseItems = useCallback((expense, updatedItems) => {
    const expenseId = expense?.id;
    if (expenseId == null || expenseId === '') return;
    const editedAt = new Date().toISOString();
    setExpenses((prev) => (prev || []).map((row) => (
      String(row?.id) === String(expenseId)
        ? { ...assignExpenseItems(row, updatedItems), editedAt }
        : row
    )));
  }, [setExpenses]);

  const handleRemoveSettlement = useCallback(
    (id) => {
      if (!currentTripId) return false;
      return removeSettlement(currentTripId, id);
    },
    [currentTripId, removeSettlement],
  );

  const handleSaveRate = useCallback(
    (refRateVal) => {
      if (!currentTripId) return;
      const r = parseRate(refRateVal);
      if (r === null) return;
      const foreignPerHome = refRateToForeignPerHome(r);
      const tripCurr = getTripCurrencyCode(currentTrip);
      const nextRates = {
        ...exchangeRates,
        ...(foreignPerHome ? { [tripCurr]: foreignPerHome } : {}),
      };
      updateTrip(currentTripId, {
        exchangeRates: nextRates,
        settings: { rate: r },
      });
    },
    [currentTripId, currentTrip, exchangeRates, updateTrip],
  );

  return (
    <NotebookApp
      trip={refTrip}
      trips={refTrips}
      today={today}
      rate={rate}
      scanner={scanner}
      rawExpenses={expenses}
      exchangeRates={exchangeRates}
      defaultAssignee={defaultAssignee}
      onResolveDuplicateConflicts={resolveDuplicateConflicts}
      replaceUndo={replaceUndo}
      onUndoReplace={undoLastReplace}
      currentTripId={currentTripId}
      actionsRef={notebookActionsRef}
      onSelectTrip={handleSelectTrip}
      onCreateTrip={handleCreateTrip}
      onUpdateDay={handleUpdateDay}
      onSaveExpense={handleSaveExpense}
      onDeleteExpense={handleDeleteExpense}
      onUndo={handleUndo}
      onUpdateTrip={handleUpdateTrip}
      calendarSource={{ trip: currentTrip || null, trips: Array.isArray(trips) ? trips : [] }}
      onApplyCalendarImport={handleApplyCalendarImport}
      onResetAccountTrialData={resetAccountTrialData}
      onSaveDates={handleSaveDates}
      onSaveBudget={handleSaveBudget}
      onAddPerson={handleAddPerson}
      onRenamePerson={handleRenamePerson}
      onRemovePerson={handleRemovePerson}
      onAddSettlement={handleAddSettlement}
      onUpdateSettlement={handleUpdateSettlement}
      onRemoveSettlement={handleRemoveSettlement}
      onSetExcludeFromSplit={handleSetExcludeFromSplit}
      onAssignExpense={handleAssignExpense}
      onSaveExpenseItems={handleSaveExpenseItems}
      onSaveRate={handleSaveRate}
      uiLanguage={uiLanguage}
      onChangeUiLanguage={handleChangeUiLanguage}
      updateSettings={updateSettings}
      loginCoverId={settings?.loginCoverId}
      account={account}
      onSignOut={signOut}
    />
  );
}
