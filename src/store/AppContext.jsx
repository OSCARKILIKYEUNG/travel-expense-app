import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import DataService from '../services/DataService';
import {
  bootstrapUserAppData,
  enqueuePersistUserAppData,
  enqueuePullUserAppData,
} from '../services/syncSupabase';
import { supabase } from '../lib/supabaseClient';
import { sortExpenses } from '../utils/date';
import { toHome } from '../utils/currency';
import i18n from '../i18n';
import { resolveAppLanguage } from '../utils/locale';
import { getDefaultAssignee } from '../utils/people';
import { getAccountingCode, getTripCurrencyCode } from '../utils/tripMoney';
import { recalculateExpensesForRates } from '../utils/recalculateExpensesForRates';
import { buildMergedSavedCurrencySettings } from '../utils/savedCurrencyMerge';
import { CATEGORIES } from '../utils/constants';
import {
  sanitizeCustomExpenseCategoriesArray,
  validateNewCustomExpenseCategory,
} from '../utils/expenseCategories';
import { buildBillingSnapshot } from '../../shared/billing';
import { billingReducer, initialBillingState, refreshOutcome } from '../utils/billingState';
import { derivePlanView } from '../utils/planView';
import {
  applyDuplicateDecisions,
  createUndoState,
  isUndoActive,
  undoReplace,
  dismissDuplicate,
  reconcileUndoState,
  duplicateResolutionToastKey,
} from '../utils/duplicateDecisions';
import { replaceUndoStorageKey } from '../utils/persistMerge';
import { syncErrorText } from '../utils/syncNotice';
import { writeDeviceLoginCoverId } from '../utils/loginCoverPreference';
import { isReservedPersonName } from '../proto/ref/refRules';

const AppContext = createContext(null);

const PERSIST_DEBOUNCE_MS = 500;
/** focus and visibilitychange often fire together; one pull covers both. */
const PULL_MIN_INTERVAL_MS = 5000;

/**
 * 先從 Supabase 載入（無則建立預設並上傳），再掛載內層；本機 localStorage 作為快取，雲端為唯一真相來源。
 */
