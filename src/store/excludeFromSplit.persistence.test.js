// @vitest-environment jsdom
import { createElement, useEffect } from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n';
import DataService from '../services/DataService';
import { AppProvider, useApp } from './AppContext';

vi.mock('../lib/supabaseClient', () => ({ supabase: null }));
vi.mock('../services/syncSupabase', () => ({
  bootstrapUserAppData: vi.fn(async () => ({ status: 'local' })),
  enqueuePersistUserAppData: vi.fn(),
  enqueuePullUserAppData: vi.fn(),
}));

function seed() {
  const blob = {
    currentTripId: 'trip-1',
    updatedAt: '2026-10-01T00:00:00.000Z',
    trips: [{
      id: 'trip-1',
      name: 'Tokyo',
      tripCurrency: 'HKD',
      accountingCurrency: 'HKD',
      exchangeRates: { HKD: 1 },
      settings: { people: ['共同', 'A', 'B'] },
      expenses: [{
        id: 'keep',
        store: '店',
        currency: 'HKD',
        originalAmount: 80,
        hkdAmount: 80,
        date: '2026-10-01',
        excludeFromSplit: true,
      }],
    }],
  };
  localStorage.setItem('travel_trips_data', JSON.stringify(blob));
  localStorage.setItem('travel_expenses_data', JSON.stringify(blob.trips[0].expenses));
}

function Probe({ api }) {
  const app = useApp();
  useEffect(() => {
    api.current = app;
  });
  return null;
}

beforeEach(() => {
  localStorage.clear();
  DataService.setStorageScope(null);
  seed();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  DataService.setStorageScope(null);
});

describe('AppContext excludeFromSplit', () => {
  it('keeps the flag when an edit omits it and stores it on add', async () => {
    const api = { current: null };
    render(createElement(AppProvider, null, createElement(Probe, { api })));
    await waitFor(() => {
      expect(api.current?.updateExpense).toEqual(expect.any(Function));
    });

    api.current.updateExpense({
      id: 'keep',
      store: '店',
      currency: 'HKD',
      originalAmount: 80,
      date: '2026-10-01',
    });

    await waitFor(() => {
      const kept = DataService.loadTripsData().trips[0].expenses.find((expense) => expense.id === 'keep');
      expect(kept.excludeFromSplit).toBe(true);
      expect(kept.hkdAmount).toBe(80);
    });

    api.current.addExpense({
      id: 'added',
      store: '新',
      currency: 'HKD',
      originalAmount: 10,
      hkdAmount: 10,
      date: '2026-10-02',
      excludeFromSplit: true,
    });

    await waitFor(() => {
      const added = DataService.loadExpenses().find((expense) => expense.id === 'added');
      expect(added.excludeFromSplit).toBe(true);
    });
  });
});
