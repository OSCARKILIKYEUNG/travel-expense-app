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
  if (screen === 'magazine') return 'magazine';
  if (screen === 'plan' || screen === 'review') return screen;
  if (screen === 'settings') {
    const stage = route?.stage;
    if (stage === 'plan' || stage === 'review' || stage === 'during' || stage === 'magazine') {
      return stage;
    }
  }
  return 'during';
}

/** Landing hash (without #) for a stage. 旅途中 lands on #during (home); 目錄 lands on #magazine. */
export function stageHash(stage) {
  if (stage === 'magazine') return 'magazine';
  if (stage === 'plan') return 'plan';
  if (stage === 'review') return 'review';
  return 'during';
}

/** Settings hash that can return to magazine/plan/review afterwards. */
export function settingsHash(stage) {
  if (stage === 'plan' || stage === 'review' || stage === 'magazine') {
    return `settings&stage=${stage}`;
  }
  return 'settings';
}

export function midNavVisible(stage) {
  return stage === 'during';
}

/**
 * Model A: On an empty hash, open the 3-page Travel Magazine Hub (`{ screen: 'magazine' }`),
 * regardless of whether the trip is before / during / after today.
 * Non-empty hashes are parsed as-is (explicit #plan, #during, #review, #ledger stay as-is).
 */
export function resolveInitialRoute(hash, _trip, _todayIso) {
  const raw = String(hash || '').replace(/^#/, '');
  if (raw === '') {
    return { screen: 'magazine' };
  }
  return null;
}
