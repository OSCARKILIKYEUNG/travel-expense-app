import { expenseDateKey } from '../../utils/date';
import { getPartialMatchPersonShareHKD } from '../../utils/personShare';

/** Canonical stored payer when the expense was paid jointly. Not a person name. */
export const JOINT_PAYER = '共付';

/**
 * True only when the expense is flagged out of settlement.
 * Missing or any non-true value stays in settlement (default false).
 * Spending totals, charts, and the ledger still count the expense.
 * @param {{ excludeFromSplit?: boolean }} [expense]
 */
export function isExcludedFromSplit(expense) {
  return expense?.excludeFromSplit === true;
}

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

/** Whole-bill spending owners: 共同 first, then each person except 共同 and 共付. */
export function spendAssignOptions(people) {
  const options = ['共同'];
  const seen = new Set(options);
  for (const person of Array.isArray(people) ? people : []) {
    const text = String(person ?? '').trim();
    if (!text || text === '共同' || isJointPayer(text) || seen.has(text)) continue;
    seen.add(text);
    options.push(text);
  }
  return options;
}

export function spendAssignUsesSelect(options) {
  const list = Array.isArray(options) ? options : [];
  return list.length > 4 || list.some((name) => String(name ?? '').length > 10);
}

/**
 * Effective item assignee: blank item follows the bill; blank bill is 共同.
 */
export function effectiveItemAssignee(item, billAssignedTo) {
  const stored = String(item?.assignedTo ?? '').trim();
  if (stored) return stored;
  return cardAssigneeBucket({ assignedTo: billAssignedTo });
}

/** True when any receipt line's effective assignee differs from the bill assignee. */
export function billSplitByItems(expense) {
  const items = expense?.items;
  if (!Array.isArray(items) || items.length === 0) return false;
  const bill = cardAssigneeBucket(expense);
  return items.some((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    return effectiveItemAssignee(item, expense?.assignedTo) !== bill;
  });
}

/**
 * Assign the whole bill's spending to `nextAssignee`.
 * Returns a new expense. Item `assignedTo` overrides are removed so every line
 * follows the bill. Payer and every other field stay as they were.
 * Non-array `items` is left unchanged.
 */
export function assignWholeBill(expense, nextAssignee) {
  const source = expense && typeof expense === 'object' ? expense : {};
  const next = { ...source, assignedTo: nextAssignee };
  if (!Array.isArray(source.items)) return next;
  next.items = source.items.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    if (!Object.prototype.hasOwnProperty.call(item, 'assignedTo')) return item;
    const copy = { ...item };
    delete copy.assignedTo;
    return copy;
  });
  return next;
}

/**
 * Update per-item spending assignments on `expense`.
 * Returns a new expense with updated `items` while preserving `payer`,
 * `excludeFromSplit`, `includedTaxBreakdown`, `hkdAmount`, `assignedTo`,
 * and all other fields.
 */
