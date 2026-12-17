import { expenseDateKey } from '../../utils/date';
import { getPartialMatchPersonShareHKD } from '../../utils/personShare';

/** Canonical stored payer when the expense was paid jointly. Not a person name. */
export const JOINT_PAYER = '共付';

/** True when `payer` is the joint-payer bucket (trimmed). Distinct from blank and 共同. */
export function isJointPayer(payer) {
  return String(payer ?? '').trim() === JOINT_PAYER;
}

/** People who settle: drop blanks, 共同, and the 共付 bucket. */
export function settlementParticipants(people) {
  return (Array.isArray(people) ? people : [])
    .map((p) => String(p ?? '').trim())
    .filter((p) => p && p !== '共同' && !isJointPayer(p));
}

/**
 * Who paid, as one bucket name.
 * A payer in `participants` is kept.
 * '共付' is its own bucket and does not fall back to participants[0].
 * Blank, 共同, or unknown still falls back to participants[0].
 * `participants` may be the raw people list — 共同, blanks, and 共付 are removed here.
 * Money settlement must not credit this return value when it is JOINT_PAYER;
 * `paidCredits` splits that amount across every settlement participant.
 * @param {{ payer?: string }} expense
 * @param {string[]} participants
 * @returns {string}
 */
export function resolvePayer(expense, participants) {
  const list = settlementParticipants(participants);
  const payer = String(expense?.payer ?? '').trim();
  if (isJointPayer(payer)) return JOINT_PAYER;
  if (payer && payer !== '共同' && list.includes(payer)) return payer;
  return list[0] || '';
}

/**
 * How one expense's HKD is credited.
 * Joint payer with N>0 settlement participants: each is credited hkd/N
 * (same raw division as a 共同 pool in personOwed). blankPayer is false.
 * Joint payer with N=0 credits nobody — it does not fall back to a person.
 * Otherwise the whole amount goes to resolvePayer.
 * @param {{ payer?: string, hkdAmount?: number }} expense
 * @param {string[]} participants
 * @returns {Array<{ person: string, amount: number, blankPayer: boolean, jointPayer: boolean, share: number }>}
 */
export function paidCredits(expense, participants) {
  const list = settlementParticipants(participants);
  const hkd = Number(expense?.hkdAmount || 0);
  const rawPayer = String(expense?.payer ?? '').trim();
  if (isJointPayer(rawPayer)) {
    const n = list.length;
    if (n === 0) return [];
    const amount = hkd / n;
    return list.map((person) => ({
      person,
      amount,
      blankPayer: false,
      jointPayer: true,
      share: n,
    }));
  }
  const person = resolvePayer(expense, list);
  if (!person) return [];
  const known = new Set(list);
  const blankPayer = !(rawPayer && rawPayer !== '共同' && known.has(rawPayer));
  return [{
    person,
    amount: hkd,
    blankPayer,
    jointPayer: false,
    share: 1,
  }];
}

function cardAssigneeBucket(expense) {
  const raw = String(expense?.assignedTo ?? '').trim();
  return raw || '共同';
}

/**
 * HKD buckets for one expense. Line items with their own named assignee (not 共同, not blank)
 * move that item's HKD share out of the card. The remainder stays on the card assignee.
 * A blank card assignee is always 共同 — never the first person in `people`.
 * An unknown name keeps its own bucket.
 * @returns {Record<string, number>}
 */
export function expenseAllocation(expense, people, exchangeRates = null) {
  const hkd = Number(expense?.hkdAmount) || 0;
  const buckets = {};
  const explicit = [];
  const seen = new Set();
  for (const item of expense?.items || []) {
    const raw = String(item?.assignedTo ?? '').trim();
    if (!raw || raw === '共同' || seen.has(raw)) continue;
    seen.add(raw);
    explicit.push(raw);
  }

  let moved = 0;
  for (const person of explicit) {
    const share = Number(getPartialMatchPersonShareHKD(expense, person, exchangeRates, '共同')) || 0;
    if (share === 0) continue;
    buckets[person] = (buckets[person] || 0) + share;
    moved += share;
  }

  const remainder = hkd - moved;
  if (remainder !== 0) {
    const card = cardAssigneeBucket(expense);
    buckets[card] = (buckets[card] || 0) + remainder;
  }
  return buckets;
}

