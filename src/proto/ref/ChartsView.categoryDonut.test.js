// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import ChartsView, {
  CATEGORY_DONUT_FILL,
  buildCategoryDonutModel,
  estimateSvgTextWidth,
} from './ChartsView';
import { REF_CATEGORIES } from './mockRefTrip';
import { categorySplit } from './refCharts';

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('zh-TW');
});

function renderAnalysisCharts(trip, props = {}) {
  const utils = render(
    createElement(
      I18nextProvider,
      { i18n },
      createElement(ChartsView, {
        trip,
        today: '2026-10-02',
        onOpenDay: () => {},
        onOpenLedger: () => {},
        ...props,
      }),
    ),
  );
  fireEvent.click(screen.getByTestId('charts-tab-analysis'));
  return utils;
}

describe('ChartsView category donut chart and list swatches', () => {
  it('renders row swatches matching CATEGORY_DONUT_FILL and slice fills, callouts for meaningful slices, and total spend in donut center (not N 筆)', async () => {
    await i18n.changeLanguage('zh-TW');
    const onOpenLedger = vi.fn();
    // Real-data-like split: 購物 67% (19890), 飲食 30% (8906), 其他 3% (890), 住宿/交通/娛樂 0%
    const trip = {
      name: '東京購物行',
      accountingCurrency: 'HKD',
      startDate: '2026-10-01',
      endDate: '2026-10-05',
      settings: { people: ['共同', 'Oscar'], budget: 40000 },
      expenses: [
        { id: 'e1', date: '2026-10-01', store: 'Isetan', category: '購物', hkdAmount: 19890, currency: 'HKD' },
        { id: 'e2', date: '2026-10-02', store: 'Sushi', category: '飲食', hkdAmount: 8906, currency: 'HKD' },
        { id: 'e3', date: '2026-10-02', store: 'Locker', category: '其他', hkdAmount: 890, currency: 'HKD' },
      ],
    };

    renderAnalysisCharts(trip, { onOpenLedger });

    const page = screen.getByTestId('page-charts');
    const categorySection = page.querySelector('[data-section="category"]');
    expect(categorySection).toBeTruthy();

    // Card header still shows item count
    expect(categorySection.textContent).toContain('3 筆');

    // Donut center shows 總花費 + total amount, never "3 筆"
    const donutSvg = within(categorySection).getByRole('img', { name: '類別花費分佈圓環圖' });
    expect(donutSvg.getAttribute('viewBox')).toBe('0 0 320 180');
    expect(screen.getByTestId('chart-donut-center-label').textContent).toBe('總花費');
    expect(screen.getByTestId('chart-donut-center-total').textContent).toBe('HKD $29,686');
    expect(donutSvg.textContent).not.toContain('3 筆');

    // Swatch color on each visible row matches CATEGORY_DONUT_FILL and slice path fill
    for (const cat of ['購物', '飲食', '其他']) {
      const swatch = screen.getByTestId(`chart-cat-swatch-${cat}`);
      const expectedFill = CATEGORY_DONUT_FILL[cat];
      expect(swatch.getAttribute('data-fill')).toBe(expectedFill);
      expect(swatch.getAttribute('style')).toContain(expectedFill);

      const sliceGroup = screen.getByTestId(`chart-donut-slice-${cat}`);
      const firstPath = sliceGroup.querySelector('path');
      expect(firstPath.getAttribute('fill')).toBe(expectedFill);
    }

    // Callout labels rendered for 購物 67%, 飲食 30%, 其他 3% with leader lines
    expect(screen.getByTestId('chart-donut-label-購物').textContent).toBe('購物 67%');
    expect(screen.getByTestId('chart-donut-label-飲食').textContent).toBe('飲食 30%');
    expect(screen.getByTestId('chart-donut-label-其他').textContent).toBe('其他 3%');
    expect(screen.getByTestId('chart-donut-leader-購物').getAttribute('points')).toBeTruthy();
    expect(screen.getByTestId('chart-donut-leader-飲食').getAttribute('points')).toBeTruthy();
    expect(screen.getByTestId('chart-donut-leader-其他').getAttribute('points')).toBeTruthy();

    // 0% categories are omitted from callout labels and rows
    expect(screen.queryByTestId('chart-donut-label-住宿')).toBeNull();
    expect(screen.queryByTestId('chart-donut-label-交通')).toBeNull();
    expect(screen.queryByTestId('chart-donut-label-娛樂')).toBeNull();

    // Click-to-filter behavior on category row still works
    fireEvent.click(screen.getByTestId('chart-cat-購物'));
    expect(onOpenLedger).toHaveBeenCalledWith({ category: '購物' });
  });

  it('omits callout labels for tiny (<3%) slices while still listing the category row below', () => {
    const trip = {
      name: 'Tiny Slice Trip',
      accountingCurrency: 'HKD',
      startDate: '2026-10-01',
      endDate: '2026-10-03',
      settings: { people: ['共同', 'Oscar'], budget: null },
      expenses: [
        { id: 'e1', date: '2026-10-01', store: 'Hotel', category: '住宿', hkdAmount: 990, currency: 'HKD' },
        { id: 'e2', date: '2026-10-01', store: 'Gum', category: '其他', hkdAmount: 10, currency: 'HKD' },
      ],
    };

    renderAnalysisCharts(trip);

    expect(screen.getByTestId('chart-donut-label-住宿').textContent).toBe('住宿 99%');
    expect(screen.queryByTestId('chart-donut-label-其他')).toBeNull();
    // Row below still lists 其他 with its swatch
    expect(screen.getByTestId('chart-cat-其他')).toBeTruthy();
    expect(screen.getByTestId('chart-cat-swatch-其他').getAttribute('data-fill')).toBe(
      CATEGORY_DONUT_FILL.其他,
    );
  });

  it('handles 100% single-category data without crashing and renders full-ring path and label', () => {
    const trip = {
      name: 'Single Category',
      accountingCurrency: 'JPY',
      startDate: '2026-10-01',
      endDate: '2026-10-02',
      settings: { people: ['共同', 'Oscar'], budget: null },
      expenses: [
        { id: 's1', date: '2026-10-01', store: 'Omakase', category: '飲食', hkdAmount: 580000, currency: 'JPY' },
      ],
    };

    renderAnalysisCharts(trip);

    expect(screen.getByTestId('chart-donut-label-飲食').textContent).toBe('飲食 100%');
    expect(screen.getByTestId('chart-donut-center-total').textContent).toBe('JPY $580,000');
    const slicePath = screen.getByTestId('chart-donut-slice-飲食').querySelector('path');
    expect(slicePath.getAttribute('d')).toContain('A 60 60');
  });

  it('handles all 6 categories without collision and keeps callout labels inside the viewBox in zh-TW and en', async () => {
    const trip = {
      name: 'Six Categories',
      accountingCurrency: 'HKD',
      startDate: '2026-10-01',
      endDate: '2026-10-04',
      settings: { people: ['共同', 'Oscar'], budget: null },
      expenses: [
        { id: 'c1', date: '2026-10-01', store: 'S1', category: '飲食', hkdAmount: 200, currency: 'HKD' },
        { id: 'c2', date: '2026-10-01', store: 'S2', category: '交通', hkdAmount: 180, currency: 'HKD' },
        { id: 'c3', date: '2026-10-02', store: 'S3', category: '購物', hkdAmount: 170, currency: 'HKD' },
        { id: 'c4', date: '2026-10-02', store: 'S4', category: '住宿', hkdAmount: 160, currency: 'HKD' },
        { id: 'c5', date: '2026-10-03', store: 'S5', category: '娛樂', hkdAmount: 150, currency: 'HKD' },
        { id: 'c6', date: '2026-10-03', store: 'S6', category: '其他', hkdAmount: 140, currency: 'HKD' },
      ],
    };

    const { unmount } = renderAnalysisCharts(trip);

    for (const cat of REF_CATEGORIES) {
      expect(screen.getByTestId(`chart-donut-label-${cat}`)).toBeTruthy();
      expect(screen.getByTestId(`chart-cat-swatch-${cat}`).getAttribute('data-fill')).toBe(
        CATEGORY_DONUT_FILL[cat],
      );
    }

    // Verify deterministic geometry: no vertical overlap on either side and all coordinates inside viewBox
    const cats = categorySplit(trip.expenses, REF_CATEGORIES);
    const model = buildCategoryDonutModel(cats, 1000, (c) => i18n.t(`categories.${c}`, { defaultValue: c }));
    expect(model.callouts).toHaveLength(6);

    for (const side of ['left', 'right']) {
      const sideCallouts = model.callouts
        .filter((c) => c.side === side)
        .sort((a, b) => a.labelY - b.labelY);
      sideCallouts.forEach((c, idx) => {
        expect(c.labelY).toBeGreaterThanOrEqual(14);
        expect(c.labelY).toBeLessThanOrEqual(166);
        expect(c.labelX).toBeGreaterThan(20);
        expect(c.labelX).toBeLessThan(300);
        if (idx > 0) {
          expect(c.labelY - sideCallouts[idx - 1].labelY).toBeGreaterThanOrEqual(20);
        }
      });
    }
    unmount();

    // Verify English localized callouts and center label
    await i18n.changeLanguage('en');
    renderAnalysisCharts(trip);
    const centerLabel = screen.getByTestId('chart-donut-center-label');
    expect(centerLabel.textContent).toBe('Total spend');
    expect(Number(centerLabel.getAttribute('y'))).toBe(79);
    expect(screen.getByTestId('chart-donut-center-total').textContent).toBe('HKD $1,000');
    expect(screen.getByTestId('chart-donut-label-飲食').textContent).toBe('Food & drink 20%');
    expect(screen.getByTestId('chart-donut-label-娛樂').textContent).toBe('Entertainment 15%');
    // Long English labels wrap onto two <tspan> lines so they never clip the viewBox edge
    expect(
      screen.getByTestId('chart-donut-label-飲食').querySelector('text').getAttribute('data-multiline'),
    ).toBe('true');
    expect(
      screen.getByTestId('chart-donut-label-娛樂').querySelector('text').getAttribute('data-multiline'),
    ).toBe('true');
  });

  it('wraps long English callout labels onto two lines and keeps every label inside viewBox with zero overlap for 1, 2, 3, 5, and 6 categories in zh-TW and en', async () => {
    const scenarios = [
      {
        name: '1-cat-food-100',
        expectedCount: 1,
        expenses: [
          { id: '1', date: '2026-10-01', store: 'S1', category: '飲食', hkdAmount: 1000, currency: 'HKD' },
        ],
      },
      {
        name: '1-cat-entertainment-100',
        expectedCount: 1,
        expenses: [
          { id: '1', date: '2026-10-01', store: 'S1', category: '娛樂', hkdAmount: 1000, currency: 'HKD' },
        ],
      },
      {
        name: '2-cats-50-50',
        expectedCount: 2,
        expenses: [
          { id: '1', date: '2026-10-01', store: 'S1', category: '飲食', hkdAmount: 500, currency: 'HKD' },
          { id: '2', date: '2026-10-01', store: 'S2', category: '娛樂', hkdAmount: 500, currency: 'HKD' },
        ],
      },
      {
        name: '3-cats-real-data-67-30-3',
        expectedCount: 3,
        expenses: [
          { id: '1', date: '2026-10-01', store: 'S1', category: '購物', hkdAmount: 19890, currency: 'HKD' },
          { id: '2', date: '2026-10-02', store: 'S2', category: '飲食', hkdAmount: 8906, currency: 'HKD' },
          { id: '3', date: '2026-10-02', store: 'S3', category: '其他', hkdAmount: 890, currency: 'HKD' },
        ],
      },
      {
        name: '5-cats-balanced',
        expectedCount: 5,
        expenses: [
          { id: '1', date: '2026-10-01', store: 'S1', category: '飲食', hkdAmount: 240, currency: 'HKD' },
          { id: '2', date: '2026-10-01', store: 'S2', category: '交通', hkdAmount: 210, currency: 'HKD' },
          { id: '3', date: '2026-10-02', store: 'S3', category: '購物', hkdAmount: 200, currency: 'HKD' },
          { id: '4', date: '2026-10-02', store: 'S4', category: '娛樂', hkdAmount: 180, currency: 'HKD' },
          { id: '5', date: '2026-10-03', store: 'S5', category: '住宿', hkdAmount: 170, currency: 'HKD' },
        ],
      },
      {
        name: '6-cats-balanced',
        expectedCount: 6,
        expenses: [
          { id: '1', date: '2026-10-01', store: 'S1', category: '飲食', hkdAmount: 200, currency: 'HKD' },
          { id: '2', date: '2026-10-01', store: 'S2', category: '交通', hkdAmount: 180, currency: 'HKD' },
          { id: '3', date: '2026-10-02', store: 'S3', category: '購物', hkdAmount: 170, currency: 'HKD' },
          { id: '4', date: '2026-10-02', store: 'S4', category: '住宿', hkdAmount: 160, currency: 'HKD' },
          { id: '5', date: '2026-10-03', store: 'S5', category: '娛樂', hkdAmount: 150, currency: 'HKD' },
          { id: '6', date: '2026-10-03', store: 'S6', category: '其他', hkdAmount: 140, currency: 'HKD' },
        ],
      },
    ];

    for (const lng of ['zh-TW', 'en']) {
      await i18n.changeLanguage(lng);
      const displayCategory = (c) => i18n.t(`categories.${c}`, { defaultValue: c });

      for (const sc of scenarios) {
        const cats = categorySplit(sc.expenses, REF_CATEGORIES);
        const total = sc.expenses.reduce((s, e) => s + e.hkdAmount, 0);
        const model = buildCategoryDonutModel(cats, total, displayCategory);
        expect(model.callouts).toHaveLength(sc.expectedCount);

        for (const call of model.callouts) {
          // Every callout bounding box must stay strictly inside the 320x180 viewBox
          expect(call.textLeft, `${lng} ${sc.name} ${call.cat} textLeft`).toBeGreaterThanOrEqual(5);
          expect(call.textRight, `${lng} ${sc.name} ${call.cat} textRight`).toBeLessThanOrEqual(315);
          expect(call.textTop, `${lng} ${sc.name} ${call.cat} textTop`).toBeGreaterThanOrEqual(4);
          expect(call.textBottom, `${lng} ${sc.name} ${call.cat} textBottom`).toBeLessThanOrEqual(176);

          if (lng === 'zh-TW') {
            // zh-TW preset category labels stay on a single line
            expect(call.multiline, `zh-TW ${sc.name} ${call.cat} single-line`).toBe(false);
          }
        }

        // Verify zero vertical overlap on each side, accounting for two-line label height
        for (const side of ['left', 'right']) {
          const sideItems = model.callouts
            .filter((c) => c.side === side)
            .sort((a, b) => a.labelY - b.labelY);
          for (let i = 1; i < sideItems.length; i += 1) {
            const prev = sideItems[i - 1];
            const curr = sideItems[i];
            expect(
              curr.textTop - prev.textBottom,
              `${lng} ${sc.name} ${side} gap between ${prev.cat} and ${curr.cat}`,
            ).toBeGreaterThanOrEqual(2);
          }
        }
      }
    }

    // Specifically verify the three previously clipped English cases in DOM:
    // 1) 'Food & drink 30%' on the left in real data (67% / 30% / 3%)
    await i18n.changeLanguage('en');
    const realTrip = {
      name: 'Real EN',
      accountingCurrency: 'HKD',
      startDate: '2026-10-01',
      endDate: '2026-10-05',
      settings: { people: ['共同', 'Oscar'], budget: null },
      expenses: scenarios[3].expenses,
    };
    const { unmount: unmountReal } = renderAnalysisCharts(realTrip);
    const food30Group = screen.getByTestId('chart-donut-label-飲食');
    expect(food30Group.textContent).toBe('Food & drink 30%');
    expect(food30Group.querySelector('text').getAttribute('data-multiline')).toBe('true');
    expect(screen.getByTestId('chart-donut-label-name-飲食').textContent.trim()).toBe('Food & drink');
    expect(screen.getByTestId('chart-donut-label-pct-飲食').textContent.trim()).toBe('30%');
    unmountReal();

    // 2) 'Food & drink 100%' single category
    const singleFoodTrip = {
      name: 'Single Food EN',
      accountingCurrency: 'HKD',
      startDate: '2026-10-01',
      endDate: '2026-10-02',
      settings: { people: ['共同', 'Oscar'], budget: null },
      expenses: scenarios[0].expenses,
    };
    const { unmount: unmountSingle } = renderAnalysisCharts(singleFoodTrip);
    const food100Group = screen.getByTestId('chart-donut-label-飲食');
    expect(food100Group.textContent).toBe('Food & drink 100%');
    expect(food100Group.querySelector('text').getAttribute('data-multiline')).toBe('true');
    expect(screen.getByTestId('chart-donut-label-name-飲食').textContent.trim()).toBe('Food & drink');
    expect(screen.getByTestId('chart-donut-label-pct-飲食').textContent.trim()).toBe('100%');

    // Center label 'Total spend' has >= 5px radial clearance from inner ring (r=46)
    const totalSpendWidth = estimateSvgTextWidth('Total spend', { fontSize: 12, letterSpacing: -0.2 });
    const halfW = totalSpendWidth / 2;
    const topDy = 11 + 9.5; // baseline at CY - 11, ascender ~9.5px
    const cornerRadius = Math.sqrt(halfW * halfW + topDy * topDy);
    expect(46 - cornerRadius).toBeGreaterThanOrEqual(5);
    unmountSingle();
  });
});