export function assignExpenseItems(expense, updatedItems) {
  const source = expense && typeof expense === 'object' ? expense : {};
  if (!Array.isArray(updatedItems)) return { ...source };
  const bill = cardAssigneeBucket(source);
  const items = updatedItems.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    const copy = { ...item };
    const raw = String(copy.assignedTo ?? '').trim();
    if (!raw || raw === bill) {
      delete copy.assignedTo;
    } else {
      copy.assignedTo = raw;
    }
    return copy;
  });
  return { ...source, items };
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

  // Items explicitly marked 共同 are shared even when the card itself names a person.
  // Blank item assignees still follow the card, so old bills are unchanged.
  const card = cardAssigneeBucket(expense);
  if (card !== '共同') {
    const explicitShared = (expense?.items || []).some(
      (item) => String(item?.assignedTo ?? '').trim() === '共同',
    );
    if (explicitShared) {
      const share = Number(getPartialMatchPersonShareHKD(expense, '共同', exchangeRates, '共同')) || 0;
      if (share !== 0) {
        buckets['共同'] = (buckets['共同'] || 0) + share;
        moved += share;
      }
    }
  }

  const remainder = hkd - moved;
  if (remainder !== 0) {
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
    if (isExcludedFromSplit(e)) continue;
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
 * Unrounded HKD `debtor` owes `creditor` on one 共付 expense.
 * Net is that person's paidCredits minus personOwed. A zero-net expense
 * (共同 + 共付) yields 0. A negative debtor net is split across creditors
 * in proportion to each creditor's positive net.
 * @returns {number}
 */
function jointShareExact(expense, people, exchangeRates, debtorName, creditorName) {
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
  return (-debtorNet * creditorNet) / positive;
}

/**
 * Per-expense amounts `debtor` owes `creditor`.
 * Single payer, including blank / 共同 / unknown fallback: kept only when
 * resolvePayer is the creditor. The amount is the debtor's rounded owed share,
 * and `payer` is the creditor's name.
 * Joint payer (共付): amount is the rounded joint share. `payer` is JOINT_PAYER
 * so the picker reads 共付, not a person. Net-zero expenses produce no row.
 * `exactHKD` is the unrounded share; `amountHKD` stays the per-row rounded integer.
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
    if (isExcludedFromSplit(expense)) continue;
    const expenseId = stableExpenseId(expense);
    if (!expenseId) continue;
    const joint = isJointPayer(expense?.payer);
    let exactHKD = 0;
    let payerLabel = creditorName;
    if (joint) {
      exactHKD = jointShareExact(expense, people, exchangeRates, debtorName, creditorName);
      payerLabel = JOINT_PAYER;
    } else {
      if (resolvePayer(expense, people) !== creditorName) continue;
      const owed = personOwed(expense, people, exchangeRates);
      exactHKD = Number(owed[debtorName]) || 0;
    }
    const amountHKD = Math.round(exactHKD);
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
      exactHKD,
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

/**
 * Repayments linked to an excluded expense do not move settlement nets.
 * The ledger row is left untouched. Unlinked repayments still count.
 * @param {Array} expenses
 * @param {Array} settlements
 */
export function settlementsForMath(expenses, settlements) {
  const list = Array.isArray(settlements) ? settlements : [];
  const excluded = new Set();
  for (const expense of expenses || []) {
    if (!isExcludedFromSplit(expense)) continue;
    const id = stableExpenseId(expense);
    if (id) excluded.add(id);
  }
  if (excluded.size === 0) return list;
  return list.filter((s) => {
    const id = String(s?.expenseId ?? '').trim();
    return !id || !excluded.has(id);
  });
}

function directionKey(from, to) {
  return `${from}\0${to}`;
}

function compareShareDateAsc(a, b) {
  const da = a?.dateKey || '';
  const db = b?.dateKey || '';
  if (da !== db) {
    if (!da) return 1;
    if (!db) return -1;
    return da < db ? -1 : 1;
  }
  return String(a?.expenseId ?? '').localeCompare(String(b?.expenseId ?? ''), 'en');
}

function compareShareDateDesc(a, b) {
  const da = a?.dateKey || '';
  const db = b?.dateKey || '';
  if (da !== db) {
    if (!da) return 1;
    if (!db) return -1;
    return da < db ? 1 : -1;
  }
  const id = String(a?.expenseId ?? '').localeCompare(String(b?.expenseId ?? ''), 'en');
  if (id !== 0) return id;
  return String(a?.key ?? '').localeCompare(String(b?.key ?? ''), 'en');
}

function roundMoney(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.round(v);
}

function shareExact(share) {
  const exact = Number(share?.exactHKD);
  if (Number.isFinite(exact)) return exact;
  return Number(share?.amountHKD) || 0;
}

/** Floor that treats binary-dust values as the integer they already are. */
function floorMoney(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return 0;
  const nearest = Math.round(v);
  if (Math.abs(v - nearest) < 1e-6) return Math.max(0, nearest);
  return Math.max(0, Math.floor(v + 1e-9));
}

/**
 * Integer nets implied by the same greedy rounding `settleUp` prints in the headline.
 * @param {Array<{ person: string, net: number }>} settleRows
 * @param {string[]} participants
 */
function impliedHeadlineNets(settleRows, participants) {
  const raw = Object.fromEntries(participants.map((person) => [person, 0]));
  for (const row of settleRows || []) {
    const person = String(row?.person ?? '').trim();
    if (person in raw) raw[person] = Number(row.net) || 0;
  }
  const target = Object.fromEntries(participants.map((person) => [person, 0]));
  for (const tr of greedyNetTransfers(raw, participants)) {
    if (!(tr.from in target) || !(tr.to in target)) continue;
    target[tr.from] -= tr.amount;
    target[tr.to] += tr.amount;
  }
  return target;
}

function signedNets(rows, participants) {
  const nets = Object.fromEntries(participants.map((person) => [person, 0]));
  for (const row of rows || []) {
    const debtor = String(row?.debtor ?? '').trim();
    const creditor = String(row?.creditor ?? '').trim();
    if (!(debtor in nets) || !(creditor in nets)) continue;
    const amount = roundMoney(row?.amountHKD);
    nets[debtor] -= amount;
    nets[creditor] += amount;
  }
  return nets;
}

function netsMatchTarget(rows, target, participants) {
  const nets = signedNets(rows, participants);
  return participants.every((person) => (nets[person] || 0) === (target[person] || 0));
}

/**
 * Give each pending row an integer near its exact amount so the signed sums
 * match the headline nets. Largest fractional parts receive the extra dollar,
 * ties broken by date then id (oldest first). At most +1 above the floor.
 * @returns {boolean} false when no such assignment exists
 */
function distributeLargestRemainder(rows, target, participants) {
  const items = rows.map((row) => {
    const exact = shareExact(row);
    row.exactHKD = exact;
    const base = floorMoney(exact);
    const frac = Math.abs(exact - base) < 1e-6 ? 0 : exact - base;
    row.amountHKD = base;
    return { row, base, frac, bumped: false };
  });

  const gap = { ...target };
  const current = signedNets(rows, participants);
  for (const person of participants) gap[person] = (target[person] || 0) - (current[person] || 0);

  const cleared = () => participants.every((person) => gap[person] === 0);
  for (let step = 0; step < items.length && !cleared(); step += 1) {
    let receiver = null;
    let payer = null;
    for (const person of participants) {
      if (gap[person] > 0 && (receiver == null || gap[person] > gap[receiver])) receiver = person;
      if (gap[person] < 0 && (payer == null || gap[person] < gap[payer])) payer = person;
    }
    if (receiver == null || payer == null) break;
    const candidates = items.filter((item) => (
      !item.bumped
      && item.row.debtor === payer
      && item.row.creditor === receiver
    ));
    candidates.sort((a, b) => {
      if (Math.abs(b.frac - a.frac) > 1e-9) return b.frac - a.frac;
      const byDate = compareShareDateAsc(a.row, b.row);
      if (byDate !== 0) return byDate;
      const byDebtor = String(a.row.debtor).localeCompare(String(b.row.debtor), 'en');
      if (byDebtor !== 0) return byDebtor;
      return String(a.row.creditor).localeCompare(String(b.row.creditor), 'en');
    });
    const pick = candidates[0];
    if (!pick) break;
    pick.bumped = true;
    pick.row.amountHKD = pick.base + 1;
    gap[payer] += 1;
    gap[receiver] -= 1;
  }

  if (!cleared()) {
    for (const item of items) item.row.amountHKD = roundMoney(item.row.exactHKD);
    return netsMatchTarget(rows, target, participants);
  }
  return true;
}

function assignPendingDisplayAmounts(pending, participants, settleRows) {
  for (const row of pending) {
    const exact = shareExact(row);
    row.exactHKD = exact;
    row.amountHKD = exact;
  }
  const canReconcile = Array.isArray(settleRows) && settleRows.length > 0 && participants.length > 0;
  if (!canReconcile) {
    for (const row of pending) row.amountHKD = roundMoney(row.exactHKD);
    return true;
  }
  return distributeLargestRemainder(pending, impliedHeadlineNets(settleRows, participants), participants);
}

/**
 * Greedy net transfers. Same rounding rule as `settleUp`.
 * @param {Record<string, number>} nets
 * @param {string[]} order
 */
export function greedyNetTransfers(nets, order) {
  const people = Array.isArray(order) ? order : [];
  const debtors = people
    .map((person, index) => ({ person, rem: -(Number(nets?.[person]) || 0), order: index }))
    .filter((d) => d.rem > 1e-9);
  const creditors = people
    .map((person, index) => ({ person, rem: Number(nets?.[person]) || 0, order: index }))
    .filter((c) => c.rem > 1e-9);
  const transfers = [];
  while (debtors.length > 0 && creditors.length > 0) {
    debtors.sort((a, b) => (Math.abs(b.rem - a.rem) > 1e-9 ? b.rem - a.rem : a.order - b.order));
    creditors.sort((a, b) => (Math.abs(b.rem - a.rem) > 1e-9 ? b.rem - a.rem : a.order - b.order));
    const debtor = debtors[0];
    const creditor = creditors[0];
    const matched = Math.min(debtor.rem, creditor.rem);
    const rounded = Math.round(matched);
    if (rounded >= 1) {
      transfers.push({ from: debtor.person, to: creditor.person, amount: rounded });
    }
    debtor.rem -= matched;
    creditor.rem -= matched;
    if (debtor.rem <= 1e-9) debtors.shift();
    if (creditor.rem <= 1e-9) creditors.shift();
  }
  return transfers;
}

/**
 * Net transfers implied by the pending rows (expense shares, repayment credits, adjustments).
 * @param {Array} pending
 * @param {string[]} people
 */
export function transfersForPending(pending, people) {
  const participants = settlementParticipants(people);
  const nets = {};
  for (const person of participants) nets[person] = 0;
  for (const row of pending || []) {
    const debtor = String(row?.debtor ?? '').trim();
    const creditor = String(row?.creditor ?? '').trim();
    if (!debtor || !creditor || !(debtor in nets) || !(creditor in nets)) continue;
    const amount = Number(row?.amountHKD) || 0;
    nets[debtor] -= amount;
    nets[creditor] += amount;
  }
  return greedyNetTransfers(nets, participants);
}

function collectPairShares(expenses, people, exchangeRates, settlements) {
  const participants = settlementParticipants(people);
  const shares = [];
  for (const debtor of participants) {
    for (const creditor of participants) {
      if (debtor === creditor) continue;
      shares.push(
        ...expenseSharesBetween(expenses, people, exchangeRates, debtor, creditor, settlements),
      );
    }
  }
  return { participants, shares };
}

function expenseTitle(expense) {
  return String(expense?.store ?? expense?.title ?? '').trim();
}

/**
 * Pending obligations and handled rows for the settlement card.
 *
 * Unlinked repayments (no expenseId — the whole-balance 「標記已還」 record)
 * are applied to open shares of the same from→to, oldest date first.
 * A share they fully cover leaves the pending list and is handled as paid.
 * A partial cover stays pending at the remaining amount.
 * Money left over (or paid to someone who is not the creditor of an open share)
 * stays on the list as a credit row in the reverse direction, so the pending
 * list plus recorded repayments still nets to `settleUp`.
 *
 * Linked repayments reduce that expense's share. When the linked sum covers
 * the share (or leaves less than 1 HKD), the row is handled as paid.
 * Pass `settleRows` from `settleUp` so each pending row's integer amount is
 * chosen with largest-remainder: the signed sum of expense rows and unlinked
 * credit rows matches the headline transfer nets. No synthetic adjustment row.
 *
 * @param {Array} expenses
 * @param {string[]} people
 * @param {Record<string, number> | null} [exchangeRates]
 * @param {Array} [settlements]
 * @param {Array<{ person: string, net: number }>} [settleRows]
 */
export function buildSettlementBoard(
  expenses,
  people,
  exchangeRates = null,
  settlements = [],
  settleRows = null,
) {
  const list = Array.isArray(expenses) ? expenses : [];
  const mathSettlements = settlementsForMath(list, settlements);
  const { participants, shares } = collectPairShares(list, people, exchangeRates, mathSettlements);
  const known = new Set(participants);

  const linkedByKey = new Map();
  const unlinkedPools = new Map();
  for (const s of mathSettlements) {
    const from = String(s?.from ?? '').trim();
    const to = String(s?.to ?? '').trim();
    const amt = Number(s?.hkdAmount) || 0;
    if (!from || !to || from === to || !known.has(from) || !known.has(to)) continue;
    if (!Number.isFinite(amt) || amt <= 0) continue;
    const expenseId = String(s?.expenseId ?? '').trim();
    if (expenseId) {
      const key = `${expenseId}\0${from}\0${to}`;
      linkedByKey.set(key, (linkedByKey.get(key) || 0) + amt);
    } else {
      const key = directionKey(from, to);
      unlinkedPools.set(key, (unlinkedPools.get(key) || 0) + amt);
    }
  }

  const openByDir = new Map();
  const handled = [];

  for (const share of shares) {
    const exact = shareExact(share);
    const linked = linkedByKey.get(`${share.expenseId}\0${share.debtor}\0${share.creditor}`) || 0;
    const remaining = exact - linked;
    // A recorded payment that leaves under 1 HKD closes the row. The leftover
    // fraction is absorbed by other rows' display amounts, not a new line.
    if (linked > 1e-9 && remaining < 1 - 1e-9) {
      handled.push({
        key: `settled:${share.expenseId}:${share.debtor}:${share.creditor}`,
        expenseId: share.expenseId,
        kind: 'settled',
        title: share.title,
        dateKey: share.dateKey,
        amountHKD: linked >= 1 ? roundMoney(linked) : roundMoney(share.amountHKD),
        debtor: share.debtor,
        creditor: share.creditor,
        payer: share.payer,
        expense: share.expense,
      });
      const surplus = linked - exact;
      if (surplus >= 1 - 1e-9) {
        const key = directionKey(share.debtor, share.creditor);
        unlinkedPools.set(key, (unlinkedPools.get(key) || 0) + surplus);
      }
    } else if (remaining >= 0.5 - 1e-9) {
      const dir = directionKey(share.debtor, share.creditor);
      const bucket = openByDir.get(dir) || [];
      bucket.push({
        ...share,
        exactHKD: remaining,
        amountHKD: remaining,
        originalAmountHKD: share.amountHKD,
        kind: 'expense',
      });
      openByDir.set(dir, bucket);
    }
  }

  const pending = [];
  for (const [dir, bucket] of openByDir) {
    let pool = Number(unlinkedPools.get(dir)) || 0;
    unlinkedPools.delete(dir);
    const ordered = [...bucket].sort(compareShareDateAsc);
    for (const share of ordered) {
      const exact = shareExact(share);
      if (pool > 1e-9 && pool >= exact - 1e-9) {
        pool = Math.abs(pool - exact) < 1e-9 ? 0 : pool - exact;
        handled.push({
          key: `covered:${share.expenseId}:${share.debtor}:${share.creditor}`,
          expenseId: share.expenseId,
          kind: 'covered',
          title: share.title,
          dateKey: share.dateKey,
          amountHKD: share.originalAmountHKD ?? roundMoney(exact),
          debtor: share.debtor,
          creditor: share.creditor,
          payer: share.payer,
          expense: share.expense,
        });
      } else if (pool > 1e-9) {
        const left = exact - pool;
        pool = 0;
        if (left >= 0.5 - 1e-9) {
          pending.push({ ...share, exactHKD: left, amountHKD: left, kind: 'expense' });
        } else {
          handled.push({
            key: `covered:${share.expenseId}:${share.debtor}:${share.creditor}`,
            expenseId: share.expenseId,
            kind: 'covered',
            title: share.title,
            dateKey: share.dateKey,
            amountHKD: share.originalAmountHKD ?? roundMoney(exact),
            debtor: share.debtor,
            creditor: share.creditor,
            payer: share.payer,
            expense: share.expense,
          });
        }
      } else if (exact >= 0.5 - 1e-9) {
        pending.push({ ...share, exactHKD: exact, amountHKD: exact, kind: 'expense' });
      }
    }
    if (pool >= 0.5 - 1e-9) {
      const [from, to] = dir.split('\0');
      pending.push({
        kind: 'credit',
        key: `credit:${to}:${from}`,
        expenseId: '',
        debtor: to,
        creditor: from,
        exactHKD: pool,
        amountHKD: pool,
        title: '',
        dateKey: '',
        payer: '',
      });
    }
  }

  for (const [dir, rawPool] of unlinkedPools) {
    const pool = Number(rawPool) || 0;
    if (pool < 0.5 - 1e-9) continue;
    const [from, to] = dir.split('\0');
    pending.push({
      kind: 'credit',
      key: `credit:${to}:${from}`,
      expenseId: '',
      debtor: to,
      creditor: from,
      exactHKD: pool,
      amountHKD: pool,
      title: '',
      dateKey: '',
      payer: '',
    });
  }

  for (let index = 0; index < list.length; index += 1) {
    const expense = list[index];
    if (!isExcludedFromSplit(expense)) continue;
    const expenseId = stableExpenseId(expense);
    handled.push({
      key: expenseId ? `excluded:${expenseId}` : `excluded:idx:${index}`,
      expenseId,
      kind: 'excluded',
      title: expenseTitle(expense),
      dateKey: expenseShareDateKey(expense),
      amountHKD: Number(expense?.hkdAmount) || 0,
      expense,
    });
  }

  const mentioned = new Set();
  for (const row of handled) {
    if (row.expenseId) mentioned.add(String(row.expenseId));
  }
  for (const row of pending) {
    if (row.expenseId) mentioned.add(String(row.expenseId));
  }
  for (const expense of list) {
    if (!isJointPayer(expense?.payer) || isExcludedFromSplit(expense)) continue;
    const expenseId = stableExpenseId(expense);
    if (!expenseId || mentioned.has(expenseId)) continue;
    handled.push({
      key: `joint:${expenseId}`,
      expenseId,
      kind: 'joint-zero',
      title: expenseTitle(expense),
      dateKey: expenseShareDateKey(expense),
      amountHKD: Number(expense?.hkdAmount) || 0,
      payer: JOINT_PAYER,
      expense,
    });
  }

  const reconciled = assignPendingDisplayAmounts(pending, participants, settleRows);
  for (let index = pending.length - 1; index >= 0; index -= 1) {
    if (!(pending[index].amountHKD >= 1)) pending.splice(index, 1);
  }

  const rank = (row) => (row.kind === 'expense' ? 0 : row.kind === 'credit' ? 1 : 2);
  pending.sort((a, b) => {
    const byKind = rank(a) - rank(b);
    if (byKind !== 0) return byKind;
    return compareShareDateDesc(a, b);
  });
  handled.sort(compareShareDateDesc);

  const expenseCounts = new Map();
  for (const row of pending) {
    if (row.kind !== 'expense' || !row.expenseId) continue;
    expenseCounts.set(row.expenseId, (expenseCounts.get(row.expenseId) || 0) + 1);
  }
  for (const row of pending) {
    if (row.kind === 'credit') {
      row.rowId = `repay-${row.debtor}-${row.creditor}`;
    } else if ((expenseCounts.get(row.expenseId) || 0) > 1) {
      row.rowId = `${row.expenseId}-${row.debtor}-${row.creditor}`;
    } else {
      row.rowId = String(row.expenseId);
    }
  }

  return { pending, handled, reconciled };
}

