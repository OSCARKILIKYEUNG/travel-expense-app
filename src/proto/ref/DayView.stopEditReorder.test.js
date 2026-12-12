// @vitest-environment jsdom
import { createElement, useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import DayView from './DayView';

const ISO = '2026-11-15';
const HOLD_MS = 450;
const ROW_STRIDE = 52;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

beforeEach(async () => {
  await i18n.changeLanguage('zh-TW');
});

function baseTrip(day) {
  return {
    id: 'trip-stop-edit',
    name: '大阪',
    startDate: '2026-11-01',
    endDate: '2026-11-30',
    settings: { people: ['共同'], rate: 0.05, budget: 1000 },
    expenses: [],
    days: { [ISO]: day },
  };
}

function EditorHarness({ initialDay, sink, startEditing = true }) {
  const [day, setDay] = useState(initialDay);
  sink.day = day;
  return createElement(DayView, {
    trip: baseTrip(day),
    iso: ISO,
    pane: 'itinerary',
    editing: startEditing,
    onPane: () => {},
    onEditToggle: () => {},
    onBack: () => {},
    onDay: () => {},
    onUpdateDay: (iso, patch) => {
      sink.calls.push({ iso, patch });
      setDay((prev) => {
        const next = { ...prev, ...patch };
        sink.day = next;
        return next;
      });
    },
    onScan: () => {},
    onAdd: () => {},
    onEditExpense: () => {},
    onDeleteExpense: () => {},
  });
}

function renderDay(initialDay, { editing = true, sink = { calls: [], day: initialDay } } = {}) {
  const view = render(createElement(EditorHarness, { initialDay, sink, startEditing: editing }));
  return { sink, ...view };
}

function rowIds() {
  return [...document.querySelectorAll('[data-stop-row]')].map((node) => node.getAttribute('data-stop-row'));
}

function titleOrder() {
  return [...document.querySelectorAll('[data-testid^="stop-title-"]')]
    .filter((node) => !node.getAttribute('data-testid').includes('input'))
    .map((node) => node.textContent);
}

function itineraryCalls(sink) {
  return sink.calls.filter((call) => Object.prototype.hasOwnProperty.call(call.patch, 'itinerary'));
}

function dispatchPointer(target, type, { x = 16, y = 0, pointerId = 1 } = {}) {
  const view = target.ownerDocument.defaultView;
  const event = new view.Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    clientX: { value: x },
    clientY: { value: y },
    pointerId: { value: pointerId },
    button: { value: 0 },
    buttons: { value: type === 'pointerdown' || type === 'pointermove' ? 1 : 0 },
    pointerType: { value: 'touch' },
    isPrimary: { value: true },
  });
  act(() => {
    target.dispatchEvent(event);
  });
}

function timeChip(id) {
  return document.querySelector(`[data-testid="stop-time-${id}"]`);
}

function timeEditor(title) {
  return document.querySelector(`input[aria-label="${title} 時間"]`);
}

function osakaDay(extra = {}) {
  return {
    title: '大阪',
    note: '道頓',
    sticker: null,
    journal: '',
    itinerary: [
      { id: 'a', time: '18:00', title: '心齋橋', done: false },
      { id: 'b', time: '09:00', title: '道頓堀', done: false },
      { id: 'c', time: '12:00', title: '通天閣', done: false },
    ],
    ...extra,
  };
}