/**
 * What each participant owes for one expense: own bucket, plus an even split of 共同 and unknown buckets.
 * @returns {Record<string, number>}
 */
export function personOwed(expense, people, exchangeRates = null) {
  const participants = settlementParticipants(people);
  const buckets = expenseAllocation(expense, people, exchangeRates);
  const known = new Set(participants);
  let pool = 0;
  for (const [name, amount] of Object.entries(buckets)) {
    if (!known.has(name)) pool += amount;
  }
  const split = participants.length > 0 ? pool / participants.length : 0;
  const owed = {};
  for (const person of participants) {
    owed[person] = (buckets[person] || 0) + split;
  }
  return owed;
}

/**
 * Per-person settlement breakdown of paid expenses and owed shares.
 * `paidTotal`, `owedTotal`, and `net` match `settleUp` for that person.
 * `blankPayer` is true when the expense's own payer was blank, 共同, or unknown and fell back to `person`.
 * Joint payer (`共付`) sets `jointPayer` and `share` (N) instead, and `blankPayer` false.
 * The line `hkd` is the amount credited to `person` (the full total, or total/N when joint).
 * Owed lines with total 0 are skipped.
 * @param {Array} expenses
 * @param {string[]} people
 * @param {Record<string, number> | null} [exchangeRates]
 * @param {string} [person]
 */
export function settlementBreakdown(expenses, people, exchangeRates = null, person = '') {
  const rates = typeof exchangeRates === 'string' && person === '' ? null : exchangeRates;
  const target = String(typeof exchangeRates === 'string' && person === '' ? exchangeRates : person ?? '').trim();
  const participants = settlementParticipants(people);
  const known = new Set(participants);
  const sharedCount = participants.length;

  const paidLines = [];
  const owedLines = [];
  let paidTotal = 0;
  let owedTotal = 0;

  if (!target || !known.has(target)) {
    return {
      person: target,
      paidLines,
      paidTotal: 0,
      owedLines,
      owedTotal: 0,
      net: 0,
    };
  }

  for (const e of expenses || []) {
    const id = e?.id;
    const title = String(e?.store ?? e?.title ?? '').trim();
    const date = String(e?.date ?? '').trim();

    const credits = paidCredits(e, participants);
    for (const credit of credits) {
      if (credit.person !== target) continue;
      paidLines.push({
        id,
        title,
        date,
        hkd: credit.amount,
        blankPayer: credit.blankPayer,
        jointPayer: credit.jointPayer,
        ...(credit.jointPayer ? { share: credit.share } : {}),
      });
      paidTotal += credit.amount;
    }

    const buckets = expenseAllocation(e, people, rates);
    const owedMap = personOwed(e, people, rates);
    const total = owedMap[target] || 0;
    owedTotal += total;

    if (total > 0) {
      const own = buckets[target] || 0;
      let sharedPart = 0;
      for (const [name, amount] of Object.entries(buckets)) {
        if (!known.has(name)) sharedPart += amount;
      }
      owedLines.push({
        id,
        title,
        date,
        own,
        sharedPart,
        sharedCount,
        total,
      });
    }
  }

  const net = paidTotal - owedTotal;

  return {
    person: target,
    paidLines,
    paidTotal,
    owedLines,
    owedTotal,
    net,
  };
}

function stableExpenseId(expense) {
  if (expense?.id == null) return '';
  return String(expense.id).trim();
}

function expenseShareDateKey(expense) {
  const raw = expense?.date;
  if (raw == null || String(raw).trim() === '') return '';
  const key = expenseDateKey(raw);
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : '';
}

/**
 * Settlement that marks this expense paid from debtor to creditor, or null.
 * Match is by expenseId + from + to. Unlinked repayments do not count.
 * @returns {object|null}
 */
