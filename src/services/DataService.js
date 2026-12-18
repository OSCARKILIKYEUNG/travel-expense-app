import { CURRENCY_NAMES, DEFAULT_EXCHANGE_RATES, PRESET_TRIPS_DATA } from '../utils/constants';
import { sanitizeCustomExpenseCategoriesArray } from '../utils/expenseCategories';
import { normalizeUiLanguage } from '../utils/locale';
import { normalizeLoginCoverId } from '../utils/loginCoverPreference';
import { blankRatesForAccounting, getAccountingCode } from '../utils/tripMoney';
import { FRANKFURTER_SUPPORTED, rebaseRates } from './ExchangeRateService';

export const KEYS = {
  TRIPS: 'travel_trips_data',
  EXPENSES: 'travel_expenses_data',
  EXPENSES_UPDATED_AT: 'travel_expenses_updated_at',
  LOCAL_UPDATED_AT: 'travel_local_updated_at',
  SETTINGS: 'travel_app_settings',
  PEOPLE: 'travel_people_list',
};

/** 供雲端同步寫入本機快取用（與 internal physicalKey 規則一致） */
export function scopedLocalStorageKey(userId, logicalKey) {
  if (!userId) return logicalKey;
  return `user:${userId}:${logicalKey}`;
}

/** 目前登入使用者（Supabase `user.id`）；未設定時沿用未加前綴鍵名（僅供測試／異常） */
let activeUserId = null;

function physicalKey(logicalKey) {
  if (!activeUserId) return logicalKey;
  return `user:${activeUserId}:${logicalKey}`;
}

