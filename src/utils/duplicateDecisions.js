/**
 * Pure logic for applying per-receipt duplicate decisions, and undoing a replace.
 * Nothing here mutates its inputs.
 */

export const UNDO_TTL_MS = 2 * 60 * 1000;

function idsEqual(a, b) {
  return String(a) === String(b);
}

function findById(list, id) {
  return (list || []).find((e) => idsEqual(e?.id, id)) || null;
}

function mergeDismissedIds(record, matchId) {
  const prev = Array.isArray(record?.duplicateDismissedIds) ? record.duplicateDismissedIds : [];
  const next = [];
  for (const id of prev) {
    if (!next.some((seen) => idsEqual(seen, id))) next.push(id);
  }
  if (matchId != null && matchId !== '' && !next.some((seen) => idsEqual(seen, matchId))) {
    next.push(matchId);
  }
  return next;
}

/**
 * @param {object[]} expenses current trip expenses
 * @param {Array<{record: object, matchId: number, level: string}>} conflicts
 * @param {Record<string|number, 'skip'|'keep'|'replace'>} decisions keyed by record.id.
 *   Missing / cancel: skip the conflicting record (do not insert).
 * @returns {{ expenses: object[], summary: {skipped:number, kept:number, replaced:number, pending:number}, undoEntries: Array<{removed: object, addedId: number}> }}
 */
export function applyDuplicateDecisions(expenses, conflicts, decisions = {}) {
  let next = [...expenses];
  const summary = { skipped: 0, kept: 0, replaced: 0, pending: 0 };
  const undoEntries = [];
  const replacedTargets = new Set();

  for (const { record, matchId } of conflicts) {
    let choice = decisions[record.id] ?? decisions[String(record.id)];
    if (choice === 'replace') {
      const alreadyReplaced = [...replacedTargets].some((id) => idsEqual(id, matchId));
      const target = findById(next, matchId);
      // Same old record already replaced in this batch: skip the extra replace.
      // Never stamp record-wide duplicateDismissed on the leftover scan.
      if (alreadyReplaced) choice = 'skip';
      // Target gone: keep both rather than lose the new scan.
      else if (!target) choice = 'keep';
    }

    if (choice === 'keep') {
      next = [{
        ...record,
        duplicateOf: matchId,
        duplicateDismissedIds: mergeDismissedIds(record, matchId),
      }, ...next];
      summary.kept += 1;
    } else if (choice === 'replace') {
      const target = findById(next, matchId);
      replacedTargets.add(matchId);
      undoEntries.push({ removed: JSON.parse(JSON.stringify(target)), addedId: record.id });
      next = [record, ...next.filter((e) => !idsEqual(e.id, matchId))];
      summary.replaced += 1;
    } else if (choice === 'skip' || choice == null || choice === '') {
      summary.skipped += 1;
    } else {
      summary.skipped += 1;
    }
  }
  return { expenses: next, summary, undoEntries };
}

export function createUndoState(undoEntries, tripId, now = Date.now(), ttl = UNDO_TTL_MS) {
  if (!undoEntries?.length) return null;
  return { entries: undoEntries, tripId, expiresAt: now + ttl };
}

export function isUndoActive(state, tripId, now = Date.now()) {
  return Boolean(state && state.entries?.length && state.tripId === tripId && state.expiresAt > now);
}

/**
 * Restore replaced records. The record added by the replace is removed, unless the user has
 * edited it in the meantime (then both are kept, so no edits are lost).
 */
export function undoReplace(expenses, state) {
  let next = [...expenses];
  let restored = 0;
  let keptEdited = 0;
  for (const { removed, addedId } of state?.entries || []) {
    const added = next.find((e) => e.id === addedId);
    if (added?.editedAt) {
      keptEdited += 1;
    } else {
      next = next.filter((e) => e.id !== addedId);
    }
    if (!next.some((e) => e.id === removed.id)) {
      next = [removed, ...next];
      restored += 1;
    }
  }
  return { expenses: next, restored, keptEdited };
}

export function dismissDuplicate(expenses, id) {
  return expenses.map((e) => (e.id === id ? { ...e, duplicateDismissed: true } : e));
}

/**
 * Hide 還原 unless every remaining entry's replacement is still in the list.
 * An undo bar without the replacement is a stale reload and is dropped.
 * Entries that still match are kept; if none match, the whole undo state is dropped.
 */
export function reconcileUndoState(state, expenses, tripId, now = Date.now()) {
  if (!isUndoActive(state, tripId, now)) return null;
  const ids = new Set((expenses || []).map((e) => e?.id));
  const entries = state.entries.filter((entry) => entry && ids.has(entry.addedId) && entry.removed);
  if (!entries.length) return null;
  if (entries.length === state.entries.length) return state;
  return { ...state, entries };
}

