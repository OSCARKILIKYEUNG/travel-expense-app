// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { createRefTrip, createRefTrips } from '../proto/ref/mockRefTrip';
import NotebookApp from './NotebookApp';
import { planDraftStorageKey } from './PlanView';
import { summarizeTripMaterial } from './ReviewView';

afterEach(() => {
  cleanup();
  window.location.hash = '';
  window.localStorage?.clear();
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

describe('NotebookApp Model A magazine hub, stage switcher, and date defaults', () => {
  it('opens #magazine (page-magazine) on empty hash across before, during, and after trip dates, highlighting 本期焦點 accordingly', async () => {
    await i18n.changeLanguage('zh-TW');

    // Before trip (2026-10-10 < 2026-10-18) -> focus on plan
    window.location.hash = '';
    const beforeView = renderApp({ today: '2026-10-10' });
    expect(screen.getByTestId('page-magazine')).toBeTruthy();
    expect(screen.getByTestId('magazine-masthead')).toBeTruthy();
    expect(screen.getByTestId('magazine-toc')).toBeTruthy();
    expect(screen.getByTestId('magazine-plate-plan').getAttribute('data-cover-id')).toBe('tokyo');
    expect(screen.getByTestId('magazine-plate-during').getAttribute('data-cover-id')).toBe('kyoto');
    expect(screen.getByTestId('magazine-plate-review').getAttribute('data-cover-id')).toBe('kyushu');
    const creditsLink = screen.getByTestId('magazine-cover-credits');
    expect(creditsLink.getAttribute('href')).toBe('/login-cover-credits.html');
    expect(creditsLink.textContent).toBe('封面插畫致謝');
    expect(within(screen.getByTestId('magazine-page-plan')).getByTestId('magazine-focus').textContent).toBe('本期焦點');
    expect(within(screen.getByTestId('magazine-page-during')).queryByTestId('magazine-focus')).toBeNull();
    expect(within(screen.getByTestId('magazine-page-review')).queryByTestId('magazine-focus')).toBeNull();
    expect(screen.queryByTestId('nav')).toBeNull();
    expect(screen.getByTestId('header-settings')).toBeTruthy();
    expect(screen.getByTestId('stage-magazine').getAttribute('aria-current')).toBe('page');
    await waitFor(() => expect(window.location.hash).toBe('#magazine'));
    beforeView.unmount();

    // During trip (2026-10-22 in 2026-10-18..27) -> focus on during
    window.location.hash = '';
    const duringView = renderApp({ today: '2026-10-22' });
    expect(screen.getByTestId('page-magazine')).toBeTruthy();
    expect(within(screen.getByTestId('magazine-page-during')).getByTestId('magazine-focus').textContent).toBe('本期焦點');
    expect(within(screen.getByTestId('magazine-page-plan')).queryByTestId('magazine-focus')).toBeNull();
    expect(screen.queryByTestId('nav')).toBeNull();
    await waitFor(() => expect(window.location.hash).toBe('#magazine'));
    duringView.unmount();

    // After trip (2026-11-01 > 2026-10-27) -> focus on review
    window.location.hash = '';
    renderApp({ today: '2026-11-01' });
    expect(screen.getByTestId('page-magazine')).toBeTruthy();
    expect(within(screen.getByTestId('magazine-page-review')).getByTestId('magazine-focus').textContent).toBe('本期焦點');
    expect(within(screen.getByTestId('magazine-page-during')).queryByTestId('magazine-focus')).toBeNull();
    expect(screen.queryByTestId('nav')).toBeNull();
    await waitFor(() => expect(window.location.hash).toBe('#magazine'));
  });

  it('opens chapters from magazine primary CTAs and returns to #magazine via header 目錄', async () => {
    window.location.hash = '';
    await i18n.changeLanguage('zh-TW');
    renderApp({ today: '2026-10-10' });

    fireEvent.click(screen.getByTestId('magazine-open-plan'));
    expect(screen.getByTestId('page-plan')).toBeTruthy();
    expect(screen.getByTestId('chapter-plate-plan').getAttribute('data-cover-id')).toBe('tokyo');
    expect(window.location.hash).toBe('#plan');
    expect(screen.queryByTestId('nav')).toBeNull();
    expect(screen.getByTestId('header-settings')).toBeTruthy();

    // Return to magazine hub via 目錄
    fireEvent.click(screen.getByTestId('stage-magazine'));
    expect(screen.getByTestId('page-magazine')).toBeTruthy();
    expect(window.location.hash).toBe('#magazine');

    // Open 旅途中 from hub -> 4-tab nav appears
    fireEvent.click(screen.getByTestId('magazine-open-during'));
    expect(screen.getByTestId('home')).toBeTruthy();
    expect(window.location.hash).toBe('#during');
    expect(screen.getByTestId('nav-home')).toBeTruthy();
    expect(screen.getByTestId('nav-ledger')).toBeTruthy();
    expect(screen.getByTestId('nav-charts')).toBeTruthy();
    expect(screen.getByTestId('nav-settings')).toBeTruthy();

    // Return to magazine hub and open 回顧
    fireEvent.click(screen.getByTestId('stage-magazine'));
    expect(screen.getByTestId('page-magazine')).toBeTruthy();
    fireEvent.click(screen.getByTestId('magazine-open-review'));
    expect(screen.getByTestId('page-review')).toBeTruthy();
    expect(screen.getByTestId('chapter-plate-review').getAttribute('data-cover-id')).toBe('kyushu');
    expect(window.location.hash).toBe('#review');
    expect(screen.queryByTestId('nav')).toBeNull();
  });

  it('echoes a saved loginCoverId (such as osaka) in the issue masthead while keeping the 3 chapter plates Tokyo / Kyoto / Kyushu', async () => {
    window.location.hash = '#magazine';
    await i18n.changeLanguage('zh-TW');
    renderApp({ today: '2026-10-22', loginCoverId: 'osaka' });

    const mastheadCover = screen.getByTestId('magazine-masthead-cover');
    expect(mastheadCover.getAttribute('data-cover-id')).toBe('osaka');
    expect(screen.getByTestId('magazine-plate-plan').getAttribute('data-cover-id')).toBe('tokyo');
    expect(screen.getByTestId('magazine-plate-during').getAttribute('data-cover-id')).toBe('kyoto');
    expect(screen.getByTestId('magazine-plate-review').getAttribute('data-cover-id')).toBe('kyushu');

    // Alt text describes scenic-ink illustrations, never photographs
    for (const stage of ['plan', 'during', 'review']) {
      const img = within(screen.getByTestId(`magazine-plate-${stage}`)).getByRole('img');
      expect(img.getAttribute('alt')).toContain('手繪墨線風景插畫');
      expect(img.getAttribute('alt')).not.toMatch(/照片|相片|photo/i);
    }
  });

  it('shows override banner when viewing a non-default chapter and lets the user return to the default stage', async () => {
    window.location.hash = '#plan';
    await i18n.changeLanguage('zh-TW');
    // Today is during the trip (Day 5), but user is viewing #plan
    renderApp({ today: '2026-10-22' });
    expect(screen.getByTestId('page-plan')).toBeTruthy();
    expect(screen.getByTestId('plan-stage-status').textContent).toContain('旅途中 · 第 5／10 日');
    const banner = screen.getByTestId('stage-override-banner');
    expect(banner.textContent).toContain('目前進度為「旅途中（第 5 日）」');

    fireEvent.click(screen.getByTestId('stage-override-return'));
    expect(screen.getByTestId('home')).toBeTruthy();
    expect(window.location.hash).toBe('#during');
    expect(screen.queryByTestId('stage-override-banner')).toBeNull();
  });

  it('lands on #magazine and restamps 本期焦點 when switching trips', async () => {
    window.location.hash = '#ledger';
    await i18n.changeLanguage('zh-TW');
    const trips = createRefTrips();
    const tokyo = trips[0];
    const osaka = trips[1];
    // tokyo: 2026-10-18–27 (during on 2026-10-22); osaka: 2026-11-13–15 (before on 2026-10-22)
    renderApp({ trip: tokyo, trips, today: '2026-10-22' });
    expect(screen.getByTestId('ledger')).toBeTruthy();
    fireEvent.click(screen.getByTestId('trip-switcher'));
    fireEvent.click(screen.getByTestId(`switch-trip-${osaka.id}`));
    await waitFor(() => expect(screen.getByTestId('page-magazine')).toBeTruthy());
    expect(window.location.hash).toBe('#magazine');
    expect(within(screen.getByTestId('magazine-page-plan')).getByTestId('magazine-focus')).toBeTruthy();
  });

  it('opens settings from #magazine and #plan with stage in the hash and returns cleanly', async () => {
    window.location.hash = '#magazine';
    await i18n.changeLanguage('zh-TW');
    renderApp({ today: '2026-10-22' });

    fireEvent.click(screen.getByTestId('header-settings'));
    expect(screen.getByTestId('page-settings')).toBeTruthy();
    expect(window.location.hash).toBe('#settings&stage=magazine');
    fireEvent.click(screen.getByTestId('settings-back'));
    expect(screen.getByTestId('page-magazine')).toBeTruthy();
    expect(window.location.hash).toBe('#magazine');

    // From #plan -> #settings&stage=plan -> back to #plan
    fireEvent.click(screen.getByTestId('stage-plan'));
    expect(screen.getByTestId('page-plan')).toBeTruthy();
    fireEvent.click(screen.getByTestId('header-settings'));
    expect(screen.getByTestId('page-settings')).toBeTruthy();
    expect(window.location.hash).toBe('#settings&stage=plan');
    expect(screen.getByTestId('stage-plan').getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByTestId('stage-plan'));
    expect(screen.getByTestId('page-plan')).toBeTruthy();
  });

  it('deep-links from 規劃 Excel import button into #settings&stage=plan and focuses import-calendar', async () => {
    window.location.hash = '#plan';
    await i18n.changeLanguage('zh-TW');
    renderApp({ today: '2026-10-10' });

    fireEvent.click(screen.getByTestId('plan-import-excel'));
    expect(screen.getByTestId('page-settings')).toBeTruthy();
    expect(window.location.hash).toBe('#settings&stage=plan');
    const importBtn = screen.getByTestId('import-calendar');
    expect(document.activeElement).toBe(importBtn);
  });
});

describe('NotebookApp planning draft (injected planner, persistence, reorder, and selective adopt)', () => {
  const mockDraft = {
    days: [
      {
        date: '2026-10-18',
        title: '抵達東京',
        note: '成田',
        stops: [
          { time: '16:00', title: '成田機場', place: '成田' },
          { time: '18:30', title: '淺草雷門', place: '淺草' },
        ],
        transitEstimates: [{ from: '成田', to: '淺草', mode: 'Skyliner', costJpy: 2500 }],
      },
    ],
    summary: '東京短訪',
  };

  it('renders an editable draft from the injected planner, persists in localStorage, confirms before regenerating, and does not invent one on error', async () => {
    window.location.hash = '#plan';
    await i18n.changeLanguage('zh-TW');
    const trip = createRefTrip();
    const planItinerary = vi.fn().mockResolvedValue(mockDraft);
    const firstRender = renderApp({ trip, trips: [trip], today: '2026-10-10', planner: { planItinerary } });

    fireEvent.click(screen.getByTestId('plan-chip-tokyo'));
    expect(screen.getByTestId('plan-places').value).toBe('東京');
    fireEvent.change(screen.getByTestId('plan-needs'), { target: { value: '輕鬆' } });
    fireEvent.click(screen.getByTestId('plan-generate'));

    await waitFor(() => expect(screen.getByTestId('plan-draft')).toBeTruthy());
    expect(planItinerary).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('plan-summary').textContent).toContain('東京短訪');
    expect(screen.getByText(/僅為估算/)).toBeTruthy();

    // Reorder stops (move second stop up)
    fireEvent.click(screen.getByTestId('plan-stop-up-2026-10-18-1'));
    const stopInputs = within(screen.getByTestId('plan-day-2026-10-18')).getAllByLabelText('行程');
    expect(stopInputs.map((el) => el.value)).toEqual(['淺草雷門', '成田機場']);

    // Verify localStorage persistence across unmount/remount
    expect(window.localStorage.getItem(planDraftStorageKey(trip.id))).toBeTruthy();
    firstRender.unmount();

    window.location.hash = '#plan';
    renderApp({ trip, trips: [trip], today: '2026-10-10', planner: { planItinerary } });
    expect(screen.getByTestId('plan-draft')).toBeTruthy();
    expect(screen.getByTestId('plan-places').value).toBe('東京');

    // Clicking regenerate when a draft exists opens confirmation dialog first
    fireEvent.click(screen.getByTestId('plan-generate'));
    expect(screen.getByTestId('plan-regenerate-confirm')).toBeTruthy();
    expect(planItinerary).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('plan-regenerate-cancel'));
    expect(screen.queryByTestId('plan-regenerate-confirm')).toBeNull();

    // Confirming regenerate calls planner a second time
    fireEvent.click(screen.getByTestId('plan-generate'));
    fireEvent.click(screen.getByTestId('plan-regenerate-confirm-btn'));
    await waitFor(() => expect(planItinerary).toHaveBeenCalledTimes(2));

    // Clear draft clears state and localStorage
    fireEvent.click(screen.getByTestId('plan-clear-draft'));
    expect(screen.queryByTestId('plan-draft')).toBeNull();
    expect(window.localStorage.getItem(planDraftStorageKey(trip.id))).toBeNull();

    // Error does not invent a draft
    cleanup();
    window.location.hash = '#plan';
    const failing = vi.fn().mockRejectedValue(
      new Error('伺服器未設定 GEMINI_API_KEY。請在 Vercel 專案 Environment Variables 新增（Production / Preview）。'),
    );
    renderApp({ today: '2026-10-10', planner: { planItinerary: failing } });
    fireEvent.change(screen.getByTestId('plan-places'), { target: { value: '大阪' } });
    fireEvent.click(screen.getByTestId('plan-generate'));
    await waitFor(() => expect(screen.getByTestId('plan-error').textContent).toMatch(/GEMINI_API_KEY/));
    expect(screen.queryByTestId('plan-draft')).toBeNull();
  });

  it('lists empty and conflicting days in adopt dialog, supports 只寫入空白日子 and selective overwrite, and renders post-adopt handoff card', async () => {
    window.location.hash = '#plan';
    await i18n.changeLanguage('zh-TW');
    const baseTrip = createRefTrip();
    // Make 2026-10-18 have stops (conflict) and 2026-10-19 empty
    const trip = {
      ...baseTrip,
      days: {
        ...baseTrip.days,
        '2026-10-18': {
          title: '原有第一天',
          note: '原註',
          journal: '保留手札',
          sticker: 'fuji',
          itinerary: [{ id: 's1', time: '10:00', title: '既有站點', done: false }],
        },
        '2026-10-19': {
          title: '',
          note: '',
          journal: '',
          sticker: null,
          itinerary: [],
        },
      },
    };
    const planItinerary = vi.fn().mockResolvedValue({
      days: [
        {
          date: '2026-10-18',
          title: '新第一天',
          stops: [{ time: '18:00', title: '新行程A' }],
        },
        {
          date: '2026-10-19',
          title: '新第二天',
          stops: [{ time: '09:30', title: '新行程B' }],
        },
      ],
    });
    const onUpdateTrip = vi.fn();
    renderApp({ trip, trips: [trip], today: '2026-10-10', planner: { planItinerary }, onUpdateTrip });

    fireEvent.change(screen.getByTestId('plan-places'), { target: { value: '東京' } });
    fireEvent.click(screen.getByTestId('plan-generate'));
    await waitFor(() => expect(screen.getByTestId('plan-adopt')).toBeTruthy());

    fireEvent.click(screen.getByTestId('plan-adopt'));
    const dialog = screen.getByTestId('plan-adopt-confirm');
    expect(dialog.textContent).toContain('將直接寫入的空白日子：1 日');
    expect(dialog.textContent).toContain('已有行程的日子：1 日');
    expect(screen.getByTestId('plan-conflict-check-2026-10-18').checked).toBe(true);

    // Click 只寫入空白日子（1 日） -> writes 2026-10-19 only, preserves 2026-10-18, shows post-adopt card
    fireEvent.click(screen.getByTestId('plan-adopt-empty-only'));
    expect(screen.queryByTestId('plan-adopt-confirm')).toBeNull();
    const adoptedCard = screen.getByTestId('plan-adopted-card');
    expect(adoptedCard.textContent).toContain('已匯入旅途日曆');
    expect(adoptedCard.textContent).toContain('已將 1 日規劃寫入這趟旅程的日曆與行程手札');

    // Post-adopt CTA navigates to Day 1 itinerary journal
    fireEvent.click(screen.getByTestId('plan-adopted-go-day1'));
    expect(window.location.hash).toBe('#day=2026-10-19&pane=itinerary');
  });
});

