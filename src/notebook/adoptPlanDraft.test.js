import { describe, expect, it } from 'vitest';
import { adoptPlanDraft, dayHasStops, previewAdoptPlanDraft } from './adoptPlanDraft';

function tripWithDays(days, extras = {}) {
  return {
    startDate: '2026-11-20',
    endDate: '2026-11-22',
    expenses: [{ id: 'e1', store: '壽司', hkdAmount: 120, date: '2026-11-20' }],
    days,
    ...extras,
  };
}

const draft = {
  days: [
    {
      date: '2026-11-20',
      title: '東京第一日',
      note: '淺草',
      stops: [
        { time: '10:00', title: '雷門', place: '淺草' },
        { title: '仲見世通' },
      ],
    },
    {
      date: '2026-11-21',
      title: '澀谷',
      stops: [{ time: '14:00', title: 'SHIBUYA SKY' }],
    },
  ],
};

describe('dayHasStops', () => {
  it('is false for missing, empty, or blank itineraries', () => {
    expect(dayHasStops(undefined)).toBe(false);
    expect(dayHasStops({ itinerary: [] })).toBe(false);
    expect(dayHasStops({ itinerary: [{ id: 'x', title: '  ', place: '' }] })).toBe(false);
  });

  it('is true when a stop has a title or place', () => {
    expect(dayHasStops({ itinerary: [{ id: 's1', title: '雷門', done: false }] })).toBe(true);
    expect(dayHasStops({ itinerary: [{ id: 's2', title: '', place: '銀座' }] })).toBe(true);
  });
});

describe('adoptPlanDraft', () => {
  it('writes directly into empty days without touching expenses, journal, or sticker', () => {
    const trip = tripWithDays({
      '2026-11-20': { title: '', note: '', sticker: 'fuji', journal: '出發前的日記', itinerary: [] },
      '2026-11-21': { title: '', note: '舊備註', sticker: null, journal: '', itinerary: [] },
    });
    const expensesBefore = JSON.parse(JSON.stringify(trip.expenses));
    const result = adoptPlanDraft(trip, draft, { idFactory: incrementalIds() });

    expect(result.applied).toEqual(['2026-11-20', '2026-11-21']);
    expect(result.skippedConflicts).toEqual([]);
    expect(result.days['2026-11-20']).toMatchObject({
      title: '東京第一日',
      note: '淺草',
      sticker: 'fuji',
      journal: '出發前的日記',
    });
    expect(result.days['2026-11-20'].itinerary).toEqual([
      { id: 'id-1', time: '10:00', title: '雷門', place: '淺草', done: false },
      { id: 'id-2', title: '仲見世通', done: false },
    ]);
    expect(result.days['2026-11-21'].title).toBe('澀谷');
    expect(result.days['2026-11-21'].note).toBe('舊備註');
    expect(trip.expenses).toEqual(expensesBefore);
    expect(trip.days['2026-11-20'].itinerary).toEqual([]);
  });

  it('does not silently overwrite a day that already has stops', () => {
    const trip = tripWithDays({
      '2026-11-20': {
        title: '既有行程',
        note: '保留',
        sticker: 'onsen',
        journal: '不要覆蓋',
        itinerary: [{ id: 'old', time: '09:00', title: '舊行程', done: false }],
      },
      '2026-11-21': { title: '', note: '', sticker: null, journal: '', itinerary: [] },
    });
    const preview = previewAdoptPlanDraft(trip, draft);
    expect(preview.conflicts).toEqual(['2026-11-20']);
    expect(preview.empty).toEqual(['2026-11-21']);

    const skipped = adoptPlanDraft(trip, draft, { idFactory: incrementalIds() });
    expect(skipped.applied).toEqual(['2026-11-21']);
    expect(skipped.skippedConflicts).toEqual(['2026-11-20']);
    expect(skipped.days['2026-11-20']).toEqual(trip.days['2026-11-20']);
    expect(skipped.days['2026-11-21'].title).toBe('澀谷');

    const replaced = adoptPlanDraft(trip, draft, {
      overwriteDates: ['2026-11-20'],
      idFactory: incrementalIds(),
    });
    expect(replaced.applied).toEqual(['2026-11-20', '2026-11-21']);
    expect(replaced.skippedConflicts).toEqual([]);
    expect(replaced.days['2026-11-20'].title).toBe('東京第一日');
    expect(replaced.days['2026-11-20'].itinerary.map((s) => s.title)).toEqual(['雷門', '仲見世通']);
    expect(replaced.days['2026-11-20'].journal).toBe('不要覆蓋');
    expect(replaced.days['2026-11-20'].sticker).toBe('onsen');
    expect(trip.expenses).toHaveLength(1);
    expect(trip.expenses[0].store).toBe('壽司');
  });

  it('skips days outside the trip range and does not expand dates', () => {
    const trip = tripWithDays({});
    const result = adoptPlanDraft(
      trip,
      {
        days: [
          { date: '2026-11-19', title: '太早', stops: [{ title: '成田' }] },
          { date: '2026-11-20', title: '正好', stops: [{ title: '淺草' }] },
          { date: '2026-11-25', title: '太遲', stops: [{ title: '箱根' }] },
        ],
      },
      { idFactory: incrementalIds() },
    );
    expect(result.applied).toEqual(['2026-11-20']);
    expect(result.skippedOutOfRange).toEqual(['2026-11-19', '2026-11-25']);
    expect(result.days['2026-11-19']).toBeUndefined();
    expect(result.days['2026-11-25']).toBeUndefined();
  });
});

function incrementalIds() {
  let n = 0;
  return () => {
    n += 1;
    return `id-${n}`;
  };
}