describe('stop rename', () => {
  it('renames a stop twice, by Enter and by blur, and trims the saved name', () => {
    const { sink } = renderDay({
      title: '大阪',
      note: '',
      sticker: null,
      journal: '',
      itinerary: [
        { id: 'a', time: '', title: '心齋橋', done: false },
        { id: 'b', time: '', title: '通天閣', done: false },
      ],
    });

    fireEvent.click(screen.getByRole('button', { name: '修改站名 心齋橋' }));
    const first = screen.getByRole('textbox', { name: '站名 心齋橋' });
    fireEvent.change(first, { target: { value: '美國村' } });
    fireEvent.keyDown(first, { key: 'Enter' });

    expect(screen.getByRole('button', { name: '修改站名 美國村' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '修改站名 通天閣' })).toBeTruthy();
    expect(itineraryCalls(sink).at(-1).patch.itinerary.map((stop) => stop.title)).toEqual(['美國村', '通天閣']);

    fireEvent.click(screen.getByRole('button', { name: '修改站名 美國村' }));
    const second = screen.getByRole('textbox', { name: '站名 美國村' });
    fireEvent.change(second, { target: { value: '  道頓堀  ' } });
    fireEvent.blur(second);

    expect(screen.getByRole('button', { name: '修改站名 道頓堀' })).toBeTruthy();
    expect(titleOrder()).toEqual(['道頓堀', '通天閣']);
    expect(itineraryCalls(sink).at(-1).patch.itinerary.map((stop) => stop.title)).toEqual(['道頓堀', '通天閣']);
    expect(sink.calls.every((call) => call.iso === ISO)).toBe(true);
  });

  it('keeps the stop when the new name is empty or only whitespace, and Escape cancels', () => {
    const { sink } = renderDay({
      title: '大阪',
      note: '',
      sticker: null,
      journal: '',
      itinerary: [
        { id: 'a', time: '', title: '心齋橋', done: false },
        { id: 'b', time: '', title: '通天閣', done: false },
      ],
    });

    fireEvent.click(screen.getByRole('button', { name: '修改站名 心齋橋' }));
    const input = screen.getByRole('textbox', { name: '站名 心齋橋' });
    fireEvent.change(input, { target: { value: '暫名' } });
    fireEvent.keyDown(input, { key: 'Escape' });

    expect(screen.getByRole('button', { name: '修改站名 心齋橋' })).toBeTruthy();
    expect(itineraryCalls(sink)).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: '修改站名 心齋橋' }));
    const blank = screen.getByRole('textbox', { name: '站名 心齋橋' });
    fireEvent.change(blank, { target: { value: '   ' } });
    fireEvent.blur(blank);

    expect(screen.getByRole('button', { name: '修改站名 心齋橋' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '刪除 心齋橋' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '修改站名 通天閣' })).toBeTruthy();
    expect(itineraryCalls(sink)).toEqual([]);
    expect(rowIds()).toEqual(['a', 'b']);
  });

  it('does not commit a stop rename on Enter while an IME composition is open', () => {
    const { sink } = renderDay({
      title: '大阪',
      note: '',
      sticker: null,
      journal: '',
      itinerary: [{ id: 'a', time: '', title: '心齋橋', done: false }],
    });

    fireEvent.click(screen.getByRole('button', { name: '修改站名 心齋橋' }));
    const input = screen.getByRole('textbox', { name: '站名 心齋橋' });
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: '心齋橋橋' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(input.value).toBe('心齋橋橋');
    expect(itineraryCalls(sink)).toEqual([]);
    expect(screen.queryByRole('button', { name: '修改站名 心齋橋橋' })).toBeNull();

    fireEvent.compositionEnd(input);
    fireEvent.change(input, { target: { value: '美國村' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(screen.getByRole('button', { name: '修改站名 美國村' })).toBeTruthy();
    expect(itineraryCalls(sink)).toHaveLength(1);
  });
});

describe('time chip tap and press-hold', () => {
  it('still opens the time editor on a tap that ends before the hold', () => {
    vi.useFakeTimers();
    renderDay(osakaDay());
    const chip = timeChip('b');

    expect(chip.hasAttribute('data-noswipe')).toBe(true);
    expect(chip.style.touchAction).toBe('pan-y');
    expect(chip.style.webkitTouchCallout).toBe('none');
    expect(chip.style.userSelect).toBe('none');
    expect(fireEvent.contextMenu(chip)).toBe(false);

    dispatchPointer(chip, 'pointerdown', { y: 40 });
    dispatchPointer(chip, 'pointerup', { y: 40 });
    fireEvent.click(chip);

    expect(timeEditor('道頓堀')).toBeTruthy();
    expect(document.querySelector('[data-lifted="true"]')).toBeNull();
  });

  it('does not break a later tap when a hold is released without moving', () => {
    vi.useFakeTimers();
    renderDay(osakaDay());
    const chip = timeChip('b');

    dispatchPointer(chip, 'pointerdown', { y: 80 });
    act(() => {
      vi.advanceTimersByTime(HOLD_MS);
    });

    expect(document.querySelector('[data-stop-row="b"]').getAttribute('data-lifted')).toBe('true');
    expect(chip.style.touchAction).toBe('none');
    const blocked = new Event('touchmove', { bubbles: true, cancelable: true });
    document.dispatchEvent(blocked);
    expect(blocked.defaultPrevented).toBe(true);

    dispatchPointer(chip, 'pointerup', { y: 80 });

    expect(document.querySelector('[data-lifted="true"]')).toBeNull();
    expect(timeEditor('道頓堀')).toBeNull();
    const after = new Event('touchmove', { bubbles: true, cancelable: true });
    document.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);

    fireEvent.click(timeChip('b'));
    const timeInput = timeEditor('道頓堀');
    expect(timeInput).toBeTruthy();
    fireEvent.keyDown(timeInput, { key: 'Escape' });
    expect(timeEditor('道頓堀')).toBeNull();

    fireEvent.click(timeChip('b'));
    expect(timeEditor('道頓堀')).toBeTruthy();
  });

  it('cancels the hold when the pointer moves before it completes, so the page can still scroll', () => {
    vi.useFakeTimers();
    const { sink } = renderDay(osakaDay());
    const chip = timeChip('b');

    dispatchPointer(chip, 'pointerdown', { y: 40 });
    dispatchPointer(chip, 'pointermove', { y: 40 + 30 });
    act(() => {
      vi.advanceTimersByTime(HOLD_MS + 50);
    });

    expect(document.querySelector('[data-lifted="true"]')).toBeNull();
    const scroll = new Event('touchmove', { bubbles: true, cancelable: true });
    document.dispatchEvent(scroll);
    expect(scroll.defaultPrevented).toBe(false);

    dispatchPointer(chip, 'pointerup', { y: 70 });
    fireEvent.click(chip);

    expect(timeEditor('道頓堀')).toBeTruthy();
    expect(itineraryCalls(sink)).toEqual([]);
  });
});