export function AppProvider({ children, userId }) {
  const { t } = useTranslation();
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setBootError(null);
    (async () => {
      try {
        await bootstrapUserAppData(userId);
        if (!cancelled) setReady(true);
      } catch (e) {
        if (!cancelled) setBootError(e?.message || 'sync failed');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (bootError) {
    return (
      <div className="min-h-screen bg-cream flex flex-col items-center justify-center px-4 gap-3">
        <p className="text-sm text-coral-ink text-center max-w-md">{t('errors.syncFailed', { message: bootError })}</p>
        <button
          type="button"
          className="btn-primary text-sm"
          onClick={() => window.location.reload()}
        >
          {t('errors.syncRetry')}
        </button>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="min-h-screen bg-cream flex items-center justify-center px-4">
        <p className="text-ink-soft text-sm">{t('auth.loading')}</p>
      </div>
    );
  }

  return (
    <AppProviderInner key={userId} userId={userId}>
      {children}
    </AppProviderInner>
  );
}

function AppProviderInner({ children, userId }) {
  const { t } = useTranslation();
  DataService.setStorageScope(userId);

  const [settings, setSettingsState] = useState(() => DataService.loadSettings());
  const billingRequestRef = useRef(0);
  const billingRef = useRef(initialBillingState);
  const [billing, setBilling] = useState(initialBillingState);

  const commitBilling = useCallback((action) => {
    const next = billingReducer(billingRef.current, action);
    billingRef.current = next;
    setBilling(next);
    return next;
  }, []);

  const updateSettings = useCallback((patch) => {
    setSettingsState((prev) => {
      const next = { ...prev, ...patch };
      DataService.saveSettings(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const lang = resolveAppLanguage(settings.uiLanguage);
    if (i18n.language !== lang) i18n.changeLanguage(lang);
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-Hant';
  }, [settings.uiLanguage]);

  // Single authenticated owner of the public cover enum. Signed-out Auth reads
  // this mirror; it does not read scoped account settings.
  useEffect(() => {
    writeDeviceLoginCoverId(settings.loginCoverId);
  }, [settings.loginCoverId]);

  const applyBillingSnapshot = useCallback((snapshot) => {
    const requestId = ++billingRequestRef.current;
    commitBilling({ type: 'apply', requestId, snapshot });
  }, [commitBilling]);

  const refreshBilling = useCallback(async () => {
    const requestId = ++billingRequestRef.current;
    if (!supabase || !userId) {
      const next = commitBilling({
        type: 'success',
        requestId,
        snapshot: buildBillingSnapshot(),
      });
      return { outcome: refreshOutcome(next, requestId), view: derivePlanView(next) };
    }

    commitBilling({ type: 'start', requestId });
    try {
      const [{ data: billingRow, error: billingError }, { count: usageCount, error: usageError }] = await Promise.all([
        supabase
          .from('user_app_data')
          .select('subscription_status')
          .eq('user_id', userId)
          .maybeSingle(),
        supabase
          .from('usage_logs')
          .select('id', { head: true, count: 'exact' })
          .eq('user_id', userId)
          .eq('event_type', 'receipt_scan'),
      ]);

      if (billingError || usageError) {
        const err = billingError || usageError;
        console.error('[billing]', err);
        const next = commitBilling({
          type: 'failure',
          requestId,
          error: err?.message || 'billing failed',
        });
        return { outcome: refreshOutcome(next, requestId), view: derivePlanView(next) };
      }

      const next = commitBilling({
        type: 'success',
        requestId,
        snapshot: buildBillingSnapshot({
          subscriptionStatus: billingRow?.subscription_status,
          usedReceiptScans: usageCount || 0,
        }),
      });
      return { outcome: refreshOutcome(next, requestId), view: derivePlanView(next) };
    } catch (err) {
      console.error('[billing]', err);
      const next = commitBilling({
        type: 'failure',
        requestId,
        error: err?.message || 'billing failed',
      });
      return { outcome: refreshOutcome(next, requestId), view: derivePlanView(next) };
    }
  }, [userId, commitBilling]);

  useEffect(() => {
    refreshBilling();
  }, [refreshBilling]);

  const billingState = useMemo(() => ({
    phase: billing.phase,
    snapshot: billing.snapshot,
    refreshing: billing.refreshing,
    error: billing.error,
  }), [billing.phase, billing.snapshot, billing.refreshing, billing.error]);

  const planView = useMemo(() => derivePlanView(billingState), [billingState]);

  const [people, setPeopleState] = useState(() => DataService.loadPeople());
  const setPeople = useCallback((val) => {
    const next = typeof val === 'function' ? val(people) : val;
    setPeopleState(next);
    DataService.savePeople(next);
    return next;
  }, [people]);

  const [trips, setTrips] = useState(() => {
    const data = DataService.loadTripsData();
    return data.trips || [];
  });
  const [currentTripId, setCurrentTripId] = useState(() => {
    const data = DataService.loadTripsData();
    return data.currentTripId || data.trips?.[0]?.id;
  });

  const currentTrip = useMemo(
    () => trips.find((t) => t.id === currentTripId) || trips[0],
    [trips, currentTripId]
  );

  const exchangeRates = useMemo(
    () => (currentTrip?.exchangeRates && typeof currentTrip.exchangeRates === 'object'
      ? currentTrip.exchangeRates
      : {}),
    [currentTrip]
  );

  const homeCurrencyCode = useMemo(() => getAccountingCode(currentTrip), [currentTrip]);

  const [expenses, setExpensesState] = useState(() => DataService.loadExpenses());

  const setExpenses = useCallback((val) => {
    setExpensesState((prev) => {
      const next = typeof val === 'function' ? val(prev) : val;
      // Write the trip blob in the same turn as the expenses cache. The cloud
      // payload is trips_data, and the debounced upsert must not read the pre-replace list.
      DataService.saveExpenses(next);
      DataService.updateCurrentTripExpenses(next);
      return next;
    });
  }, []);

  useEffect(() => {
    if (currentTripId && expenses) {
      DataService.updateCurrentTripExpenses(expenses);
    }
  }, [expenses, currentTripId]);

  const [filterPerson, setFilterPerson] = useState(null);

  const [toast, setToast] = useState(null);
  const notify = useCallback((message, type = 'success') => {
    setToast({ message, type });
  }, []);
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => setToast(null), 3000);
      return () => clearTimeout(t);
    }
  }, [toast]);

  // Cloud sync status for UIs that do not render `toast` (the notebook shell).
  // Each event gets a new seq so the same failure twice still re-renders.
  const [syncEvent, setSyncEvent] = useState(null);
  const syncSeqRef = useRef(0);
  const syncFailedRef = useRef(null);
  const emitSyncEvent = useCallback((event) => {
    syncSeqRef.current += 1;
    setSyncEvent({ ...event, seq: syncSeqRef.current });
  }, []);

  const reportSyncFailure = useCallback((phase, err) => {
    console.error('[sync]', err);
    syncFailedRef.current = phase;
    const msg = syncErrorText(err) || 'sync failed';
    notify(t('errors.persistFailed', { message: msg }), 'error');
    emitSyncEvent({ type: 'error', phase, message: msg });
  }, [emitSyncEvent, notify, t]);

  const reportSyncSuccess = useCallback((phase) => {
    if (syncFailedRef.current !== phase) return;
    syncFailedRef.current = null;
    emitSyncEvent({ type: 'recovered', phase });
  }, [emitSyncEvent]);

  /**
   * Re-read React state from the local cache after the sync layer merged a
   * newer cloud row into it (another device saved since this one loaded).
   */
  const reloadFromCache = useCallback(() => {
    const data = DataService.loadTripsData();
    setTrips(data.trips || []);
    setCurrentTripId(data.currentTripId || data.trips?.[0]?.id);
    setExpensesState(DataService.loadExpenses());
    setSettingsState(DataService.loadSettings());
    setPeopleState(DataService.loadPeople());
  }, []);

  const persistNow = useCallback(
    () => enqueuePersistUserAppData(userId).then(
      (res) => {
        reportSyncSuccess('save');
        // Stale-overwrite guard: the cloud had newer content from another device.
        if (res?.status === 'remote-applied') {
          reloadFromCache();
          emitSyncEvent({ type: 'remote-applied' });
        } else if (res?.status === 'local-kept') {
          emitSyncEvent({ type: 'local-kept' });
        }
        return res;
      },
      (err) => { reportSyncFailure('save', err); return null; },
    ),
    [userId, reportSyncFailure, reportSyncSuccess, reloadFromCache, emitSyncEvent],
  );

  /** Pull the cloud row (focus / tab visible) and apply it when another device saved newer content. */
  const pullNow = useCallback(
    () => enqueuePullUserAppData(userId).then(
      (res) => {
        reportSyncSuccess('load');
        if (res?.changed && res.source === 'remote') {
          reloadFromCache();
          emitSyncEvent({ type: 'remote-applied' });
        } else if (res?.changed) {
          // This device's edits are newer than the other device's save: upload them.
          persistNow();
        }
        return res;
      },
      (err) => { reportSyncFailure('load', err); return null; },
    ),
    [userId, reportSyncFailure, reportSyncSuccess, reloadFromCache, emitSyncEvent, persistNow],
  );

  /** Retry the last failed cloud operation the same way the app would run it. */
  const retrySync = useCallback(
    () => (syncFailedRef.current === 'load' ? pullNow() : persistNow()),
    [pullNow, persistNow],
  );

  // Another device may have saved while this tab sat in the background:
  // re-pull when the window regains focus or the tab becomes visible.
  const lastPullRef = useRef(0);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return undefined;
    const onWake = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastPullRef.current < PULL_MIN_INTERVAL_MS) return;
      lastPullRef.current = now;
      pullNow();
    };
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);
    return () => {
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, [pullNow]);

  useEffect(() => {
    const id = setTimeout(() => {
      // Snapshot is taken when the queued upload runs, after trip expenses
      // have been written. Overlapping uploads are serialized.
      persistNow();
    }, PERSIST_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [userId, trips, currentTripId, expenses, settings, people, persistNow]);

  useEffect(() => {
    if (expenses.length === 0) return;
    const { expenses: updated, changed } = recalculateExpensesForRates(expenses, exchangeRates);
    if (changed) {
      setExpenses(updated);
      notify(i18n.t('toast.ratesUpdated'));
    }
  }, [exchangeRates]);

  const mergeSavedCurrencyListsFromTrip = useCallback((trip) => {
    setSettingsState((prev) => {
      const next = buildMergedSavedCurrencySettings(prev, trip);
      if (!next) return prev;
      DataService.saveSettings(next);
      return next;
    });
  }, []);

  const createTrip = useCallback((name, startDate, tripCurrency, options) => {
    DataService.updateCurrentTripExpenses(expenses);
    const newTrip = DataService.createTrip(name, startDate, tripCurrency, options);
    mergeSavedCurrencyListsFromTrip(newTrip);
    const data = DataService.loadTripsData();
    setTrips(data.trips);
    setCurrentTripId(newTrip.id);
    setExpensesState([]);
    setPeopleState(newTrip.settings.people || ['共同']);
    notify(i18n.t('toast.tripCreated'));
  }, [expenses, notify, mergeSavedCurrencyListsFromTrip]);

  const switchTrip = useCallback((tripId) => {
    if (tripId === currentTripId) return;
    DataService.updateCurrentTripExpenses(expenses);
    const newExpenses = DataService.switchTrip(tripId, expenses);
    const data = DataService.loadTripsData();
    const trip = data.trips.find((t) => t.id === tripId);
    setCurrentTripId(tripId);
    setExpensesState(newExpenses);
    if (trip?.settings?.people) setPeopleState(trip.settings.people);
    setFilterPerson(null);
    notify(i18n.t('toast.tripSwitched'));
  }, [currentTripId, expenses, notify]);

  const renamePerson = useCallback((oldName, newName) => {
    const trimmed = String(newName ?? '').trim();
    if (!trimmed) return { ok: false, reason: 'empty' };
    if (isReservedPersonName(oldName) || isReservedPersonName(trimmed)) {
      return { ok: false, reason: 'reserved' };
    }
    if (trimmed === oldName) return { ok: true };
    if (people.includes(trimmed)) return { ok: false, reason: 'exists' };

    const nextPeople = people.map((p) => (p === oldName ? trimmed : p));
    setPeople(nextPeople);
    DataService.syncPersonNameInAllTrips(oldName, trimmed);

    setExpenses((prev) =>
      sortExpenses(
        prev.map((e) => {
          const next = { ...e };
          if (next.assignedTo === oldName) next.assignedTo = trimmed;
          if (next.items?.length) {
            next.items = next.items.map((it) =>
              it.assignedTo === oldName ? { ...it, assignedTo: trimmed } : it
            );
          }
          return next;
        })
      )
    );

    if (filterPerson === oldName) setFilterPerson(trimmed);

    const data = DataService.loadTripsData();
    setTrips(data.trips);
    notify(i18n.t('toast.personRenamed'));
    return { ok: true };
  }, [people, filterPerson, notify, setExpenses, setPeople]);

  const removePersonWithReassign = useCallback((deletedName, reassignTo) => {
    if (!deletedName || !reassignTo) return { droppedSettlements: 0 };
    const { droppedSettlements = 0 } = DataService.removePersonAndReassignAll(deletedName, reassignTo) || {};
    setPeople((p) => p.filter((x) => x !== deletedName));
    setExpenses(sortExpenses(DataService.loadExpenses()));
    const data = DataService.loadTripsData();
    setTrips(data.trips);
    if (filterPerson === deletedName) setFilterPerson(reassignTo);
    notify(i18n.t('toast.personDeleted'));
    return { droppedSettlements };
  }, [filterPerson, notify, setExpenses, setPeople, setFilterPerson]);

  const deleteTrip = useCallback((tripId) => {
    if (tripId === currentTripId) return { ok: false, msg: i18n.t('toast.cannotDeleteTrip') };
    const ok = DataService.deleteTrip(tripId);
    if (ok) {
      const data = DataService.loadTripsData();
      setTrips(data.trips);
      setCurrentTripId(data.currentTripId);
      const trip = data.trips.find((t) => t.id === data.currentTripId);
      if (trip) {
        setExpensesState(trip.expenses || []);
        setPeopleState(trip.settings?.people || ['共同']);
      }
      notify(i18n.t('toast.tripDeleted'));
    }
    return { ok };
  }, [currentTripId, notify]);

  const updateTrip = useCallback((tripId, patch, options) => {
    const data = DataService.loadTripsData();
    const trip = data.trips.find((t) => t.id === tripId);
    if (!trip) return;
    if (patch.tripCurrency != null) {
      const code = String(patch.tripCurrency).toUpperCase();
      if (!/^[A-Z]{3}$/.test(code)) return;
    }
    DataService.patchTrip(tripId, patch);
    const nextData = DataService.loadTripsData();
    const updated = nextData.trips.find((t) => t.id === tripId);
    if (updated) mergeSavedCurrencyListsFromTrip(updated);
    setTrips(DataService.loadTripsData().trips);
    if (!options?.silent) notify(i18n.t('toast.tripUpdated'));
  }, [notify, mergeSavedCurrencyListsFromTrip]);

  const addExpense = useCallback((expense) => {
    setExpenses((prev) => sortExpenses([...prev, expense]));
    notify(i18n.t('toast.expenseAdded'));
  }, [notify]);

  const addExpenses = useCallback((newOnes) => {
    setExpenses((prev) => sortExpenses([...newOnes, ...prev]));
    notify(i18n.t('toast.expensesAdded', { count: newOnes.length }));
  }, [notify]);

  const updateExpense = useCallback((updated) => {
    const withHkd = {
      ...updated,
      editedAt: Date.now(),
      hkdAmount: toHome(updated.originalAmount, updated.currency, exchangeRates),
    };
    setExpenses((prev) => sortExpenses(prev.map((e) => {
      if (e.id !== withHkd.id) return e;
      if (
        !Object.prototype.hasOwnProperty.call(withHkd, 'excludeFromSplit')
        && Object.prototype.hasOwnProperty.call(e, 'excludeFromSplit')
      ) {
        return { ...withHkd, excludeFromSplit: e.excludeFromSplit === true };
      }
      return withHkd;
    })));
    notify(i18n.t('toast.expenseUpdated'));
  }, [exchangeRates, notify]);

  const removeExpense = useCallback((id) => {
    setExpenses((prev) => prev.filter((e) => e.id !== id));
    notify(i18n.t('toast.expenseDeleted'));
  }, [notify]);

  const addSettlement = useCallback((tripId, settlement) => {
    const row = DataService.addSettlement(tripId, settlement);
    if (!row) return null;
    setTrips(DataService.loadTripsData().trips);
    return row;
  }, []);

  const updateSettlement = useCallback((tripId, settlementId, patch) => {
    const row = DataService.updateSettlement(tripId, settlementId, patch);
    if (!row) return null;
    setTrips(DataService.loadTripsData().trips);
    return row;
  }, []);

  const removeSettlement = useCallback((tripId, settlementId) => {
    const ok = DataService.removeSettlement(tripId, settlementId);
    if (ok) setTrips(DataService.loadTripsData().trips);
    return ok;
  }, []);

  // ---- Duplicate review: resolve conflicts, replace undo ----
  const undoStorageKey = replaceUndoStorageKey(userId);
  const expensesRef = useRef(expenses);
  expensesRef.current = expenses;

  const [replaceUndo, setReplaceUndoState] = useState(() => {
    try {
      const raw = localStorage.getItem(undoStorageKey);
      const parsed = raw ? JSON.parse(raw) : null;
      const tripId = DataService.loadTripsData().currentTripId;
      const next = reconcileUndoState(parsed, DataService.loadExpenses(), tripId);
      if (!next) {
        if (raw) localStorage.removeItem(undoStorageKey);
        return null;
      }
      if (next !== parsed) localStorage.setItem(undoStorageKey, JSON.stringify(next));
      return next;
    } catch { /* ignore */ }
    return null;
  });

  const setReplaceUndo = useCallback((state) => {
    setReplaceUndoState(state);
    try {
      if (state) localStorage.setItem(undoStorageKey, JSON.stringify(state));
      else localStorage.removeItem(undoStorageKey);
    } catch { /* ignore quota errors; undo stays in memory */ }
  }, [undoStorageKey]);

  // Drop the recoverable copy once the undo window has passed.
  useEffect(() => {
    if (!replaceUndo) return undefined;
    const ms = replaceUndo.expiresAt - Date.now();
    if (ms <= 0) { setReplaceUndo(null); return undefined; }
    const timer = setTimeout(() => setReplaceUndo(null), ms);
    return () => clearTimeout(timer);
  }, [replaceUndo, setReplaceUndo]);

  const resolveDuplicateConflicts = useCallback((conflicts, decisions) => {
    const result = applyDuplicateDecisions(expensesRef.current, conflicts, decisions);
    setExpenses(sortExpenses(result.expenses));
    setReplaceUndo(createUndoState(result.undoEntries, currentTripId));
    const { skipped, kept, replaced, pending } = result.summary;
    const toastKey = duplicateResolutionToastKey(result.summary);
    notify(toastKey === 'toast.duplicateDecideLater'
      ? i18n.t(toastKey)
      : i18n.t(toastKey, { skipped, kept: kept + pending, replaced }));
    return result.summary;
  }, [currentTripId, notify, setExpenses, setReplaceUndo]);

  const undoLastReplace = useCallback(() => {
    if (!isUndoActive(replaceUndo, currentTripId)) { setReplaceUndo(null); return; }
    const result = undoReplace(expensesRef.current, replaceUndo);
    setExpenses(sortExpenses(result.expenses));
    setReplaceUndo(null);
    notify(i18n.t('toast.replaceUndone'));
  }, [replaceUndo, currentTripId, notify, setExpenses, setReplaceUndo]);

  const dismissExpenseDuplicate = useCallback((id) => {
    setExpenses((prev) => dismissDuplicate(prev, id));
  }, [setExpenses]);

  const addCustomExpenseCategory = useCallback(
    (raw) => {
      const existing = settings.customExpenseCategories || [];
      const v = validateNewCustomExpenseCategory(raw, existing);
      if (!v.ok) return v;
      const next = sanitizeCustomExpenseCategoriesArray([...existing, v.name]);
      updateSettings({ customExpenseCategories: next });
      notify(i18n.t('toast.customCategoryAdded', { name: v.name }));
      return { ok: true };
    },
    [settings.customExpenseCategories, updateSettings, notify],
  );

  const removeCustomExpenseCategory = useCallback(
    (name) => {
      if (CATEGORIES.includes(name)) return { ok: false, reason: 'preset' };
      const existing = settings.customExpenseCategories || [];
      if (!existing.includes(name)) return { ok: false, reason: 'missing' };
      DataService.reassignExpenseCategoryInAllTrips(name, '其他');
      updateSettings({
        customExpenseCategories: existing.filter((x) => x !== name),
      });
      const data = DataService.loadTripsData();
      setTrips(data.trips);
      setExpensesState(sortExpenses(DataService.loadExpenses()));
      notify(i18n.t('toast.customCategoryRemoved', { name }));
      return { ok: true };
    },
    [settings.customExpenseCategories, updateSettings, notify],
  );

  const resetAccountTrialData = useCallback((options) => {
    const data = DataService.resetAccountTrialData(options || {});
    setTrips(data.trips || []);
    setCurrentTripId(data.currentTripId || data.trips?.[0]?.id || null);
    setExpensesState([]);
    setPeopleState(['共同']);
    setFilterPerson(null);
    return data;
  }, []);

  const commitCalendarImport = useCallback((applied) => {
    if (!applied) return null;
    let tripId = currentTripId;
    if (applied.newTrip) {
      const created = DataService.createEmptyAccountTrip({
        name: applied.newTrip.name,
        startDate: applied.newTrip.startDate,
        endDate: applied.newTrip.endDate,
      });
      tripId = created.id;
      setPeopleState(['共同']);
      setExpensesState([]);
      setFilterPerson(null);
      setCurrentTripId(created.id);
    }
    const patch = {};
    if (applied.days) patch.days = applied.days;
    if (applied.applyDates && applied.startDate) {
      patch.startDate = applied.startDate;
      patch.endDate = applied.endDate;
    }
    if (tripId && Object.keys(patch).length > 0) {
      updateTrip(tripId, patch, { silent: true });
    } else if (applied.newTrip) {
      setTrips(DataService.loadTripsData().trips || []);
    }
    return applied.counts;
  }, [currentTripId, updateTrip]);

  const tripCurrency = getTripCurrencyCode(currentTrip);

  const defaultAssignee = useMemo(() => getDefaultAssignee(people), [people]);

  const value = useMemo(() => ({
    settings, updateSettings,
    billing: billingState, planView, refreshBilling, applyBillingSnapshot,
    people, setPeople,
    trips, currentTripId, currentTrip,
    createTrip, switchTrip, deleteTrip, updateTrip, renamePerson, removePersonWithReassign,
    resetAccountTrialData, commitCalendarImport,
    expenses, setExpenses, addExpense, addExpenses, updateExpense, removeExpense,
    addSettlement, updateSettlement, removeSettlement,
    resolveDuplicateConflicts, undoLastReplace, dismissExpenseDuplicate, replaceUndo,
    addCustomExpenseCategory, removeCustomExpenseCategory,
    filterPerson, setFilterPerson,
    toast, notify,
    syncEvent, retrySync,
    exchangeRates,
    homeCurrencyCode,
    tripCurrency,
    defaultAssignee,
  }), [
    settings, billingState, planView, people, trips, currentTripId, currentTrip,
    expenses, filterPerson, toast, exchangeRates, homeCurrencyCode, tripCurrency,
    defaultAssignee,
    updateSettings, refreshBilling, applyBillingSnapshot, setPeople, createTrip, switchTrip, deleteTrip, updateTrip, renamePerson, removePersonWithReassign,
    resetAccountTrialData, commitCalendarImport,
    setExpenses, addExpense, addExpenses, updateExpense, removeExpense,
    addSettlement, updateSettlement, removeSettlement,
    resolveDuplicateConflicts, undoLastReplace, dismissExpenseDuplicate, replaceUndo,
    addCustomExpenseCategory, removeCustomExpenseCategory,
    setFilterPerson, notify,
    syncEvent, retrySync,
  ]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
