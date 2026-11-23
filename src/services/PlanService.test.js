import { afterEach, describe, expect, it, vi } from 'vitest';
import { planItinerary } from './PlanService';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('planItinerary', () => {
  it('posts fields with the bearer token and returns a structured draft', async () => {
    const draft = { days: [{ date: '2026-11-20', title: '東京', stops: [{ title: '淺草' }] }] };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(draft),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await planItinerary({
      places: '東京、京都',
      needs: '輕鬆、美食',
      startDate: '2026-11-20',
      endDate: '2026-11-22',
      budget: 10000,
      accessToken: 'jwt-token',
    });

    expect(result).toEqual(draft);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/plan-itinerary');
    expect(opts.method).toBe('POST');
    expect(opts.headers.Authorization).toBe('Bearer jwt-token');
    expect(JSON.parse(opts.body)).toMatchObject({
      places: '東京、京都',
      needs: '輕鬆、美食',
      startDate: '2026-11-20',
      endDate: '2026-11-22',
    });
  });

  it('surfaces a Traditional Chinese server error and does not invent a draft', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        text: async () =>
          JSON.stringify({
            error: '伺服器未設定 GEMINI_API_KEY。請在 Vercel 專案 Environment Variables 新增（Production / Preview）。',
          }),
      }),
    );

    await expect(planItinerary({ places: '大阪', needs: '溫泉' })).rejects.toThrow(
      /GEMINI_API_KEY/,
    );
  });

  it('rejects a 200 payload that is not a days draft', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ summary: 'no days' }),
      }),
    );
    await expect(planItinerary({ places: '大阪' })).rejects.toThrow();
  });
});