export function isExpenseSettled(expenseId, debtor, creditor, settlements) {
  const id = expenseId == null ? '' : String(expenseId).trim();
  const from = String(debtor ?? '').trim();
  const to = String(creditor ?? '').trim();
  if (!id || !from || !to) return null;
  const list = Array.isArray(settlements) ? settlements : [];
  for (const s of list) {
    if (!s) continue;
    if (String(s.expenseId ?? '').trim() !== id) continue;
    if (String(s.from ?? '').trim() !== from) continue;
    if (String(s.to ?? '').trim() !== to) continue;
    return s;
  }
  return null;
}

/**
 * HKD `debtor` owes `creditor` on one 共付 expense.
 * Net is that person's paidCredits minus personOwed. A zero-net expense
 * (共同 + 共付) yields 0. A negative debtor net is split across creditors
 * in proportion to each creditor's positive net, then rounded.
 * @returns {number}
 */
function jointShareAmount(expense, people, exchangeRates, debtorName, creditorName) {
  const participants = settlementParticipants(people);
  const credits = paidCredits(expense, participants);
  const owed = personOwed(expense, people, exchangeRates);
  const paidBy = new Map();
  for (const credit of credits) {
    paidBy.set(credit.person, (paidBy.get(credit.person) || 0) + credit.amount);
  }
  const netOf = (name) => (paidBy.get(name) || 0) - (Number(owed[name]) || 0);
  let positive = 0;
  for (const person of participants) {
    const net = netOf(person);
    if (net > 0) positive += net;
  }
  const debtorNet = netOf(debtorName);
  const creditorNet = netOf(creditorName);
  if (!(debtorNet < 0) || !(creditorNet > 0) || !(positive > 0)) return 0;
  return Math.round((-debtorNet * creditorNet) / positive);
}

/**
 * Per-expense amounts `debtor` owes `creditor`.
 * Single payer, including blank / 共同 / unknown fallback: kept only when
 * resolvePayer is the creditor. The amount is the debtor's rounded owed share,
 * and `payer` is the creditor's name.
 * Joint payer (共付): amount is `jointShareAmount`. `payer` is JOINT_PAYER
 * so the picker reads 共付, not a person. Net-zero expenses produce no row.
 * Expenses without a stable id, or whose rounded amount is under 1 HKD, are skipped.
 * `settled` matches settlements by expenseId + from + to.
 * @returns {Array<{
 *   expenseId: string,
 *   expense: object,
 *   title: string,
 *   dateKey: string,
 *   payer: string,
 *   debtor: string,
 *   creditor: string,
 *   amountHKD: number,
 *   settled: boolean,
 *   settlementId?: string,
 * }>}
 */
export function expenseSharesBetween(
  expenses,
  people,
  exchangeRates,
  debtor,
  creditor,
  settlements = [],
) {
  const debtorName = String(debtor ?? '').trim();
  const creditorName = String(creditor ?? '').trim();
  if (!debtorName || !creditorName || debtorName === creditorName) return [];

  const rows = [];
  for (const expense of expenses || []) {
    const expenseId = stableExpenseId(expense);
    if (!expenseId) continue;
    const joint = isJointPayer(expense?.payer);
    let amountHKD = 0;
    let payerLabel = creditorName;
    if (joint) {
      amountHKD = jointShareAmount(expense, people, exchangeRates, debtorName, creditorName);
      payerLabel = JOINT_PAYER;
    } else {
      if (resolvePayer(expense, people) !== creditorName) continue;
      const owed = personOwed(expense, people, exchangeRates);
      amountHKD = Math.round(Number(owed[debtorName]) || 0);
    }
    if (!(amountHKD > 0)) continue;
    const match = isExpenseSettled(expenseId, debtorName, creditorName, settlements);
    const row = {
      expenseId,
      expense,
      title: String(expense?.store ?? expense?.title ?? '').trim(),
      dateKey: expenseShareDateKey(expense),
      payer: payerLabel,
      debtor: debtorName,
      creditor: creditorName,
      amountHKD,
      settled: Boolean(match),
    };
    if (match && match.id != null && String(match.id).trim() !== '') {
      row.settlementId = String(match.id).trim();
    }
    rows.push(row);
  }
  return rows;
}