describe('ReviewView Phase-1 gathered material spread', () => {
  it('summarizes real itinerary days, stops, expenses, and journal/stickers from the trip and links to ledger and calendar', async () => {
    window.location.hash = '#review';
    await i18n.changeLanguage('zh-TW');
    const trip = createRefTrip();
    const summary = summarizeTripMaterial(trip);
    expect(summary.itineraryDaysCount).toBeGreaterThan(0);
    expect(summary.stopsCount).toBeGreaterThan(0);
    expect(summary.expensesCount).toBe(trip.expenses.length);
    expect(summary.totalHkd).toBe(11222);

    renderApp({ trip, trips: [trip], today: '2026-11-01' });
    expect(screen.getByTestId('page-review')).toBeTruthy();
    expect(screen.getByTestId('review-material-card')).toBeTruthy();
    expect(screen.getByTestId('review-material-itinerary').textContent).toContain(
      `${summary.itineraryDaysCount} 日（共 ${summary.stopsCount} 站）`,
    );
    expect(screen.getByTestId('review-material-expenses').textContent).toContain(
      `${summary.expensesCount} 筆`,
    );
    expect(screen.getByTestId('review-material-expenses').textContent).toContain('HKD $11,222');
    expect(screen.getByTestId('review-empty-title')).toBeTruthy();
    expect(screen.getByTestId('review-copy-report')).toBeTruthy();
    expect(screen.getByTestId('review-export-json')).toBeTruthy();

    fireEvent.click(screen.getByTestId('review-open-ledger'));
    expect(screen.getByTestId('ledger')).toBeTruthy();
    expect(window.location.hash).toBe('#ledger');
  });
});
