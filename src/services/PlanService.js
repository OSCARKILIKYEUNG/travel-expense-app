/**
 * 行程規劃由後端 /api/plan-itinerary（Vercel Serverless）呼叫 Gemini，
 * API 金鑰僅存 GEMINI_API_KEY，不經前端。失敗時不編造假行程。
 */
import i18n from '../i18n';

export async function planItinerary({
  places,
  needs,
  startDate,
  endDate,
  budget,
  accessToken = '',
} = {}) {
  const res = await fetch('/api/plan-itinerary', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    body: JSON.stringify({
      places: places || '',
      needs: needs || '',
      startDate: startDate || '',
      endDate: endDate || '',
      budget: budget ?? '',
    }),
  });

  const raw = await res.text();
  let data;
  try {
    data = raw ? JSON.parse(raw) : {};
  } catch {
    throw new Error(
      res.status === 504
        ? i18n.t('notebook.plan.errorTimeout')
        : i18n.t('notebook.plan.errorGeneric', { status: res.status }),
    );
  }
  if (!res.ok) {
    const err = new Error(data.error || i18n.t('notebook.plan.errorGeneric', { status: res.status }));
    err.code = data.code || `http_${res.status}`;
    throw err;
  }
  if (!data || !Array.isArray(data.days)) {
    throw new Error(i18n.t('notebook.plan.errorInvalidDraft'));
  }
  return data;
}
