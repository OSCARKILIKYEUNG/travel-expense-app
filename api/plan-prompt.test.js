import { describe, expect, it } from 'vitest';
import { PLAN_SYSTEM_PROMPT, buildPlanUserText, parsePlanDraftText } from './plan-prompt.js';

describe('plan prompt', () => {
  it('constrains planning to Japan and estimate-only transit', () => {
    expect(PLAN_SYSTEM_PROMPT).toMatch(/日本/);
    expect(PLAN_SYSTEM_PROMPT).toMatch(/估算/);
    expect(PLAN_SYSTEM_PROMPT).not.toMatch(/訂票/);
  });

  it('includes the trip window, places, needs and budget in the user text', () => {
    const text = buildPlanUserText({
      places: '京都',
      needs: '寺廟、慢遊',
      startDate: '2026-12-01',
      endDate: '2026-12-03',
      budget: 'HKD 8000',
    });
    expect(text).toContain('2026-12-01');
    expect(text).toContain('2026-12-03');
    expect(text).toContain('京都');
    expect(text).toContain('寺廟、慢遊');
    expect(text).toContain('HKD 8000');
    expect(text).toContain('日本');
  });
});

describe('parsePlanDraftText', () => {
  it('parses raw JSON or a fenced object', () => {
    expect(parsePlanDraftText('{"days":[]}')).toEqual({ days: [] });
    expect(parsePlanDraftText('here\n{"days":[{"date":"2026-11-20"}]}\n')).toEqual({
      days: [{ date: '2026-11-20' }],
    });
    expect(parsePlanDraftText('not json')).toBeNull();
  });
});