/** Closing the dialog (稍後再決定) must not reuse the keep-both toast. */
export function duplicateResolutionToastKey(summary = {}) {
  const pending = summary.pending || 0;
  const acted = (summary.skipped || 0) + (summary.kept || 0) + (summary.replaced || 0);
  if (pending > 0 && acted === 0) return 'toast.duplicateDecideLater';
  return 'toast.duplicateResolved';
}

export function defaultDuplicateChoice(conflict) {
  return conflict?.sourceHashForced ? 'keep' : 'skip';
}

export function choiceForConflict(state, conflict) {
  const id = conflict?.record?.id;
  if (id != null && state?.choices && Object.prototype.hasOwnProperty.call(state.choices, id)) {
    return state.choices[id];
  }
  if (id != null && state?.choices && Object.prototype.hasOwnProperty.call(state.choices, String(id))) {
    return state.choices[String(id)];
  }
  return defaultDuplicateChoice(conflict);
}

/**
 * Choice step is the only initial screen, including when `existing` holds a
 * user-edited record. editedAt / userEditedPricing must not set confirming.
 * Hash-forced scans default to keep so Confirm does not discard a paid scan.
 * @param {object[]} [existing] matched records the dialog was given
 * @param {object[]} [conflicts]
 */
export function createDuplicateReviewState(existing, conflicts) {
  const records = Array.isArray(existing) ? existing : [];
  const hasEdited = records.some((record) => Boolean(record?.editedAt || record?.userEditedPricing));
  const choices = {};
  for (const conflict of Array.isArray(conflicts) ? conflicts : []) {
    const id = conflict?.record?.id;
    if (id == null || id === '') continue;
    if (conflict?.sourceHashForced) choices[id] = 'keep';
  }
  if (hasEdited) {
    // BUG-DUP-2: an edited match must not open the confirm step by itself.
    return { choices, confirming: false, exclusiveNote: false };
  }
  return { choices, confirming: false, exclusiveNote: false };
}

export function duplicateReviewReduce(state, action) {
  const base = state && typeof state === 'object' ? state : createDuplicateReviewState();
  if (action?.type === 'reset') return createDuplicateReviewState(action.existing, action.conflicts);
  if (action?.type === 'choose') {
    const choices = { ...base.choices, [action.id]: action.choice };
    let exclusiveNote = Boolean(base.exclusiveNote);
    if (action.choice === 'replace' && Array.isArray(action.conflicts)) {
      const current = action.conflicts.find((row) => idsEqual(row?.record?.id, action.id));
      const matchId = current?.matchId;
      if (matchId != null) {
        for (const other of action.conflicts) {
          const otherId = other?.record?.id;
          if (otherId == null || idsEqual(otherId, action.id)) continue;
          if (!idsEqual(other.matchId, matchId)) continue;
          const otherChoice = Object.prototype.hasOwnProperty.call(choices, otherId)
            ? choices[otherId]
            : Object.prototype.hasOwnProperty.call(choices, String(otherId))
              ? choices[String(otherId)]
              : defaultDuplicateChoice(other);
          if (otherChoice === 'replace') {
            choices[otherId] = 'skip';
            exclusiveNote = true;
          }
        }
      }
    }
    return {
      choices,
      confirming: false,
      exclusiveNote,
    };
  }
  if (action?.type === 'back') return { ...base, confirming: false };
  if (action?.type === 'requestConfirm') {
    if (Number(action.replaceCount) > 0) return { ...base, confirming: true };
    return { ...base, confirming: false };
  }
  return base;
}

/** Unique existing records that would be removed by the current replace choices. */
export function uniqueReplaceMatchIds(conflicts, state, existing) {
  const byId = new Set((existing || []).map((row) => String(row?.id)));
  const seen = new Set();
  const ids = [];
  for (const conflict of conflicts || []) {
    if (choiceForConflict(state, conflict) !== 'replace') continue;
    const matchId = conflict?.matchId;
    if (matchId == null || !byId.has(String(matchId))) continue;
    const key = String(matchId);
    if (seen.has(key)) continue;
    seen.add(key);
    ids.push(matchId);
  }
  return ids;
}

/** Confirm step opens only after 取代舊記錄 was chosen and 確認 pressed, and the count is non-zero. */
export function shouldShowReplaceConfirm(state, replaceCount) {
  return Boolean(state?.confirming) && Number(replaceCount) > 0;
}
