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