function readLogical(logicalKey) {
  try {
    const raw = localStorage.getItem(physicalKey(logicalKey));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeLogical(logicalKey, data) {
  localStorage.setItem(physicalKey(logicalKey), JSON.stringify(data));
}

const COVER_PAYLOAD_KEYS = ['loginCoverSrc', 'loginCoverUrl', 'coverImage', 'loginCoverPrompt'];

function omitCoverPayload(settings) {
  if (!settings || typeof settings !== 'object') return settings;
  for (const key of COVER_PAYLOAD_KEYS) delete settings[key];
  return settings;
}

/** Keep `excludeFromSplit` a real boolean when the expense carries the key. */
export function normalizeStoredExpense(expense) {
  if (!expense || typeof expense !== 'object') return expense;
  if (!Object.prototype.hasOwnProperty.call(expense, 'excludeFromSplit')) return expense;
  const flag = expense.excludeFromSplit === true;
  if (expense.excludeFromSplit === flag) return expense;
  return { ...expense, excludeFromSplit: flag };
}

function normalizeStoredExpenses(expenses) {
  if (!Array.isArray(expenses)) return expenses;
  return expenses.map((expense) => normalizeStoredExpense(expense));
}

function expenseListsEqual(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/** Bump the local content clock. Cloud bootstrap must not treat an older row as newer. */
function markLocalUpdated(at) {
  writeLogical(KEYS.LOCAL_UPDATED_AT, at);
}

/** 從所有旅程掃描曾用記帳幣／旅程幣，供首次填入全域重用清單 */
function buildSavedCurrencyListsFromTrips() {
  const data = readLogical(KEYS.TRIPS);
  const acc = new Set();
  const tripC = new Set();
  for (const t of data?.trips || []) {
    const a = String(t.accountingCurrency || '')
      .toUpperCase()
      .slice(0, 3);
    if (/^[A-Z]{3}$/.test(a)) acc.add(a);
    (t.customAccountingCodes || []).forEach((c) => {
      const x = String(c)
        .toUpperCase()
        .slice(0, 3);
      if (/^[A-Z]{3}$/.test(x)) acc.add(x);
    });
    const tc = String(t.tripCurrency || '')
      .toUpperCase()
      .slice(0, 3);
    if (/^[A-Z]{3}$/.test(tc)) tripC.add(tc);
    (t.customTripCurrencyCodes || []).forEach((c) => {
      const x = String(c)
        .toUpperCase()
        .slice(0, 3);
      if (/^[A-Z]{3}$/.test(x)) tripC.add(x);
    });
  }
  return {
    savedAccountingCodes: [...acc].sort(),
    savedTripCurrencies: [...tripC].sort(),
  };
}

function stripLegacyCurrencyFromSettings() {
  const settings = readLogical(KEYS.SETTINGS);
  if (!settings) return;
  const next = { ...settings };
  delete next.homeCurrency;
  delete next.customCurrencyCode;
  delete next.customCurrencyRate;
  delete next.exchangeRates;
  delete next.exchangeRatesUpdatedAt;
  next._currencyMigratedToTrips = true;
  writeLogical(KEYS.SETTINGS, next);
}

/**
 * 將全域設定中的本幣／匯率併入各旅程（僅執行一次），並自 trip.settings 抬升舊欄位。
 */
function migrateTripsCurrency(data) {
  const settings = readLogical(KEYS.SETTINGS);
  const globalMigrated = settings?._currencyMigratedToTrips;
  let dirty = false;

  for (const trip of data.trips || []) {
    if (!trip.tripCurrency) {
      trip.tripCurrency = 'JPY';
      dirty = true;
    }
    if (trip.settings?.exchangeRates && trip.exchangeRates == null) {
      trip.exchangeRates = { ...trip.settings.exchangeRates };
      delete trip.settings.exchangeRates;
      dirty = true;
    }
    if (trip.settings?.homeCurrency != null && trip.accountingCurrency == null) {
      const h = trip.settings.homeCurrency;
      trip.accountingCurrency =
        h === 'OTHER' && trip.settings.customCurrencyCode
          ? String(trip.settings.customCurrencyCode).toUpperCase().slice(0, 3)
          : h;
      trip.accountingIsCustom = h === 'OTHER';
      delete trip.settings.homeCurrency;
      delete trip.settings.customCurrencyCode;
      delete trip.settings.customCurrencyRate;
      dirty = true;
    }
    if (trip.accountingCurrency == null) {
      if (!globalMigrated && settings?.homeCurrency) {
        const gh = settings.homeCurrency;
        trip.accountingCurrency =
          gh === 'OTHER' && settings.customCurrencyCode?.length === 3
            ? String(settings.customCurrencyCode).toUpperCase().slice(0, 3)
            : gh || 'HKD';
        trip.accountingIsCustom = gh === 'OTHER';
      } else {
        trip.accountingCurrency = 'HKD';
        trip.accountingIsCustom = false;
      }
      dirty = true;
    }
    if (trip.accountingIsCustom == null) {
      trip.accountingIsCustom = false;
      dirty = true;
    }
    if (!Array.isArray(trip.customAccountingCodes)) {
      trip.customAccountingCodes = [];
      dirty = true;
    }
    if (!Array.isArray(trip.manualRateCodes)) {
      trip.manualRateCodes = [];
      dirty = true;
    }
    if (!Array.isArray(trip.exchangeRateUserEditedCodes)) {
      trip.exchangeRateUserEditedCodes = [];
      dirty = true;
    }
    if (!Array.isArray(trip.customTripCurrencyCodes)) {
      trip.customTripCurrencyCodes = [];
      dirty = true;
    }
    {
      const tcur = String(trip.tripCurrency || '')
        .toUpperCase()
        .slice(0, 3);
      if (trip.tripCurrencyIsCustom == null) {
        trip.tripCurrencyIsCustom = !!(
          tcur &&
          /^[A-Z]{3}$/.test(tcur) &&
          !CURRENCY_NAMES[tcur]
        );
        dirty = true;
      }
    }
    if (!trip.exchangeRates || Object.keys(trip.exchangeRates).length === 0) {
      if (!globalMigrated && settings?.exchangeRates && Object.keys(settings.exchangeRates).length) {
        trip.exchangeRates = { ...settings.exchangeRates };
        trip.exchangeRatesUpdatedAt = trip.exchangeRatesUpdatedAt ?? settings.exchangeRatesUpdatedAt ?? null;
      } else {
        trip.exchangeRates = { ...DEFAULT_EXCHANGE_RATES };
        trip.exchangeRatesUpdatedAt = trip.exchangeRatesUpdatedAt ?? null;
      }
      dirty = true;
    }
    const ac = String(trip.accountingCurrency).toUpperCase().slice(0, 3);
    if (trip.exchangeRates[ac] == null) {
      trip.exchangeRates[ac] = 1;
      dirty = true;
    }
  }

  stripLegacyCurrencyFromSettings();

  return dirty;
}

function applyAccountingRatesAfterChange(trip, prevCode, prevIsCustom) {
  const newCode = getAccountingCode(trip);
  const newIsCustom = !!trip.accountingIsCustom;
  if (newCode === prevCode && newIsCustom === prevIsCustom) return;
  if (newIsCustom || !FRANKFURTER_SUPPORTED.has(newCode)) {
    trip.exchangeRates = blankRatesForAccounting(newCode);
    trip.exchangeRatesUpdatedAt = null;
    return;
  }
  if (prevIsCustom || !FRANKFURTER_SUPPORTED.has(prevCode)) {
    trip.exchangeRates = rebaseRates({ ...DEFAULT_EXCHANGE_RATES }, newCode);
    trip.exchangeRatesUpdatedAt = null;
    return;
  }
  if (newCode !== prevCode) {
    trip.exchangeRates = rebaseRates({ ...(trip.exchangeRates || DEFAULT_EXCHANGE_RATES) }, newCode);
    trip.exchangeRatesUpdatedAt = null;
  }
}

function stampFrom(now) {
  if (now instanceof Date && !Number.isNaN(now.getTime())) return now;
  if (typeof now === 'number' && Number.isFinite(now)) return new Date(now);
  if (typeof now === 'string' && now) {
    const parsed = new Date(now);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function optionalSettlementExpenseId(value) {
  if (value == null) return '';
  return String(value).trim();
}

/**
 * Empty JPY trip / HKD accounting shell, matching createTrip's rate init
 * without copying people, expenses, days, or dates from an existing trip.
 */
function buildJpyHkdShell({ name, now, idSuffix }) {
  const stamp = stampFrom(now);
  const accountingCurrency = 'HKD';
  return {
    id: `trip-${stamp.getTime()}${idSuffix ? `-${idSuffix}` : ''}`,
    name: String(name || '新旅程').trim() || '新旅程',
    tripCurrency: 'JPY',
    tripCurrencyIsCustom: false,
    customTripCurrencyCodes: [],
    accountingCurrency,
    accountingIsCustom: false,
    customAccountingCodes: [],
    exchangeRates: rebaseRates({ ...DEFAULT_EXCHANGE_RATES }, accountingCurrency),
    exchangeRatesUpdatedAt: null,
    manualRateCodes: [],
    exchangeRateUserEditedCodes: [],
    createdAt: stamp.toISOString(),
    expenses: [],
    settings: { people: ['共同'] },
  };
}

const DataService = {
  loadTripsData() {
    const stored = readLogical(KEYS.TRIPS);
    const data = stored ? { ...stored, trips: [...stored.trips] } : { ...PRESET_TRIPS_DATA };
    if (!stored) {
      writeLogical(KEYS.TRIPS, data);
    }
    const dirty = migrateTripsCurrency(data);
    if (dirty) writeLogical(KEYS.TRIPS, data);
    return data;
  },

  saveTripsData(data) {
    const updatedAt = new Date().toISOString();
    data.updatedAt = updatedAt;
    writeLogical(KEYS.TRIPS, data);
    markLocalUpdated(updatedAt);
  },

  getCurrentTrip(tripsData) {
    return (
      tripsData.trips.find((t) => t.id === tripsData.currentTripId) ||
      tripsData.trips[0]
    );
  },

  switchTrip(tripId, currentExpenses) {
    const tripsData = this.loadTripsData();
    const current = this.getCurrentTrip(tripsData);
    if (current) current.expenses = currentExpenses;
    tripsData.currentTripId = tripId;
    this.saveTripsData(tripsData);
    const next = this.getCurrentTrip(tripsData);
    return next ? next.expenses : [];
  },

  /**
   * @param {object} [options]
   * @param {string} [options.accountingCurrency]
   * @param {boolean} [options.accountingIsCustom]
   * @param {string[]} [options.customAccountingCodes]
   * @param {boolean} [options.tripCurrencyIsCustom]
   * @param {string[]} [options.customTripCurrencyCodes]
   */
  createTrip(name, startDate, tripCurrency, options = {}) {
    const tripsData = this.loadTripsData();
    const cur = this.getCurrentTrip(tripsData);
    const ac =
      options.accountingCurrency != null
        ? String(options.accountingCurrency).toUpperCase().slice(0, 3)
        : cur?.accountingCurrency || 'HKD';
    const isCustom =
      options.accountingIsCustom != null ? !!options.accountingIsCustom : !!cur?.accountingIsCustom;
    const customCodes = Array.isArray(options.customAccountingCodes)
      ? [...options.customAccountingCodes]
      : [...(cur?.customAccountingCodes || [])];

    let exchangeRates;
    let exchangeRatesUpdatedAt = null;
    if (isCustom || !FRANKFURTER_SUPPORTED.has(ac)) {
      exchangeRates = blankRatesForAccounting(ac);
    } else {
      exchangeRates = rebaseRates({ ...DEFAULT_EXCHANGE_RATES }, ac);
    }

    const tcCode = String(tripCurrency || 'JPY')
      .toUpperCase()
      .slice(0, 3);
    const tripIsCustom =
      options.tripCurrencyIsCustom != null
        ? !!options.tripCurrencyIsCustom
        : !!cur?.tripCurrencyIsCustom;
    const customTripCodes = Array.isArray(options.customTripCurrencyCodes)
      ? [...options.customTripCurrencyCodes]
      : [...(cur?.customTripCurrencyCodes || [])];

    const peopleSource = cur?.settings?.people || tripsData.trips[0]?.settings?.people || ['共同'];
    const newTrip = {
      id: `trip-${Date.now()}`,
      name,
      startDate,
      tripCurrency: tcCode || 'JPY',
      tripCurrencyIsCustom: tripIsCustom,
      customTripCurrencyCodes: customTripCodes,
      accountingCurrency: ac,
      accountingIsCustom: isCustom,
      customAccountingCodes: customCodes,
      exchangeRates,
      exchangeRatesUpdatedAt,
      manualRateCodes: [],
      exchangeRateUserEditedCodes: [],
      createdAt: new Date().toISOString(),
      expenses: [],
      settings: { people: [...peopleSource] },
    };
    tripsData.trips.push(newTrip);
    tripsData.currentTripId = newTrip.id;
    this.saveTripsData(tripsData);
    return newTrip;
  },

  deleteTrip(tripId) {
    const tripsData = this.loadTripsData();
    if (tripsData.trips.length <= 1) return false;
    tripsData.trips = tripsData.trips.filter((t) => t.id !== tripId);
    if (tripsData.currentTripId === tripId) {
      tripsData.currentTripId = tripsData.trips[0].id;
    }
    this.saveTripsData(tripsData);
    return true;
  },

  updateCurrentTripExpenses(expenses) {
    const tripsData = this.loadTripsData();
    const current = this.getCurrentTrip(tripsData);
    if (!current) return;
    // Skip identical writes so a reload does not stamp "now" and look newer than cloud.
    const nextExpenses = normalizeStoredExpenses(expenses);
    if (expenseListsEqual(current.expenses, nextExpenses)) return;
    current.expenses = nextExpenses;
    this.saveTripsData(tripsData);
  },

  /**
   * 合併更新旅程欄位；變更記帳幣時自動重算或清空匯率表。
   * 支援手帳擴充欄位：`endDate`、`days`（提供 `patch.days` 時以淺拷貝整份取代 `trip.days`，方便增刪改單日）、
   * `lastPayment`、以及 `settings` 合併（含 `budget: number | null`，且保證不抹除既有 `people`）。
   */
  patchTrip(tripId, patch) {
    if (!patch || typeof patch !== 'object') return false;
    const tripsData = this.loadTripsData();
    const trip = tripsData.trips.find((t) => t.id === tripId);
    if (!trip) return false;

    const prevCode = getAccountingCode(trip);
    const prevIsCustom = !!trip.accountingIsCustom;

    if (patch.name != null) {
      const trimmed = String(patch.name).trim();
      if (trimmed) trip.name = trimmed;
    }
    if (patch.startDate !== undefined) {
      const rawStart = patch.startDate == null ? '' : String(patch.startDate).trim();
      if (rawStart) trip.startDate = rawStart;
    }
    if (patch.endDate !== undefined) {
      const rawEnd = patch.endDate == null ? '' : String(patch.endDate).trim();
      trip.endDate = rawEnd || null;
    }
    if (patch.days !== undefined) {
      if (patch.days && typeof patch.days === 'object' && !Array.isArray(patch.days)) {
        trip.days = { ...patch.days };
      } else if (patch.days === null) {
        trip.days = {};
      }
    }
    if (patch.lastPayment !== undefined) {
      if (patch.lastPayment === 'cash' || patch.lastPayment === 'card') {
        trip.lastPayment = patch.lastPayment;
      } else if (patch.lastPayment === null || patch.lastPayment === '') {
        trip.lastPayment = null;
      }
    }
    if (
      (patch.settings && typeof patch.settings === 'object' && !Array.isArray(patch.settings)) ||
      patch.budget !== undefined
    ) {
      const prevSettings =
        trip.settings && typeof trip.settings === 'object' && !Array.isArray(trip.settings)
          ? trip.settings
          : {};
      const prevPeople =
        Array.isArray(prevSettings.people) && prevSettings.people.length > 0
          ? [...prevSettings.people]
          : ['共同'];
      const incoming =
        patch.settings && typeof patch.settings === 'object' && !Array.isArray(patch.settings)
          ? patch.settings
          : {};
      const nextSettings = {
        ...prevSettings,
        ...incoming,
        people:
          Array.isArray(incoming.people) && incoming.people.length > 0
            ? [...incoming.people]
            : prevPeople,
      };
      const rawBudget = incoming.budget !== undefined ? incoming.budget : patch.budget;
      if (rawBudget !== undefined) {
        if (typeof rawBudget === 'number' && Number.isFinite(rawBudget) && rawBudget > 0) {
          nextSettings.budget = rawBudget;
        } else if (typeof rawBudget === 'string' && rawBudget.trim() !== '') {
          const parsed = Number(rawBudget.replace(/[,\s]/g, ''));
          nextSettings.budget = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
        } else {
          nextSettings.budget = null;
        }
      }
      trip.settings = nextSettings;
    }
    if (patch.tripCurrency != null) {
      const code = String(patch.tripCurrency).toUpperCase().slice(0, 3);
      trip.tripCurrency = code;
    }
    if (patch.tripCurrencyIsCustom != null) {
      trip.tripCurrencyIsCustom = !!patch.tripCurrencyIsCustom;
    }
    if (patch.customTripCurrencyCodes != null) {
      trip.customTripCurrencyCodes = [...patch.customTripCurrencyCodes];
    }
    if (patch.accountingCurrency != null) {
      trip.accountingCurrency = String(patch.accountingCurrency).toUpperCase().slice(0, 3);
    }
    if (patch.accountingIsCustom != null) {
      trip.accountingIsCustom = !!patch.accountingIsCustom;
    }
    if (patch.customAccountingCodes != null) {
      trip.customAccountingCodes = [...patch.customAccountingCodes];
    }

    const accountingTouched =
      patch.accountingCurrency != null ||
      patch.accountingIsCustom != null;
    if (accountingTouched) {
      applyAccountingRatesAfterChange(trip, prevCode, prevIsCustom);
    }

    if (patch.exchangeRates != null) {
      trip.exchangeRates = { ...patch.exchangeRates };
    }
    if (patch.manualRateCodes != null) {
      trip.manualRateCodes = [...patch.manualRateCodes];
    }
    if (patch.exchangeRateUserEditedCodes != null) {
      trip.exchangeRateUserEditedCodes = [...patch.exchangeRateUserEditedCodes];
    }
    if (patch.exchangeRatesUpdatedAt !== undefined) {
      trip.exchangeRatesUpdatedAt = patch.exchangeRatesUpdatedAt;
    }

    this.saveTripsData(tripsData);
    return true;
  },

  // ── Expenses ───────────────────────────────────────
  loadExpenses() {
    const saved = readLogical(KEYS.EXPENSES);
    if (saved) return saved;
    const tripsData = this.loadTripsData();
    const trip = this.getCurrentTrip(tripsData);
    return trip?.expenses || [];
  },

  saveExpenses(expenses) {
    const updatedAt = new Date().toISOString();
    writeLogical(KEYS.EXPENSES, normalizeStoredExpenses(expenses));
    writeLogical(KEYS.EXPENSES_UPDATED_AT, updatedAt);
    markLocalUpdated(updatedAt);
  },

  // ── Settings ───────────────────────────────────────
  _migrateRates(oldRates) {
    const out = {};
    for (const [code, rate] of Object.entries(oldRates)) {
      out[code] = rate > 0 ? parseFloat((1 / rate).toPrecision(6)) : 1;
    }
    return out;
  },

  _isOldRateFormat(saved) {
    return saved && !saved.homeCurrency;
  },

  loadSettings() {
    this.loadTripsData();

    const saved = readLogical(KEYS.SETTINGS);
    if (saved) {
      if (this._isOldRateFormat(saved)) {
        const migratedRates = this._migrateRates(saved.exchangeRates || {});
        const homeCurrency =
          saved.defaultCurrency && saved.defaultCurrency !== 'OTHER'
            ? saved.defaultCurrency
            : 'HKD';
        const customRate =
          saved.customCurrencyRate && saved.customCurrencyRate > 0
            ? parseFloat((1 / saved.customCurrencyRate).toPrecision(6))
            : 1;
        const { apiKey: _omitKey, modelName: _omitModel, ...rest } = saved;
        const migrated = {
          ...rest,
          exchangeRates: { ...DEFAULT_EXCHANGE_RATES, ...migratedRates },
          homeCurrency,
          customCurrencyCode: saved.customCurrencyCode || '',
          customCurrencyRate: customRate,
          uiLanguage: normalizeUiLanguage(saved.uiLanguage),
          exchangeRatesUpdatedAt: null,
          loginCoverId: normalizeLoginCoverId(saved.loginCoverId),
        };
        delete migrated.defaultCurrency;
        writeLogical(KEYS.SETTINGS, migrated);
      }

      this.loadTripsData();
      stripLegacyCurrencyFromSettings();

      const latest = readLogical(KEYS.SETTINGS);
      const fromTrips = buildSavedCurrencyListsFromTrips();
      const savedAccountingCodes = Array.isArray(latest?.savedAccountingCodes)
        ? latest.savedAccountingCodes
        : fromTrips.savedAccountingCodes;
      const savedTripCurrencies = Array.isArray(latest?.savedTripCurrencies)
        ? latest.savedTripCurrencies
        : fromTrips.savedTripCurrencies;
      const customExpenseCategories = sanitizeCustomExpenseCategoriesArray(
        latest?.customExpenseCategories,
      );
      const loginCoverId = normalizeLoginCoverId(latest?.loginCoverId);
      const out = {
        uiLanguage: normalizeUiLanguage(latest?.uiLanguage ?? 'zh-TW'),
        savedAccountingCodes,
        savedTripCurrencies,
        customExpenseCategories,
        loginCoverId,
        ...(latest?.apiKey != null ? { apiKey: latest.apiKey } : {}),
        ...(latest?.modelName != null ? { modelName: latest.modelName } : {}),
      };
      const hasCoverPayload = COVER_PAYLOAD_KEYS.some((key) => latest && Object.prototype.hasOwnProperty.call(latest, key));
      if (
        !Array.isArray(latest?.savedAccountingCodes) ||
        !Array.isArray(latest?.savedTripCurrencies) ||
        JSON.stringify(latest?.customExpenseCategories || []) !== JSON.stringify(customExpenseCategories) ||
        latest?.loginCoverId !== loginCoverId ||
        hasCoverPayload
      ) {
        writeLogical(KEYS.SETTINGS, omitCoverPayload({
          ...latest,
          savedAccountingCodes,
          savedTripCurrencies,
          customExpenseCategories,
          loginCoverId,
        }));
      }
      return out;
    }
    const fromTrips = buildSavedCurrencyListsFromTrips();
    return {
      uiLanguage: 'zh-TW',
      savedAccountingCodes: fromTrips.savedAccountingCodes,
      savedTripCurrencies: fromTrips.savedTripCurrencies,
      customExpenseCategories: [],
      loginCoverId: normalizeLoginCoverId(undefined),
    };
  },

  saveSettings(settings) {
    const prev = readLogical(KEYS.SETTINGS) || {};
    const next = {
      ...prev,
      ...settings,
    };
    if (Object.prototype.hasOwnProperty.call(next, 'loginCoverId')) {
      next.loginCoverId = normalizeLoginCoverId(next.loginCoverId);
    }
    omitCoverPayload(next);
    writeLogical(KEYS.SETTINGS, next);
  },

  // ── Settlements (已還錢) ────────────────────────────
  _newSettlementId() {
    return `stl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  },

  /**
   * Append a repayment on a trip. Creates `trip.settlements` only when the first
   * row is added — never writes an empty array just because the field was missing.
   * @returns {object|null} the stored settlement row
   */
  addSettlement(tripId, settlement) {
    if (!settlement || typeof settlement !== 'object') return null;
    const tripsData = this.loadTripsData();
    const trip = tripsData.trips.find((t) => t.id === tripId);
    if (!trip) return null;
    const now = new Date().toISOString();
    const row = {
      id: settlement.id || this._newSettlementId(),
      tripId,
      from: String(settlement.from ?? '').trim(),
      to: String(settlement.to ?? '').trim(),
      amount: Number(settlement.amount),
      currency: settlement.currency,
      hkdAmount: Number(settlement.hkdAmount),
      rate: settlement.rate,
      date: settlement.date,
      note: settlement.note == null ? '' : String(settlement.note),
      createdAt: settlement.createdAt || now,
      updatedAt: settlement.updatedAt || now,
    };
    const linkedExpenseId = optionalSettlementExpenseId(settlement.expenseId);
    if (linkedExpenseId) row.expenseId = linkedExpenseId;
    if (!Array.isArray(trip.settlements)) trip.settlements = [];
    trip.settlements.push(row);
    this.saveTripsData(tripsData);
    return row;
  },

  /**
   * Patch one settlement by id. Does not create an empty settlements array.
   * @returns {object|null} the updated row
   */
  updateSettlement(tripId, settlementId, patch) {
    if (!patch || typeof patch !== 'object') return null;
    const tripsData = this.loadTripsData();
    const trip = tripsData.trips.find((t) => t.id === tripId);
    if (!trip || !Array.isArray(trip.settlements)) return null;
    const idx = trip.settlements.findIndex((s) => s && s.id === settlementId);
    if (idx < 0) return null;
    const prev = trip.settlements[idx];
    const next = {
      ...prev,
      ...patch,
      id: prev.id,
      tripId: prev.tripId,
      updatedAt: new Date().toISOString(),
    };
    if (patch.from !== undefined) next.from = String(patch.from ?? '').trim();
    if (patch.to !== undefined) next.to = String(patch.to ?? '').trim();
    if (patch.amount !== undefined) next.amount = Number(patch.amount);
    if (patch.hkdAmount !== undefined) next.hkdAmount = Number(patch.hkdAmount);
    if (patch.note !== undefined) next.note = patch.note == null ? '' : String(patch.note);
    if (Object.prototype.hasOwnProperty.call(patch, 'expenseId')) {
      const linkedExpenseId = optionalSettlementExpenseId(patch.expenseId);
      if (linkedExpenseId) next.expenseId = linkedExpenseId;
      else delete next.expenseId;
    }
    trip.settlements[idx] = next;
    this.saveTripsData(tripsData);
    return next;
  },

  /**
   * Remove one settlement by id. Leaves `[]` only after an explicit delete emptied it.
   * @returns {boolean}
   */
  removeSettlement(tripId, settlementId) {
    const tripsData = this.loadTripsData();
    const trip = tripsData.trips.find((t) => t.id === tripId);
    if (!trip || !Array.isArray(trip.settlements)) return false;
    const next = trip.settlements.filter((s) => s && s.id !== settlementId);
    if (next.length === trip.settlements.length) return false;
    trip.settlements = next;
    this.saveTripsData(tripsData);
    return true;
  },

  // ── People ─────────────────────────────────────────
  loadPeople() {
    const saved = readLogical(KEYS.PEOPLE);
    if (saved) return saved;
    const preset = PRESET_TRIPS_DATA.trips[0]?.settings?.people;
    return preset || ['共同', '人物A', '人物B'];
  },

  savePeople(people) {
    writeLogical(KEYS.PEOPLE, people);
  },

  syncPersonNameInAllTrips(oldName, newName) {
    const tripsData = this.loadTripsData();
    for (const trip of tripsData.trips) {
      const list = trip.settings?.people;
      if (Array.isArray(list) && list.some((p) => p === oldName)) {
        trip.settings = {
          ...trip.settings,
          people: list.map((p) => (p === oldName ? newName : p)),
        };
      }
      // Settlements live on the trip blob; rename from/to even when people list already matched.
      if (Array.isArray(trip.settlements) && trip.settlements.length > 0) {
        trip.settlements = trip.settlements.map((s) => {
          let next = s;
          if (s?.from === oldName) next = { ...next, from: newName };
          if (s?.to === oldName) next = { ...next, to: newName };
          return next;
        });
      }
    }
    this.saveTripsData(tripsData);
  },

  reassignExpenseCategoryInAllTrips(fromCategory, toCategory) {
    const from = String(fromCategory || '').trim();
    const to = String(toCategory || '').trim();
    if (!from || !to || from === to) return;
    const tripsData = this.loadTripsData();
    for (const trip of tripsData.trips) {
      trip.expenses = (trip.expenses || []).map((e) =>
        e.category === from ? { ...e, category: to } : e,
      );
    }
    this.saveTripsData(tripsData);
    const cur = this.getCurrentTrip(tripsData);
    if (cur?.expenses) {
      this.saveExpenses(cur.expenses);
    }
  },

  removePersonAndReassignAll(deletedName, reassignTo) {
    const tripsData = this.loadTripsData();
    let droppedSettlements = 0;
    const mapExp = (e) => {
      let next = { ...e };
      if (next.assignedTo === deletedName) next.assignedTo = reassignTo;
      if (next.items?.length) {
        next.items = next.items.map((it) =>
          it.assignedTo === deletedName ? { ...it, assignedTo: reassignTo } : it
        );
      }
      return next;
    };
    for (const trip of tripsData.trips) {
      const pl = trip.settings?.people;
      if (Array.isArray(pl)) {
        trip.settings = { ...trip.settings, people: pl.filter((p) => p !== deletedName) };
      }
      trip.expenses = (trip.expenses || []).map(mapExp);
      if (Array.isArray(trip.settlements) && trip.settlements.length > 0) {
        const kept = [];
        for (const s of trip.settlements) {
          const from = s?.from === deletedName ? reassignTo : s?.from;
          const to = s?.to === deletedName ? reassignTo : s?.to;
          if (from === to) {
            droppedSettlements += 1;
            continue;
          }
          kept.push(from === s.from && to === s.to ? s : { ...s, from, to });
        }
        trip.settlements = kept;
      }
    }
    this.saveTripsData(tripsData);
    const cur = this.getCurrentTrip(tripsData);
    if (cur?.expenses) {
      this.saveExpenses(cur.expenses);
    }
    return { droppedSettlements };
  },

  /**
   * Replace every trip with one blank JPY/HKD trip (no dates, days, expenses,
   * budget, or settlements) and persist people/expenses so presets cannot return.
   * Does not touch auth or app settings. Bypasses deleteTrip's last-trip guard.
   *
   * @param {{ now?: Date | number | string }} [options]
   */
  resetAccountTrialData({ now } = {}) {
    const trip = buildJpyHkdShell({ name: '新旅程', now, idSuffix: 'blank' });
    const data = { trips: [trip], currentTripId: trip.id };
    this.saveTripsData(data);
    const stamp = stampFrom(now);
    if (now != null) {
      const iso = stamp.toISOString();
      data.updatedAt = iso;
      writeLogical(KEYS.TRIPS, data);
      markLocalUpdated(iso);
    }
    this.savePeople(['共同']);
    this.saveExpenses([]);
    if (now != null) {
      const iso = stamp.toISOString();
      writeLogical(KEYS.EXPENSES_UPDATED_AT, iso);
      markLocalUpdated(iso);
    }
    return this.loadTripsData();
  },

  /**
   * Append one empty JPY/HKD trip for a calendar import when the account has no trips.
   * People are exactly ['共同'] — demo people are not copied. Does not toast.
   *
   * @param {{ name?: string, startDate?: string, endDate?: string, now?: Date | number | string }} [options]
   */
  createEmptyAccountTrip({ name = '新旅程', startDate, endDate, now } = {}) {
    const trip = buildJpyHkdShell({ name, now, idSuffix: 'import' });
    if (startDate) trip.startDate = startDate;
    if (endDate) trip.endDate = endDate;
    const tripsData = this.loadTripsData();
    if (!Array.isArray(tripsData.trips)) tripsData.trips = [];
    tripsData.trips.push(trip);
    tripsData.currentTripId = trip.id;
    this.saveTripsData(tripsData);
    this.savePeople(['共同']);
    this.saveExpenses([]);
    return trip;
  },

  /**
   * 登入後依 Supabase user.id 區分 localStorage；須在 AppProvider 首次 render 前呼叫。
   * @param {string | null} userId
   */
  setStorageScope(userId) {
    activeUserId = userId && typeof userId === 'string' ? userId : null;
  },
};

export default DataService;
