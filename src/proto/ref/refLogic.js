/**
 * Pure helpers for the ?proto=ref build (executor takeover; gemini-4-argon-high was region-blocked).
 * Ledger grouping reuses the real app's list logic (src/utils/date.js, src/utils/people.js),
 * the same helpers src/components/expense/ExpenseList.jsx uses.
 */
import { sortExpenses, expenseDateKey, expenseDateLabel } from '../../utils/date';
import { ledgerExpenseShare } from './refLedgerTotal';
import { expenseAllocation, isJointPayer, resolvePayer } from './refShares';

const WEEK = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];
const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTH_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const fmtHKD = (n) => `HKD $${Math.round(Number(n) || 0).toLocaleString('en-US')}`;
export const fmtHKDShort = (n) => `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`;
export const fmtJPY = (n) => `JPY ¥${Math.round(Number(n) || 0).toLocaleString('en-US')}`;

/** '2026-10-22' -> '10月22日 週四' (written zh style, used instead of the browser's mm/dd/yyyy). */
export function zhDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '無日期';
  const [y, m, d] = iso.split('-').map(Number);
  return `${m}月${d}日 ${WEEK[new Date(y, m - 1, d).getDay()]}`;
}

/** Locale-aware date formatter for Notebook UI ('10月22日 週四' in zh-TW, 'Oct 22 Thu' in en, '無日期'/'No date' when empty). */
export function formatNotebookDate(iso, { t, lang } = {}) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return typeof t === 'function' ? t('notebook.ledger.undated') : '無日期';
  }
  const isEn = typeof lang === 'string' && lang.toLowerCase().startsWith('en');
  if (!isEn) {
    return zhDate(iso);
  }
  const [y, m, d] = iso.split('-').map(Number);
  const wIdx = new Date(y, m - 1, d).getDay();
  const wKey = WEEKDAY_KEYS[wIdx];
  const weekday = typeof t === 'function' ? t(`notebook.home.weekdays.${wKey}`) : WEEK[wIdx];
  return `${MONTH_EN[m - 1]} ${d} ${weekday}`;
}

/** Short chip label without weekday so filter dates wrap fully on a 390px sheet. */
export function formatFilterDateChip(iso, { t, lang } = {}) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return typeof t === 'function' ? t('notebook.ledger.undated') : '無日期';
  }
  const isEn = typeof lang === 'string' && lang.toLowerCase().startsWith('en');
  const [, m, d] = iso.split('-').map(Number);
  if (!isEn) return `${m}月${d}日`;
  return `${MONTH_EN[m - 1]} ${d}`;
}

/** Build the hash string for opening the add/edit expense flow from { date, scan, id, dateSource }. */
export function buildAddHash({ date, scan, id, dateSource } = {}) {
  const parts = ['add'];
  if (date) parts.push(`date=${date}`);
  if (scan) parts.push('scan=1');
  if (dateSource === 'selected' || dateSource === 'today') {
    parts.push(`dsrc=${dateSource}`);
  }
  if (id) parts.push(`edit=${id}`);
  return parts.join('&');
}

