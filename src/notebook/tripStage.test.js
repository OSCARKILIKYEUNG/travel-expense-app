import { describe, expect, it } from 'vitest';
import { parseRoute } from '../proto/ref/refLogic';
import {
  defaultTripStage,
  midNavVisible,
  resolveInitialRoute,
  settingsHash,
  stageFromRoute,
  stageHash,
} from './tripStage';

const trip = { startDate: '2026-10-18', endDate: '2026-10-27' };

describe('defaultTripStage', () => {
  it('maps before / during / after trip dates', () => {
    expect(defaultTripStage(trip, '2026-10-17')).toBe('plan');
    expect(defaultTripStage(trip, '2026-10-18')).toBe('during');
    expect(defaultTripStage(trip, '2026-10-22')).toBe('during');
    expect(defaultTripStage(trip, '2026-10-27')).toBe('during');
    expect(defaultTripStage(trip, '2026-10-28')).toBe('review');
  });

  it('falls back to during when dates are missing or invalid', () => {
    expect(defaultTripStage({}, '2026-10-22')).toBe('during');
    expect(defaultTripStage(trip, 'not-a-date')).toBe('during');
    expect(defaultTripStage(null, '2026-10-22')).toBe('during');
  });
});

describe('stage routing helpers', () => {
  it('maps routes to stages, including settings stage param', () => {
    expect(stageFromRoute({ screen: 'plan' })).toBe('plan');
    expect(stageFromRoute({ screen: 'review' })).toBe('review');
    expect(stageFromRoute({ screen: 'home' })).toBe('during');
    expect(stageFromRoute({ screen: 'ledger' })).toBe('during');
    expect(stageFromRoute({ screen: 'day' })).toBe('during');
    expect(stageFromRoute({ screen: 'add' })).toBe('during');
    expect(stageFromRoute({ screen: 'charts' })).toBe('during');
    expect(stageFromRoute({ screen: 'settings' })).toBe('during');
    expect(stageFromRoute({ screen: 'settings', stage: 'plan' })).toBe('plan');
    expect(stageFromRoute({ screen: 'settings', stage: 'review' })).toBe('review');
    expect(stageFromRoute({ screen: 'settings', stage: 'during' })).toBe('during');
  });

  it('builds landing and settings hashes', () => {
    expect(stageHash('plan')).toBe('plan');
    expect(stageHash('review')).toBe('review');
    expect(stageHash('during')).toBe('during');
    expect(parseRoute('#during')).toEqual({ screen: 'home' });
    expect(settingsHash('plan')).toBe('settings&stage=plan');
    expect(settingsHash('review')).toBe('settings&stage=review');
    expect(settingsHash('during')).toBe('settings');
  });

  it('hides mid nav outside 旅途中', () => {
    expect(midNavVisible('during')).toBe(true);
    expect(midNavVisible('plan')).toBe(false);
    expect(midNavVisible('review')).toBe(false);
  });

  it('applies date default only for an empty hash', () => {
    expect(resolveInitialRoute('', trip, '2026-10-10')).toEqual({ screen: 'plan' });
    expect(resolveInitialRoute('#', trip, '2026-10-28')).toEqual({ screen: 'review' });
    expect(resolveInitialRoute('', trip, '2026-10-22')).toEqual({ screen: 'home' });
    expect(resolveInitialRoute('#ledger', trip, '2026-10-10')).toBeNull();
    expect(resolveInitialRoute('#plan', trip, '2026-10-22')).toBeNull();
  });

  it('parseRoute understands plan, review, and settings stage', () => {
    expect(parseRoute('#plan')).toEqual({ screen: 'plan' });
    expect(parseRoute('#review')).toEqual({ screen: 'review' });
    expect(parseRoute('#settings')).toEqual({ screen: 'settings' });
    expect(parseRoute('#settings&stage=plan')).toEqual({ screen: 'settings', stage: 'plan' });
    expect(parseRoute('#settings&stage=review')).toEqual({ screen: 'settings', stage: 'review' });
    expect(parseRoute('#settings&stage=during')).toEqual({ screen: 'settings', stage: 'during' });
    expect(parseRoute('#settings&stage=nope')).toEqual({ screen: 'settings' });
    expect(parseRoute('#ledger').screen).toBe('ledger');
    expect(parseRoute('').screen).toBe('home');
  });
});
