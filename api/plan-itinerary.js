import { buffer } from 'node:stream/consumers';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { createClient } from '@supabase/supabase-js';
import { generateReceiptText } from '../shared/geminiReceipt.js';
import { PLAN_SYSTEM_PROMPT, buildPlanUserText, parsePlanDraftText } from './plan-prompt.js';

async function readJsonBody(req) {
  const b = req.body;
  if (b && typeof b === 'object' && !Buffer.isBuffer(b)) return b;
  if (Buffer.isBuffer(b)) {
    try {
      return JSON.parse(b.toString('utf8'));
    } catch {
      return null;
    }
  }
  if (typeof b === 'string') {
    try {
      return JSON.parse(b);
    } catch {
      return null;
    }
  }
  if (b === undefined || b === null) {
    try {
      const buf = await buffer(req);
      const s = buf.toString('utf8');
      return s ? JSON.parse(s) : {};
    } catch {
      return null;
    }
  }
  return {};
}

function getBearerToken(req) {
  const auth = req.headers.authorization || req.headers.Authorization;
  if (!auth || typeof auth !== 'string') return '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match?.[1] || '';
}

function createServerSupabaseClient(url, key) {
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}


/**
 * Vercel Serverless：使用 GEMINI_API_KEY（勿提交到 Git）。
 * 不消耗收據掃描額度，亦不寫入 receipt_scan 用量。
 */
export default async function handler(req, res) {
  const startedAt = Date.now();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    res.statusCode = 405;
    return res.end(JSON.stringify({ error: 'Method Not Allowed' }));
  }

  const key = process.env.GEMINI_API_KEY;
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;

  if (!key) {
    res.statusCode = 503;
    return res.end(
      JSON.stringify({
        error: '伺服器未設定 GEMINI_API_KEY。請在 Vercel 專案 Environment Variables 新增（Production / Preview）。',
      }),
    );
  }

  if (!supabaseUrl || !supabaseAnonKey) {
    res.statusCode = 503;
    return res.end(
      JSON.stringify({
        error: '伺服器未完成 Supabase 伺服器設定。請確認 SUPABASE_URL、VITE_SUPABASE_ANON_KEY。',
      }),
    );
  }

  const accessToken = getBearerToken(req);
  if (!accessToken) {
    res.statusCode = 401;
    return res.end(JSON.stringify({ error: '請先登入後再使用行程規劃。', code: 'missing_auth' }));
  }

  const authClient = createServerSupabaseClient(supabaseUrl, supabaseAnonKey);
  const {
    data: { user },
    error: userError,
  } = await authClient.auth.getUser(accessToken);

  if (userError || !user) {
    res.statusCode = 401;
    return res.end(JSON.stringify({ error: '登入已過期，請重新登入後再試。', code: 'invalid_auth' }));
  }

  const body = await readJsonBody(req);
  if (!body || typeof body !== 'object') {
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: '無法讀取請求內容（JSON）' }));
  }

  const places = String(body.places || '').trim();
  const needs = String(body.needs || '').trim();
  if (!places && !needs) {
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: '請先填寫地點或行程需求。' }));
  }

  const userText = buildPlanUserText({
    places,
    needs,
    startDate: body.startDate,
    endDate: body.endDate,
    budget: body.budget,
  });

  try {
    const genAI = new GoogleGenerativeAI(key);
    const text = await generateReceiptText({
      genAI,
      systemInstruction: PLAN_SYSTEM_PROMPT,
      parts: [{ text: userText }],
      startedAt,
    });
    if (!text) {
      res.statusCode = 502;
      return res.end(JSON.stringify({ error: '無法產生行程草稿，請稍後再試。' }));
    }

    const parsed = parsePlanDraftText(text);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.days)) {
      res.statusCode = 502;
      return res.end(JSON.stringify({ error: '無法解析行程草稿，請稍後再試。' }));
    }

    res.statusCode = 200;
    return res.end(JSON.stringify(parsed));
  } catch (err) {
    console.error('[plan-itinerary]', err?.code || err?.name || 'error');
    if (err?.code === 'gemini_timeout') {
      res.statusCode = 502;
      return res.end(JSON.stringify({ error: '行程規劃逾時，請稍後再試。', code: 'gemini_timeout' }));
    }
    res.statusCode = 502;
    return res.end(JSON.stringify({ error: '無法產生行程草稿，請稍後再試。' }));
  }
}