describe('manual reorder', () => {
  it('stores the dragged order, keeps it after a reload-style re-render, and does not time-sort after a later time edit', () => {
    vi.useFakeTimers();
    const { sink } = renderDay(osakaDay());

    expect(rowIds()).toEqual(['b', 'c', 'a']);

    const chip = timeChip('b');
    dispatchPointer(chip, 'pointerdown', { y: 100 });
    act(() => {
      vi.advanceTimersByTime(HOLD_MS);
    });
    expect(document.querySelector('[data-stop-row="b"]').getAttribute('data-lifted')).toBe('true');
    expect(chip.style.touchAction).toBe('none');

    const blocked = new Event('touchmove', { bubbles: true, cancelable: true });
    document.dispatchEvent(blocked);
    expect(blocked.defaultPrevented).toBe(true);

    dispatchPointer(chip, 'pointermove', { y: 100 + ROW_STRIDE * 2 });
    dispatchPointer(chip, 'pointerup', { y: 100 + ROW_STRIDE * 2 });

    expect(rowIds()).toEqual(['c', 'a', 'b']);
    const reordered = itineraryCalls(sink).at(-1).patch;
    expect(reordered.itineraryManualOrder).toBe(true);
    expect(reordered.itinerary.map((stop) => stop.id)).toEqual(['c', 'a', 'b']);
    expect(reordered.itinerary.map((stop) => stop.time)).toEqual(['12:00', '18:00', '09:00']);

    const saved = sink.day;
    cleanup();
    vi.useRealTimers();
    const reloaded = { calls: [], day: saved };
    renderDay(saved, { sink: reloaded });
    expect(rowIds()).toEqual(['c', 'a', 'b']);

    fireEvent.click(screen.getByRole('button', { name: '修改時間 道頓堀' }));
    const timeInput = timeEditor('道頓堀');
    fireEvent.change(timeInput, { target: { value: '08:00' } });
    fireEvent.blur(timeInput);

    expect(rowIds()).toEqual(['c', 'a', 'b']);
    const timed = itineraryCalls(reloaded).at(-1).patch;
    expect(timed.itineraryManualOrder).toBe(true);
    expect(timed.itinerary.map((stop) => [stop.id, stop.time])).toEqual([
      ['c', '12:00'],
      ['a', '18:00'],
      ['b', '08:00'],
    ]);

    const afterTime = reloaded.day;
    cleanup();
    renderDay(afterTime, { editing: false, sink: { calls: [], day: afterTime } });
    expect(rowIds()).toEqual(['c', 'a', 'b']);
    expect(document.querySelector('[data-stop-row="b"]').textContent).toContain('08:00');
    expect(document.querySelector('[data-stop-row="b"]').textContent).toContain('道頓堀');
  });

  it('appends a new stop on a manual day and still time-sorts an add on a day without the flag', () => {
    const manual = renderDay({
      title: '大阪',
      note: '',
      sticker: null,
      journal: '',
      itineraryManualOrder: true,
      itinerary: [
        { id: 'late', time: '18:00', title: '道頓堀', done: false },
        { id: 'early', time: '09:00', title: '心齋橋', done: false },
      ],
    });

    const time = document.querySelector('[aria-label="時間"]');
    const place = screen.getByRole('textbox', { name: '地點或活動' });
    fireEvent.change(time, { target: { value: '07:00' } });
    fireEvent.change(place, { target: { value: '新站' } });
    fireEvent.click(screen.getByRole('button', { name: '＋加入' }));

    expect(titleOrder()).toEqual(['道頓堀', '心齋橋', '新站']);
    const added = itineraryCalls(manual.sink).at(-1).patch;
    expect(added.itineraryManualOrder).toBe(true);
    expect(added.itinerary.map((stop) => stop.time)).toEqual(['18:00', '09:00', '07:00']);

    cleanup();

    const sorted = renderDay({
      title: '大阪',
      note: '',
      sticker: null,
      journal: '',
      itinerary: [
        { id: 'late', time: '18:00', title: '晚', done: false },
        { id: 'early', time: '09:00', title: '早', done: false },
      ],
    });
    const time2 = document.querySelector('[aria-label="時間"]');
    fireEvent.change(time2, { target: { value: '12:00' } });
    fireEvent.change(screen.getByRole('textbox', { name: '地點或活動' }), { target: { value: '午' } });
    fireEvent.click(screen.getByRole('button', { name: '＋加入' }));

    expect(titleOrder()).toEqual(['早', '午', '晚']);
    const sortedPatch = itineraryCalls(sorted.sink).at(-1).patch;
    expect(sortedPatch.itineraryManualOrder).toBeUndefined();
    expect(sortedPatch.itinerary.map((stop) => stop.title)).toEqual(['早', '午', '晚']);
  });

  it('keeps the remaining manual order when a stop is deleted', () => {
    const { sink } = renderDay({
      title: '大阪',
      note: '',
      sticker: null,
      journal: '',
      itineraryManualOrder: true,
      itinerary: [
        { id: 'late', time: '18:00', title: '道頓堀', done: false },
        { id: 'early', time: '09:00', title: '心齋橋', done: false },
        { id: 'mid', time: '12:00', title: '通天閣', done: false },
      ],
    });

    fireEvent.click(screen.getByRole('button', { name: '刪除 心齋橋' }));

    expect(titleOrder()).toEqual(['道頓堀', '通天閣']);
    expect(sink.day.itineraryManualOrder).toBe(true);
    expect(sink.day.itinerary.map((stop) => stop.id)).toEqual(['late', 'mid']);

    cleanup();
    renderDay(sink.day, { editing: false, sink: { calls: [], day: sink.day } });
    expect(rowIds()).toEqual(['late', 'mid']);
  });

  it('reorders with Alt+Arrow from the time chip', () => {
    const { sink } = renderDay(osakaDay());
    const chip = timeChip('b');
    fireEvent.keyDown(chip, { key: 'ArrowDown', altKey: true });

    expect(rowIds()).toEqual(['c', 'b', 'a']);
    const patch = itineraryCalls(sink).at(-1).patch;
    expect(patch.itineraryManualOrder).toBe(true);
    expect(patch.itinerary.map((stop) => [stop.id, stop.time])).toEqual([
      ['c', '12:00'],
      ['b', '09:00'],
      ['a', '18:00'],
    ]);
  });
});
