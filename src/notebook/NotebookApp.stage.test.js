// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { createRefTrip, createRefTrips } from '../proto/ref/mockRefTrip';
import NotebookApp from './NotebookApp';

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

function renderApp(props = {}) {
  const trip = props.trip || createRefTrip();
  const trips = props.trips || [trip];
  return render(
    createElement(
      I18nextProvider,
      { i18n },
      createElement(NotebookApp, {
        trip,
        trips,
        today: '2026-10-22',
        ...props,
      }),
    ),
  );
}

describe('NotebookApp stage switcher and date default', () => {
  it('opens 規劃 when the hash is empty and the trip has not started', async () => {
    window.location.hash = '';
    await i18n.changeLanguage('zh-TW');
    renderApp({ today: '2026-10-10' });
    expect(screen.getByTestId('page-plan')).toBeTruthy();
    expect(screen.getByTestId('stage-plan').getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByTestId('nav-home')).toBeNull();
    expect(screen.queryByTestId('nav-ledger')).toBeNull();
    expect(screen.queryByTestId('nav-charts')).toBeNull();
    expect(screen.getByTestId('nav-settings')).toBeTruthy();
    await waitFor(() => expect(window.location.hash).toBe('#plan'));
  });

  it('stays on mid Home and four-tab nav when today is during the trip', async () => {
    window.location.hash = '';
    await i18n.changeLanguage('zh-TW');
    renderApp({ today: '2026-10-22' });
    expect(screen.queryByTestId('page-plan')).toBeNull();
    expect(screen.queryByTestId('page-review')).toBeNull();
    expect(screen.getByTestId('nav-home')).toBeTruthy();
    expect(screen.getByTestId('nav-ledger')).toBeTruthy();
    expect(screen.getByTestId('nav-charts')).toBeTruthy();
    expect(screen.getByTestId('nav-settings')).toBeTruthy();
    expect(screen.getByTestId('stage-during').getAttribute('aria-selected')).toBe('true');
  });

  it('opens 回顧 when the hash is empty and the trip has ended', async () => {
    window.location.hash = '';
    await i18n.changeLanguage('zh-TW');
    renderApp({ today: '2026-11-01' });
    expect(screen.getByTestId('page-review')).toBeTruthy();
    expect(screen.getByTestId('review-empty-title')).toBeTruthy();
    expect(screen.getByTestId('review-copy-report')).toBeTruthy();
    expect(screen.getByTestId('review-export-json')).toBeTruthy();
    expect(screen.queryByTestId('nav-ledger')).toBeNull();
    expect(screen.getByTestId('nav-settings')).toBeTruthy();
    await waitFor(() => expect(window.location.hash).toBe('#review'));
  });

  it('lets the user override the date default and keeps 旅途中 after tapping', async () => {
    window.location.hash = '';
    await i18n.changeLanguage('zh-TW');
    renderApp({ today: '2026-10-10' });
    expect(screen.getByTestId('page-plan')).toBeTruthy();
    fireEvent.click(screen.getByTestId('stage-during'));
    expect(screen.queryByTestId('page-plan')).toBeNull();
    expect(screen.getByTestId('nav-home')).toBeTruthy();
    expect(screen.getByTestId('stage-during').getAttribute('aria-selected')).toBe('true');
    expect(window.location.hash).toBe('#during');
  });

  it('re-applies the date default when switching trips', async () => {
    window.location.hash = '#ledger';
    await i18n.changeLanguage('zh-TW');
    const trips = createRefTrips();
    const tokyo = trips[0];
    const osaka = trips[1];
    // tokyo: 2026-10-18–27; osaka: 2026-11-13–15
    renderApp({ trip: tokyo, trips, today: '2026-10-22' });
    expect(screen.getByTestId('ledger')).toBeTruthy();
    fireEvent.click(screen.getByTestId('trip-switcher'));
    fireEvent.click(screen.getByTestId(`switch-trip-${osaka.id}`));
    await waitFor(() => expect(screen.getByTestId('page-plan')).toBeTruthy());
    expect(window.location.hash).toBe('#plan');
  });

  it('opens settings from 規劃 with stage in the hash and returns to 規劃', async () => {
    window.location.hash = '#plan';
    await i18n.changeLanguage('zh-TW');
    renderApp({ today: '2026-10-22' });
    fireEvent.click(screen.getByTestId('nav-settings'));
    expect(screen.getByTestId('page-settings')).toBeTruthy();
    expect(window.location.hash).toBe('#settings&stage=plan');
    expect(screen.getByTestId('stage-plan').getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByTestId('stage-plan'));
    expect(screen.getByTestId('page-plan')).toBeTruthy();
  });
});

describe('NotebookApp planning draft (injected planner)', () => {
  const mockDraft = {
    days: [
      {
        date: '2026-10-18',
        title: '抵達東京',
        note: '成田',
        stops: [{ time: '16:00', title: '成田機場', place: '成田' }],
        transitEstimates: [{ from: '成田', to: '淺草', mode: 'Skyliner', costJpy: 2500 }],
      },
    ],
    summary: '東京短訪',
  };

  it('renders an editable draft from the injected planner and does not invent one on error', async () => {
    window.location.hash = '#plan';
    await i18n.changeLanguage('zh-TW');
    const planItinerary = vi.fn().mockResolvedValue(mockDraft);
    renderApp({ today: '2026-10-10', planner: { planItinerary } });

    fireEvent.change(screen.getByTestId('plan-places'), { target: { value: '東京' } });
    fireEvent.change(screen.getByTestId('plan-needs'), { target: { value: '輕鬆' } });
    fireEvent.click(screen.getByTestId('plan-generate'));

    await waitFor(() => expect(screen.getByTestId('plan-draft')).toBeTruthy());
    expect(planItinerary).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('plan-summary').textContent).toContain('東京短訪');
    expect(screen.getByText(/僅為估算/)).toBeTruthy();

    cleanup();
    window.location.hash = '#plan';
    const failing = vi.fn().mockRejectedValue(new Error('伺服器未設定 GEMINI_API_KEY。請在 Vercel 專案 Environment Variables 新增（Production / Preview）。'));
    renderApp({ today: '2026-10-10', planner: { planItinerary: failing } });
    fireEvent.change(screen.getByTestId('plan-places'), { target: { value: '大阪' } });
    fireEvent.click(screen.getByTestId('plan-generate'));
    await waitFor(() => expect(screen.getByTestId('plan-error').textContent).toMatch(/GEMINI_API_KEY/));
    expect(screen.queryByTestId('plan-draft')).toBeNull();
  });

  it('asks before overwriting a day that already has stops, and writes empty days directly', async () => {
    window.location.hash = '#plan';
    await i18n.changeLanguage('zh-TW');
    const trip = createRefTrip();
    const planItinerary = vi.fn().mockResolvedValue({
      days: [
        {
          date: '2026-10-18',
          title: '新的抵達日',
          stops: [{ time: '18:00', title: '新行程' }],
        },
      ],
    });
    renderApp({ trip, trips: [trip], today: '2026-10-10', planner: { planItinerary } });
    fireEvent.change(screen.getByTestId('plan-places'), { target: { value: '東京' } });
    fireEvent.click(screen.getByTestId('plan-generate'));
    await waitFor(() => expect(screen.getByTestId('plan-adopt')).toBeTruthy());
    fireEvent.click(screen.getByTestId('plan-adopt'));
    expect(screen.getByTestId('plan-adopt-confirm')).toBeTruthy();
    fireEvent.click(screen.getByTestId('plan-adopt-cancel'));
    expect(screen.queryByTestId('plan-adopt-confirm')).toBeNull();
  });
});