/** Hash routes: '' | day=ISO&pane=itinerary|expenses[&edit=1] | add[&date=ISO][&scan=1][&dsrc=today|selected][&edit=ID] | ledger[&cat=..&pay=..&payer=..&person=..&focus=..] | charts | settings */
export function parseRoute(hash) {
  const raw = String(hash || '').replace(/^#/, '');
  const q = new URLSearchParams(raw);
  if (q.has('day')) {
    const pane = q.get('pane') === 'expenses' ? 'expenses' : 'itinerary'; // 'overview' (old) maps to itinerary
    return { screen: 'day', day: q.get('day'), pane, edit: q.get('edit') === '1' };
  }
  const head = raw.split('&')[0];
  if (head === 'add') {
    const rawScan = String(q.get('scan') || '').trim().toLowerCase();
    const isScan =
      rawScan === '1' ||
      rawScan === 'nodate' ||
      rawScan === 'no-date' ||
      rawScan === 'no_date';
    const rawDsrc = String(q.get('dsrc') || q.get('dateSource') || '').trim().toLowerCase();
    const dateSource =
      rawDsrc === 'selected' || rawDsrc === 'today' ? rawDsrc : null;
    return {
      screen: 'add',
      date: q.get('date') || null,
      scan: isScan,
      expenseId: q.get('edit') || null,
      ...(dateSource ? { dateSource } : {}),
    };
  }
  if (head === 'ledger') {
    return {
      screen: 'ledger',
      filters: {
        category: q.get('cat') || q.get('category') || '全部',
        payment: q.get('pay') || q.get('payment') || '全部',
        payer: q.get('payer') || '全部',
        person: q.get('person') || '全部',
      },
      focus: q.get('focus') || null,
    };
  }
  if (['charts', 'settings'].includes(head)) return { screen: head };
  return { screen: 'home' };
}

/** Day strip title budget: shorten the title (never the font) so the strip stays on one line. */
export function shortenTitle(title, max = 8) {
  const chars = Array.from(String(title || ''));
  return chars.length <= max ? chars.join('') : `${chars.slice(0, max - 1).join('')}…`;
}

export function dayStrip({ n, title, hkd }, max = 8) {
  const parts = [];
  if (n) parts.push(`Day ${n}`);
  if (title) parts.push(shortenTitle(title, max));
  parts.push(fmtHKD(hkd));
  return parts.join('・');
}

export function dayStats(expenses, iso) {
  const list = (expenses || []).filter((e) => e.date && expenseDateKey(e.date) === iso);
  return {
    count: list.length,
    total: list.reduce((s, e) => s + Number(e.hkdAmount || 0), 0),
    scanned: list.filter((e) => e.scanned).length,
    manual: list.filter((e) => !e.scanned).length,
  };
}

export function personCounts(expenses, people) {
  const counts = { 全部: expenses.length };
  for (const p of people) counts[p] = 0;
  for (const e of expenses) {
    for (const p of people) {
      if (matchesPerson(e, p, people)) {
        counts[p] = (counts[p] || 0) + 1;
      }
    }
  }
  return counts;
}

export function filterExpenses(
  list,
  { person = '全部', category = '全部', date = '全部', query = '', payment = '全部', payer = '全部' } = {},
  people = [],
) {
  const q = query.trim().toLowerCase();
  const normPayment = payment === '現金' ? 'cash' : payment === '卡' ? 'card' : payment;
  return list.filter((e) => {
    if (!matchesPerson(e, person, people)) return false;
    if (category !== '全部' && e.category !== category) return false;
    if (date === 'undated' && e.date) return false;
    if (date !== '全部' && date !== 'undated' && expenseDateKey(e.date) !== date) return false;
    if (normPayment && normPayment !== '全部' && e.payment !== normPayment) return false;
    // Payer filter uses resolvePayer's bucket. '共付' matches only payer '共付'
    // and does not match a person name. Blank / '共同' / unknown still fall back
    // to participants[0], so those rows stay in that person's payer filter.
    if (payer && payer !== '全部' && resolvePayer(e, people) !== payer) return false;
    if (q && !expenseSearchHaystack(e).includes(q)) return false;
    return true;
  });
}

/** Store, place, category, payer, bill assignee, and item assignees. Blank assignee is 共同. Joint payer also matches 共付. */
export function expenseSearchHaystack(expense) {
  const e = expense && typeof expense === 'object' ? expense : {};
  const bill = String(e.assignedTo ?? '').trim() || '共同';
  const items = Array.isArray(e.items) ? e.items : [];
  const itemBits = items.map((item) => {
    if (!item || typeof item !== 'object') return '';
    const raw = String(item.assignedTo ?? '').trim();
    return `${item.name || ''} ${raw || bill}`;
  });
  const payer = String(e.payer ?? '').trim();
  const joint = isJointPayer(payer) ? '共付' : '';
  return `${e.store || ''} ${e.place || ''} ${e.category || ''} ${bill} ${itemBits.join(' ')} ${payer} ${joint}`.toLowerCase();
}

function ledgerGroupTotal(items, { person = '全部', people = [], exchangeRates = null } = {}) {
  const list = Array.isArray(items) ? items : [];
  if (person && person !== '全部') {
    return list.reduce(
      (sum, expense) => sum + ledgerExpenseShare(expense, { person, people, exchangeRates }).hkd,
      0,
    );
  }
  return list.reduce((sum, expense) => sum + Number(expense?.hkdAmount || 0), 0);
}

/** Ledger groups: dated groups first (newest date first, items in sortExpenses order), then 無日期 last (items newest-recorded first), each with an HKD subtotal. When `person` is not 全部, the subtotal is that person's allocated share. */
export function groupLedger(list, opts = {}) {
  const undated = sortExpenses(list.filter((e) => !e.date));
  const dated = sortExpenses(list.filter((e) => e.date));
  const groups = [];
  for (const e of dated) {
    const key = expenseDateKey(e.date);
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) {
      g = { key, label: expenseDateLabel(e.date), iso: key, items: [] };
      groups.push(g);
    }
    g.items.push(e);
  }
  if (undated.length) groups.push({ key: 'undated', label: '無日期', iso: null, items: undated });
  return groups.map((g) => ({ ...g, total: ledgerGroupTotal(g.items, opts) }));
}

export function undatedHint(groups) {
  const g = (groups || []).find((x) => x && x.key === 'undated');
  const count = g?.items?.length || 0;
  if (!count) return null;
  return { count, label: `${count} 筆無日期` };
}

/** True when that person's allocation bucket is above 0. Blank card assignee is 共同, not the first person. */
export function matchesPerson(e, person, people = []) {
  if (person === '全部') return true;
  if (!person) return false;
  if (!(Number(e?.hkdAmount) > 0)) {
    // Zero-amount rows have no buckets; keep them under the card assignee (blank -> 共同).
    return (String(e?.assignedTo ?? '').trim() || '共同') === person;
  }
  return Number(expenseAllocation(e, people, null)[person] || 0) > 0;
}

/** Expenses on a calendar day, joined by expenseDateKey so stored '2026年10月22日' strings match '2026-10-22' (F1). */
export function expensesOn(expenses, iso) {
  return (expenses || []).filter((e) => e.date && expenseDateKey(e.date) === iso);
}

export function dayExpenses(expenses, iso) {
  return sortExpenses(expensesOn(expenses, iso));
}
