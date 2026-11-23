import { dayCounter } from '../proto/shared/display';
import { isValidISODate } from '../proto/ref/refRules';

export const TRIP_STAGES = ['plan', 'during', 'review'];

/**
 * Date-based default stage for a trip.
 * before start → plan, during → during, after end → review.
 * Invalid or missing dates fall back to 'during'.
 */
export function defaultTripStage(trip, todayIso) {
  const start = trip?.startDate;
  const end = trip?.endDate;
  if (!isValidISODate(start) || !isValidISODate(end) || !isValidISODate(todayIso)) {
    return 'during';
  }
  const { phase } = dayCounter(trip, todayIso);
  if (phase === 'before') return 'plan';
  if (phase === 'after') return 'review';
  return 'during';
}

/** Active product stage implied by a parsed hash route. */
export function stageFromRoute(route) {
  const screen = route?.screen;
  if (screen === 'plan' || screen === 'review') return screen;
  if (screen === 'settings') {
    const stage = route?.stage;
    if (stage === 'plan' || stage === 'review' || stage === 'during') return stage;
  }
  return 'during';
}

/** Landing hash (without #) for a stage. 旅途中 lands on #during (home). */
export function stageHash(stage) {
  if (stage === 'plan') return 'plan';
  if (stage === 'review') return 'review';
  return 'during';
}

/** Settings hash that can return to plan/review afterwards. */
export function settingsHash(stage) {
  if (stage === 'plan' || stage === 'review') return `settings&stage=${stage}`;
  return 'settings';
}

export function midNavVisible(stage) {
  return stage === 'during';
}

/**
 * On an empty hash, apply the date default (plan/review).
 * Mid-trip default stays on home (`{ screen: 'home' }`).
 * Non-empty hashes are parsed as-is (explicit mid routes stay mid).
 */
export function resolveInitialRoute(hash, trip, todayIso) {
  const raw = String(hash || '').replace(/^#/, '');
  if (raw === '') {
    const stage = defaultTripStage(trip, todayIso);
    if (stage === 'plan') return { screen: 'plan' };
    if (stage === 'review') return { screen: 'review' };
    return { screen: 'home' };
  }
  return null;
}
