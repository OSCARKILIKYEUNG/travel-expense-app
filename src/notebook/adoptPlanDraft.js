import { isValidISODate } from '../proto/ref/refRules';
import { mergeDayPatch } from './tripRate';

function cleanText(value) {
  return String(value ?? '').trim();
}

function isoInTripRange(iso, trip) {
  if (!isValidISODate(iso)) return false;
  const start = trip?.startDate;
  const end = trip?.endDate;
  if (isValidISODate(start) && iso < start) return false;
  if (isValidISODate(end) && iso > end) return false;
  return true;
}

function normalizeStops(stops) {
  if (!Array.isArray(stops)) return [];
  return stops
    .map((stop) => {
      const title = cleanText(stop?.title);
      const place = cleanText(stop?.place);
      if (!title && !place) return null;
      const time = cleanText(stop?.time);
      const item = { title: title || place, done: false };
      if (time) item.time = time;
      if (place) item.place = place;
      return item;
    })
    .filter(Boolean);
}

function draftDays(draft) {
  const list = draft?.days;
  return Array.isArray(list) ? list : [];
}

export function dayHasStops(day) {
  const items = Array.isArray(day?.itinerary) ? day.itinerary : [];
  return items.some((stop) => cleanText(stop?.title) || cleanText(stop?.place));
}

function nextStopId(idFactory, used) {
  let id = '';
  let guard = 0;
  do {
    id = typeof idFactory === 'function' ? String(idFactory()) : `plan-${Date.now()}-${guard}`;
    guard += 1;
  } while (used.has(id) && guard < 10000);
  used.add(id);
  return id;
}

function collectUsedIds(days) {
  const used = new Set();
  if (!days || typeof days !== 'object') return used;
  for (const day of Object.values(days)) {
    const items = Array.isArray(day?.itinerary) ? day.itinerary : [];
    for (const item of items) {
      if (item?.id != null && item.id !== '') used.add(String(item.id));
    }
  }
  return used;
}

function classifyDraftDays(trip, draft) {
  const toWrite = [];
  const conflicts = [];
  const empty = [];
  const outOfRange = [];
  const days = trip?.days && typeof trip.days === 'object' && !Array.isArray(trip.days) ? trip.days : {};

  for (const day of draftDays(draft)) {
    const iso = cleanText(day?.date);
    if (!isValidISODate(iso)) {
      outOfRange.push(iso || '');
      continue;
    }
    if (!isoInTripRange(iso, trip)) {
      outOfRange.push(iso);
      continue;
    }
    toWrite.push(iso);
    if (dayHasStops(days[iso])) conflicts.push(iso);
    else empty.push(iso);
  }

  return { toWrite, conflicts, empty, outOfRange };
}

export function previewAdoptPlanDraft(trip, draft) {
  return classifyDraftDays(trip, draft);
}

/**
 * Write approved day titles and stops into the existing itinerary model.
 * Empty days are written directly. Days that already have stops are written
 * only when their ISO is in `overwriteDates`. Never touches expenses.
 * Only patches title, itinerary, and optional note — journal/sticker stay.
 *
 * @returns {{ days: object, applied: string[], skippedConflicts: string[], skippedOutOfRange: string[] }}
 */
export function adoptPlanDraft(trip, draft, { overwriteDates, idFactory } = {}) {
  const baseDays =
    trip?.days && typeof trip.days === 'object' && !Array.isArray(trip.days) ? { ...trip.days } : {};
  const classified = classifyDraftDays(trip, draft);
  const allowedOverwrite = new Set(
    (Array.isArray(overwriteDates) ? overwriteDates : overwriteDates ? [...overwriteDates] : []).map(String),
  );

  const applied = [];
  const skippedConflicts = classified.conflicts.filter((iso) => !allowedOverwrite.has(iso));
  const skippedOutOfRange = classified.outOfRange.filter(Boolean);
  const used = collectUsedIds(baseDays);
  let days = baseDays;

  const byIso = new Map();
  for (const day of draftDays(draft)) {
    const iso = cleanText(day?.date);
    if (isValidISODate(iso)) byIso.set(iso, day);
  }

  for (const iso of classified.toWrite) {
    const isConflict = classified.conflicts.includes(iso);
    if (isConflict && !allowedOverwrite.has(iso)) continue;
    const source = byIso.get(iso) || {};
    const stops = normalizeStops(source.stops).map((stop) => ({
      ...stop,
      id: nextStopId(idFactory, used),
    }));
    const patch = {
      title: cleanText(source.title),
      itinerary: stops,
    };
    const note = cleanText(source.note);
    if (note) patch.note = note;
    days = mergeDayPatch(days, iso, patch);
    applied.push(iso);
  }

  return {
    days,
    applied,
    skippedConflicts,
    skippedOutOfRange,
  };
}
