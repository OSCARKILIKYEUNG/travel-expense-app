import { useEffect, useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import '../../i18n';
import {
  JournalIcon,
  PlaneIcon,
  SuitcaseIcon,
} from '../../journal/art/core.jsx';
import {
  TodayRing,
  WashBlob,
  WashiLabel,
} from '../../journal/art/decor.jsx';
import { formatAccountingAmount } from '../../utils/currency';
import { expenseDateKey } from '../../utils/date';
import { REF_CATEGORIES } from './mockRefTrip';
import { Icon } from './parts';
import { groupLedger } from './refLogic';
import {
  assigneeSplit,
  categorySplit,
  chartsMode,
  dailyStacks,
  paymentSplit,
  remainingPerDay,
  settleUp,
  todayVsAverage,
  topExpenses,
} from './refCharts';
import RepaymentForm from './RepaymentForm';
import {
  buildSettlementRow,
  hasUnknownParticipant,
  resolveTripAccountingCurrency,
  resolveTripForeignCurrency,
  resolveTripRefRate,
} from './refRepayment';
import { resolveToday } from './refRules';
import { buildSettlementBoard, isJointPayer, settlementBreakdown } from './refShares';

const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function shortDayLabel(iso, t) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return t('notebook.charts.undated');
  const [y, m, d] = iso.split('-').map(Number);
  const wKey = WEEKDAY_KEYS[new Date(y, m - 1, d).getDay()];
  return `${m}/${d} ${t(`notebook.home.weekdays.${wKey}`)}`;
}

function shareMonthDay(dateKey) {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return '';
  const month = Number(dateKey.slice(5, 7));
  const day = Number(dateKey.slice(8, 10));
  if (!month || !day) return '';
  return `${month}/${day}`;
}

export const CATEGORY_DONUT_FILL = {
  飲食: 'rgb(var(--c-coral) / 0.72)',
  交通: 'rgb(var(--c-route) / 0.72)',
  購物: 'rgb(var(--c-sakura) / 0.78)',
  住宿: 'rgb(var(--c-mustard) / 0.78)',
  娛樂: 'rgb(var(--c-sage) / 0.76)',
  其他: 'rgb(var(--c-ink-muted) / 0.62)',
};

const CATEGORY_BAR_WASH = {
  飲食: 'bg-coral/70',
  交通: 'bg-route/70',
  購物: 'bg-sakura/75',
  住宿: 'bg-mustard/75',
  娛樂: 'bg-sage/75',
  其他: 'bg-ink-muted/65',
};

const CATEGORY_WASH_TONE = {
  飲食: 'wheat',
  交通: 'sky',
  購物: 'berry',
  住宿: 'wheat',
  娛樂: 'leaf',
  其他: 'leaf',
};

const CATEGORY_WASH_SHAPE = {
  飲食: 1,
  交通: 2,
  購物: 3,
  住宿: 1,
  娛樂: 2,
  其他: 3,
};

function formatNetAmount(net, code) {
  const abs = Math.round(Math.abs(Number(net) || 0));
  const formatted = formatAccountingAmount(abs, code);
  if (abs === 0) return formatted;
  return net > 0 ? `+${formatted}` : `−${formatted}`;
}

const DONUT_VIEWBOX_WIDTH = 320;
const DONUT_VIEWBOX_HEIGHT = 180;
const DONUT_CX = 160;
const DONUT_CY = 90;
const DONUT_OUTER_RADIUS = 60;
const DONUT_INNER_RADIUS = 46;
const DONUT_VIEWBOX_PAD_X = 6;

function polarToCartesian(cx, cy, r, angleRad) {
  return {
    x: Number((cx + r * Math.cos(angleRad)).toFixed(2)),
    y: Number((cy + r * Math.sin(angleRad)).toFixed(2)),
  };
}

export function estimateSvgTextWidth(text, { fontSize = 12, letterSpacing = 0 } = {}) {
  const str = String(text || '');
  if (!str) return 0;
  let width = 0;
  for (const ch of str) {
    if (/[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch)) {
      width += fontSize * 1.02;
    } else if (ch === ' ') {
      width += fontSize * 0.34;
    } else if (/[iIlj1!|.,:'/\-]/.test(ch)) {
      width += fontSize * 0.42;
    } else if (/[mwMW&%@QOGD]/.test(ch)) {
      width += fontSize * 0.78;
    } else if (/[A-Z0-9]/.test(ch)) {
      width += fontSize * 0.65;
    } else {
      width += fontSize * 0.58;
    }
  }
  if (str.length > 1 && letterSpacing) {
    width += (str.length - 1) * letterSpacing;
  }
  return Number(width.toFixed(2));
}

function computeHorizontalPlacement(item, labelY) {
  const { side, p1, p2, isCompact } = item;
  const dy = Math.abs(labelY - DONUT_CY);
  const ringClearance = DONUT_OUTER_RADIUS + (isCompact ? 3 : 4.5);
  const ringSpanAtY =
    dy < ringClearance
      ? Math.sqrt(ringClearance * ringClearance - dy * dy)
      : 16;
  const shelfGap = isCompact ? 4 : 7.5;
  const minFromCenter = Math.max(ringSpanAtY + shelfGap, 22);
  const elbowStep = isCompact ? 3.5 : 5.5;
  const textGap = isCompact ? 2.5 : 3;

  if (side === 'right') {
    const minElbowX = DONUT_CX + ringSpanAtY + 1.5;
    const naturalElbowX =
      Math.abs(labelY - p2.y) <= 2.5
        ? Math.max(p2.x, minElbowX)
        : Math.max(p1.x + 2, minElbowX);
    const naturalEndX = Math.min(
      DONUT_VIEWBOX_WIDTH - 64,
      Math.max(naturalElbowX + elbowStep, DONUT_CX + minFromCenter),
    );
    const naturalLabelX = naturalEndX + textGap;
    const minAllowedLabelX = Math.max(p1.x + 4, DONUT_CX + ringSpanAtY + 3);
    const availableAtNatural = DONUT_VIEWBOX_WIDTH - DONUT_VIEWBOX_PAD_X - naturalLabelX;
    return {
      naturalElbowX,
      naturalEndX,
      naturalLabelX,
      minAllowedLabelX,
      availableAtNatural,
      textGap,
    };
  }

  const maxElbowX = DONUT_CX - ringSpanAtY - 1.5;
  const naturalElbowX =
    Math.abs(labelY - p2.y) <= 2.5
      ? Math.min(p2.x, maxElbowX)
      : Math.min(p1.x - 2, maxElbowX);
  const naturalEndX = Math.max(
    64,
    Math.min(naturalElbowX - elbowStep, DONUT_CX - minFromCenter),
  );
  const naturalLabelX = naturalEndX - textGap;
  const maxAllowedLabelX = Math.min(p1.x - 4, DONUT_CX - ringSpanAtY - 3);
  const availableAtNatural = naturalLabelX - DONUT_VIEWBOX_PAD_X;
  return {
    naturalElbowX,
    naturalEndX,
    naturalLabelX,
    maxAllowedLabelX,
    availableAtNatural,
    textGap,
  };
}

function layoutSideLabels(items) {
  if (items.length === 0) return [];
  const sorted = [...items].sort((a, b) => a.rawY - b.rawY);
  const n = sorted.length;

  const minYs = sorted.map((it) => (it.multiline ? 16 : 14));
  const maxYs = sorted.map((it) =>
    it.multiline ? DONUT_VIEWBOX_HEIGHT - 16 : DONUT_VIEWBOX_HEIGHT - 14,
  );
  const topHalves = sorted.map((it) => (it.multiline ? 15 : 11));
  const bottomHalves = sorted.map((it) => (it.multiline ? 15 : 11));

  const rawGaps = [];
  let totalReqSpan = 0;
  for (let i = 1; i < n; i += 1) {
    const gap = bottomHalves[i - 1] + topHalves[i];
    rawGaps.push(gap);
    totalReqSpan += gap;
  }

  const availableSpan = Math.max(1, maxYs[n - 1] - minYs[0]);
  const scale = totalReqSpan > availableSpan ? availableSpan / totalReqSpan : 1;
  const gaps = rawGaps.map((g) => g * scale);

  const ys = sorted.map((item, idx) =>
    Math.min(maxYs[idx], Math.max(minYs[idx], item.rawY)),
  );

  for (let i = 1; i < n; i += 1) {
    if (ys[i] < ys[i - 1] + gaps[i - 1]) {
      ys[i] = ys[i - 1] + gaps[i - 1];
    }
  }

  if (ys[n - 1] > maxYs[n - 1]) {
    ys[n - 1] = maxYs[n - 1];
  }
  for (let i = n - 2; i >= 0; i -= 1) {
    if (ys[i] > ys[i + 1] - gaps[i]) {
      ys[i] = ys[i + 1] - gaps[i];
    }
  }

  if (ys[0] < minYs[0]) {
    ys[0] = minYs[0];
    for (let i = 1; i < n; i += 1) {
      if (ys[i] < ys[i - 1] + gaps[i - 1]) {
        ys[i] = ys[i - 1] + gaps[i - 1];
      }
    }
  }

  return sorted.map((item, idx) => ({
    ...item,
    labelY: Number(ys[idx].toFixed(2)),
  }));
}

function layoutAndWrapSide(sideItems) {
  if (sideItems.length === 0) return [];
  const withInitialWrap = sideItems.map((item) => {
    const { availableAtNatural } = computeHorizontalPlacement(item, item.rawY);
    const multiline =
      item.singleLineWidth > availableAtNatural - 4 || item.singleLineWidth > 95;
    return { ...item, multiline };
  });

  let laidOut = layoutSideLabels(withInitialWrap);

  let changed = false;
  const rechecked = laidOut.map((item) => {
    if (item.multiline) return item;
    const { availableAtNatural } = computeHorizontalPlacement(item, item.labelY);
    if (item.singleLineWidth > availableAtNatural - 4) {
      changed = true;
      return { ...item, multiline: true };
    }
    return item;
  });

  if (changed) {
    laidOut = layoutSideLabels(rechecked);
  }
  return laidOut;
}

export function buildCategoryDonutModel(cats, total, displayCategory = (c) => c) {
  let currentAngle = -Math.PI / 2;
  const segments = (cats || []).map((row) => {
    const fraction = total > 0 ? row.total / total : 0;
    const span = fraction * Math.PI * 2;
    const startAngle = currentAngle;
    const endAngle = currentAngle + span;
    currentAngle = endAngle;
    return {
      ...row,
      fraction,
      startAngle,
      endAngle,
      d: buildAnnularSectorPath(
        DONUT_CX,
        DONUT_CY,
        DONUT_OUTER_RADIUS,
        DONUT_INNER_RADIUS,
        startAngle,
        endAngle,
      ),
      fill: CATEGORY_DONUT_FILL[row.cat] || CATEGORY_DONUT_FILL.其他,
    };
  });

  const meaningful = segments.filter((seg) => seg.pct >= 3 && seg.fraction >= 0.025);
  const rawCallouts = meaningful.map((seg) => {
    const isSingleFull = segments.length === 1 || seg.fraction >= 0.999;
    const anchorAngle = isSingleFull
      ? -Math.PI / 6
      : seg.startAngle + (seg.endAngle - seg.startAngle) / 2;
    const cosA = Math.cos(anchorAngle);
    const side = cosA >= -1e-6 ? 'right' : 'left';
    const categoryName = displayCategory(seg.cat);
    const pctText = `${seg.pct}%`;
    const labelText = `${categoryName} ${pctText}`;
    const isCompact = labelText.length >= 12 || categoryName.length >= 9;
    const letterSpacingNum = categoryName.length >= 11 ? -0.35 : isCompact ? -0.25 : 0;
    const letterSpacing = letterSpacingNum ? String(letterSpacingNum) : undefined;
    const singleLineWidth = estimateSvgTextWidth(labelText, {
      fontSize: 12,
      letterSpacing: letterSpacingNum,
    });
    const nameWidth = estimateSvgTextWidth(categoryName, {
      fontSize: 12,
      letterSpacing: letterSpacingNum,
    });
    const pctWidth = estimateSvgTextWidth(pctText, { fontSize: 12, letterSpacing: 0 });
    const twoLineWidth = Number(Math.max(nameWidth, pctWidth).toFixed(2));
    const radialOffset = isCompact ? 4.5 : 7;
    const p1 = polarToCartesian(DONUT_CX, DONUT_CY, DONUT_OUTER_RADIUS + 0.8, anchorAngle);
    const p2 = polarToCartesian(DONUT_CX, DONUT_CY, DONUT_OUTER_RADIUS + radialOffset, anchorAngle);
    let rawY = p2.y;
    if (twoLineWidth > 82 && Math.abs(rawY - DONUT_CY) < 16) {
      rawY = rawY <= DONUT_CY ? DONUT_CY - 16 : DONUT_CY + 16;
    }
    return {
      cat: seg.cat,
      pct: seg.pct,
      pctText,
      fill: seg.fill,
      categoryName,
      labelText,
      isCompact,
      letterSpacing,
      singleLineWidth,
      twoLineWidth,
      anchorAngle,
      side,
      p1,
      p2,
      rawY,
    };
  });

  const rightLaidOut = layoutAndWrapSide(rawCallouts.filter((c) => c.side === 'right'));
  const leftLaidOut = layoutAndWrapSide(rawCallouts.filter((c) => c.side === 'left'));

  const finalizeCallout = (item) => {
    const {
      side,
      p1,
      labelY,
      multiline,
      singleLineWidth,
      twoLineWidth,
      categoryName,
      pctText,
      labelText,
    } = item;
    const estimatedWidth = multiline ? twoLineWidth : singleLineWidth;
    const horiz = computeHorizontalPlacement(item, labelY);

    let elbowX = horiz.naturalElbowX;
    let endX = horiz.naturalEndX;
    let labelX = horiz.naturalLabelX;

    if (side === 'right') {
      const maxLabelX = DONUT_VIEWBOX_WIDTH - DONUT_VIEWBOX_PAD_X - estimatedWidth;
      if (labelX > maxLabelX) {
        labelX = Math.max(horiz.minAllowedLabelX, maxLabelX);
        endX = labelX - horiz.textGap;
        elbowX = Math.max(p1.x + 1.2, Math.min(elbowX, endX - 2));
      }
    } else {
      const minLabelX = DONUT_VIEWBOX_PAD_X + estimatedWidth;
      if (labelX < minLabelX) {
        labelX = Math.min(horiz.maxAllowedLabelX, minLabelX);
        endX = labelX + horiz.textGap;
        elbowX = Math.min(p1.x - 1.2, Math.max(elbowX, endX + 2));
      }
    }

    labelX = Number(labelX.toFixed(2));
    const elbow = { x: Number(elbowX.toFixed(2)), y: labelY };
    const end = { x: Number(endX.toFixed(2)), y: labelY };
    const line1Y = Number((multiline ? labelY - 2 : labelY + 4).toFixed(2));
    const line2Y = multiline ? Number((labelY + 11).toFixed(2)) : null;
    const textLeft = Number(
      (side === 'right' ? labelX : labelX - estimatedWidth).toFixed(2),
    );
    const textRight = Number(
      (side === 'right' ? labelX + estimatedWidth : labelX).toFixed(2),
    );
    const textTop = Number((multiline ? labelY - 11.5 : labelY - 6.5).toFixed(2));
    const textBottom = Number((multiline ? labelY + 11.5 : labelY + 6.5).toFixed(2));

    return {
      ...item,
      elbow,
      end,
      leaderPoints: `${p1.x},${p1.y} ${elbow.x},${elbow.y} ${end.x},${end.y}`,
      labelX,
      line1Y,
      line2Y,
      textBaselineY: line1Y,
      textAnchor: side === 'right' ? 'start' : 'end',
      estimatedWidth,
      textLeft,
      textRight,
      textTop,
      textBottom,
      lines: multiline ? [categoryName, pctText] : [labelText],
    };
  };

  const callouts = [...rightLaidOut, ...leftLaidOut].map(finalizeCallout);
  return { segments, callouts };
}

function buildAnnularSectorPath(cx, cy, rOuter, rInner, startAngle, endAngle) {
  const span = endAngle - startAngle;
  if (span <= 0) return '';
  if (span >= Math.PI * 2 - 1e-4) {
    const midAngle = startAngle + Math.PI;
    const o1 = polarToCartesian(cx, cy, rOuter, startAngle);
    const o2 = polarToCartesian(cx, cy, rOuter, midAngle);
    const i1 = polarToCartesian(cx, cy, rInner, startAngle);
    const i2 = polarToCartesian(cx, cy, rInner, midAngle);
    return [
      `M ${o1.x} ${o1.y}`,
      `A ${rOuter} ${rOuter} 0 1 1 ${o2.x} ${o2.y}`,
      `A ${rOuter} ${rOuter} 0 1 1 ${o1.x} ${o1.y}`,
      'Z',
      `M ${i1.x} ${i1.y}`,
      `A ${rInner} ${rInner} 0 1 0 ${i2.x} ${i2.y}`,
      `A ${rInner} ${rInner} 0 1 0 ${i1.x} ${i1.y}`,
      'Z',
    ].join(' ');
  }
  const largeArc = span > Math.PI ? 1 : 0;
  const oStart = polarToCartesian(cx, cy, rOuter, startAngle);
  const oEnd = polarToCartesian(cx, cy, rOuter, endAngle);
  const iEnd = polarToCartesian(cx, cy, rInner, endAngle);
  const iStart = polarToCartesian(cx, cy, rInner, startAngle);
  return [
    `M ${oStart.x} ${oStart.y}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${oEnd.x} ${oEnd.y}`,
    `L ${iEnd.x} ${iEnd.y}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${iStart.x} ${iStart.y}`,
    'Z',
  ].join(' ');
}

function SummaryRouteProgress({ rem }) {
  const barPct = Math.min(100, Math.max(0, Number(rem?.pct) || 0));
  return (
    <div className="relative ml-[3.5px] mr-3 h-5">
      <svg
        aria-hidden="true"
        focusable="false"
        fill="none"
        className="block h-5 w-full overflow-visible"
      >
        {barPct > 0 && (
          <line
            x1="0%"
            y1="14"
            x2={`${barPct}%`}
            y2="14"
            stroke={rem.over ? 'rgb(var(--c-wash-berry) / 0.45)' : 'rgb(var(--c-wash-sky))'}
            strokeWidth="6"
            strokeLinecap="round"
          />
        )}
        {barPct < 100 && (
          <line
            x1={`${barPct}%`}
            y1="14"
            x2="100%"
            y2="14"
            stroke="rgb(var(--c-route))"
            strokeWidth="2"
            strokeDasharray="0 6"
            strokeLinecap="round"
          />
        )}
        {barPct > 0 && (
          <line
            x1="0%"
            y1="14"
            x2={`${barPct}%`}
            y2="14"
            stroke={rem.over ? 'rgb(var(--c-stamp))' : 'rgb(var(--c-route))'}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        )}
        <circle cx="0%" cy="14" r="3.5" fill="rgb(var(--c-route))" />
        <svg x="100%" y="0" className="overflow-visible">
          <line
            x1="0"
            y1="3"
            x2="0"
            y2="17"
            stroke="rgb(var(--c-ink))"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
          <path
            d="M0 3 L12 7 L0 11 Z"
            fill="rgb(var(--c-stamp) / 0.8)"
            stroke="rgb(var(--c-ink))"
            strokeWidth="1"
            strokeLinejoin="round"
          />
          <circle cx="0" cy="17" r="2" fill="rgb(var(--c-route))" />
        </svg>
        <circle
          cx={`${barPct}%`}
          cy="14"
          r="5"
          fill="rgb(var(--c-route-soft))"
          stroke="rgb(var(--c-route))"
          strokeWidth="1.35"
        />
        <circle cx={`${barPct}%`} cy="14" r="2.2" fill="rgb(var(--c-stamp))" />
      </svg>
    </div>
  );
}

/**
 * Handmade travel-journal ChartsView with grid-paper notes, WashiLabel headers,
 * dotted route budget progress, hand-hatched bars & donut, and honest empty states.
 */
function SettlementPendingRows({ rows, t, fmt, displayPerson, onPaid, onExclude }) {
  if (!rows.length) return null;
  return (
    <div data-testid="settle-pending-list" className="min-w-0 space-y-1">
      <h3 className="font-hand text-xs font-bold text-ink-muted">{t('notebook.settle.pendingTitle')}</h3>
      {rows.map((row) => {
        const isExpense = row.kind === 'expense';
        const name = isExpense
          ? (row.title || t('common.unnamedStore'))
          : t('notebook.settle.unlinkedCredit');
        const dateLabel = isExpense
          ? (shareMonthDay(row.dateKey) || t('notebook.settle.undated'))
          : shareMonthDay(row.dateKey);
        const direction = t('notebook.settle.owesDirection', {
          from: displayPerson(row.debtor),
          to: displayPerson(row.creditor),
        });
        const payerLabel = isJointPayer(row.payer)
          ? t('notebook.ledger.jointPayer')
          : displayPerson(row.payer);
        const payerHint = isExpense
          ? t('notebook.settle.expenseShareMetaNoDate', { payer: payerLabel })
          : '';
        const shareHint = isExpense
          ? t('notebook.settle.shareOfBill', {
              share: fmt(row.amountHKD),
              bill: fmt(row.expense?.hkdAmount ?? row.billHKD ?? row.amountHKD),
            })
          : '';
        const meta = [dateLabel, direction, payerHint, shareHint].filter(Boolean).join(' · ');
        return (
          <div
            key={row.key || row.rowId}
            data-testid={`settle-pending-row-${row.rowId}`}
            className="flex min-w-0 flex-col gap-1 overflow-hidden rounded-sm border border-ink-soft/40 bg-paper px-2.5 py-1.5"
          >
            <div className="flex min-w-0 items-start justify-between gap-2">
              <p className="min-w-0 flex-1 break-words text-sm font-bold leading-snug text-ink">{name}</p>
              <span className="shrink-0 whitespace-nowrap pt-0.5 font-display text-sm font-bold tabular-nums text-ink">
                {fmt(row.amountHKD)}
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              {meta ? (
                <p className="min-w-0 break-words text-xs leading-snug text-ink-muted">{meta}</p>
              ) : null}
              {isExpense ? (
                <div className="flex justify-end gap-1">
                  <button
                    type="button"
                    data-testid={`settle-pending-paid-${row.rowId}`}
                    onClick={() => onPaid(row)}
                    className="inline-flex h-11 min-h-11 min-w-11 items-center justify-center rounded-sm border border-route/40 bg-route-soft/70 px-2 font-hand text-xs font-bold text-route focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
                  >
                    {t('notebook.settle.paidShort')}
                  </button>
                  <button
                    type="button"
                    data-testid={`settle-pending-exclude-${row.rowId}`}
                    onClick={() => onExclude(row.expenseId)}
                    className="inline-flex h-11 min-h-11 min-w-11 items-center justify-center rounded-sm border border-ink-soft/45 bg-paper px-2 font-hand text-xs font-bold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
                  >
                    {t('notebook.settle.excludeShort')}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function SettlementHandled({ rows, open, onToggle, t, fmt, onRestore }) {
  if (!rows.length) return null;
  return (
    <div className="min-w-0">
      <button
        type="button"
        data-testid="settle-handled-toggle"
        aria-expanded={open}
        aria-controls="settle-handled-list"
        onClick={onToggle}
        className="flex min-h-11 w-full min-w-0 items-center justify-between gap-2 rounded-sm border border-dashed border-ink-soft/50 bg-paper px-3 py-2 text-left font-hand text-sm font-bold text-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
      >
        <span className="min-w-0 break-words">{t('notebook.settle.handledToggle', { count: rows.length })}</span>
        <span aria-hidden="true" className="shrink-0">{open ? '▾' : '▸'}</span>
      </button>
      {open ? (
        <div id="settle-handled-list" data-testid="settle-handled-list" className="mt-1.5 min-w-0 space-y-1.5">
          {rows.map((row) => {
            const name = row.title || t('common.unnamedStore');
            if (row.kind === 'excluded') {
              return (
                <div
                  key={row.key}
                  className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-sm border border-ink-soft/30 bg-paper/80 px-3 py-2"
                >
                  <p className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 break-words text-sm text-ink">
                    <span>{name}</span>
                    <span
                      data-testid={`settle-excluded-badge-${row.expenseId || row.key}`}
                      className="inline-flex shrink-0 rounded-sm border border-ink-soft/40 bg-paper px-1.5 py-0.5 font-hand text-xs text-ink-muted"
                    >
                      {t('notebook.settle.excludedTag')}
                    </span>
                  </p>
                  {row.expenseId ? (
                    <button
                      type="button"
                      data-testid={`settle-restore-${row.expenseId}`}
                      onClick={() => onRestore(row.expenseId)}
                      className="inline-flex h-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-sm border border-ink-soft/45 bg-paper px-2.5 font-hand text-xs font-bold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
                    >
                      {t('notebook.settle.restoreSplit')}
                    </button>
                  ) : null}
                </div>
              );
            }
            if (row.kind === 'joint-zero') {
              return (
                <p
                  key={row.key}
                  className="min-w-0 break-words rounded-sm border border-ink-soft/30 bg-paper/80 px-3 py-2 text-sm text-ink-muted"
                >
                  {t('notebook.settle.jointNoSettle', { name })}
                </p>
              );
            }
            return (
              <p
                key={row.key}
                className="min-w-0 break-words rounded-sm border border-ink-soft/30 bg-paper/80 px-3 py-2 text-sm text-ink"
              >
                <span className="mr-1 text-route" aria-hidden="true">✓</span>
                {t('notebook.settle.handledSettled', { name, amount: fmt(row.amountHKD) })}
              </p>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function SettlementCard({
  settlement,
  board,
  participantsCount,
  displayPerson,
  fmt,
  t,
  onMarkAll,
  onPaid,
  onExclude,
  onRestore,
  onOpenPerson,
}) {
  const [handledOpen, setHandledOpen] = useState(false);
  const transfers = settlement.transfers || [];
  const pending = board?.pending || [];
  const handled = board?.handled || [];
  const excludedCount = handled.filter((row) => row.kind === 'excluded').length;
  const repaidCount = handled.filter((row) => row.kind === 'settled' || row.kind === 'covered').length;
  const allExcludedOnly = transfers.length === 0 && pending.length === 0 && excludedCount > 0 && repaidCount === 0;
  return (
    <section
      data-testid="settle-card"
      data-section="settle"
      className="jr-taped-card jr-grid relative min-w-0 space-y-2 overflow-x-hidden p-3.5 lg:order-3"
    >
      <WashiLabel tilt={-1}>{t('notebook.charts.settleTitle')}</WashiLabel>
      <div
        data-testid="settle-banner"
        className="min-w-0 rounded-sm border border-route/40 bg-route-soft/60 px-3 py-2"
      >
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            {transfers.length === 0 ? (
              <p data-testid="settle-all-clear" className="break-words font-hand text-sm font-bold text-route">
                {allExcludedOnly
                  ? t('notebook.settle.allExcluded', { count: excludedCount })
                  : t('notebook.settle.allClear')}
              </p>
            ) : (
              transfers.map((tr) => (
                <p
                  key={`${tr.from}-${tr.to}`}
                  className="min-w-0 break-words font-display text-sm font-bold tabular-nums text-route"
                >
                  {t('notebook.charts.transferLine', {
                    from: displayPerson(tr.from),
                    to: displayPerson(tr.to),
                    amount: fmt(tr.amount),
                  })}
                </p>
              ))
            )}
          </div>
          {transfers.length > 0 && participantsCount >= 2 ? (
            <button
              type="button"
              data-testid="settle-mark-repaid"
              onClick={onMarkAll}
              className="jr-btn-navy inline-flex h-11 min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-sm px-3 font-hand text-xs font-bold text-paper transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
            >
              {t('notebook.settle.markAllRepaid')}
            </button>
          ) : null}
        </div>
        {excludedCount > 0 && (
          <p data-testid="settle-excluded-note" className="mt-1 break-words text-xs text-ink-muted">
            {t('notebook.settle.excludedCountNote', { count: excludedCount })}
          </p>
        )}
        {pending.length > 0 && (
          <p data-testid="settle-share-note" className="mt-1 break-words text-xs text-ink-muted">
            {t('notebook.settle.pendingShareNote')}
          </p>
        )}
      </div>

      <SettlementPendingRows
        rows={pending}
        t={t}
        fmt={fmt}
        displayPerson={displayPerson}
        onPaid={onPaid}
        onExclude={onExclude}
      />
      {board?.reconciled === false ? (
        <p data-testid="settle-rounding-note" className="min-w-0 break-words text-xs text-ink-muted">
          {t('notebook.settle.roundingNote')}
        </p>
      ) : null}
      <SettlementHandled
        rows={handled}
        open={handledOpen}
        onToggle={() => setHandledOpen((open) => !open)}
        t={t}
        fmt={fmt}
        onRestore={onRestore}
      />

      {settlement.rows.length > 0 ? (
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 pt-0.5">
          <span className="font-hand text-xs text-ink-muted">{t('notebook.settle.personLinks')}</span>
          {settlement.rows.map((row) => (
            <button
              key={row.person}
              type="button"
              data-testid={`settle-person-${row.person}`}
              aria-haspopup="dialog"
              onClick={() => onOpenPerson(row.person)}
              className="inline-flex h-11 min-h-11 min-w-11 items-center justify-center rounded-sm border border-ink-soft/40 bg-paper px-2.5 font-hand text-sm font-bold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
            >
              {displayPerson(row.person)}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export default function ChartsView({
  trip,
  today,
  onOpenDay,
  onOpenLedger,
  settlementActions,
  onSetExcludeFromSplit,
}) {
  const { t } = useTranslation();
  const rawHatchId = useId();
  const donutHatchId = `jr-donut-hatch-${rawHatchId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [chartTab, setChartTab] = useState('overview');
  const [settlePerson, setSettlePerson] = useState(null);
  const [editingSettlement, setEditingSettlement] = useState(null);
  const expenses = useMemo(() => trip?.expenses || [], [trip?.expenses]);
  const settlements = useMemo(() => trip?.settlements || [], [trip?.settlements]);
  const people = useMemo(() => trip?.settings?.people || ['共同'], [trip?.settings?.people]);
  const participants = useMemo(() => people.filter((p) => p && p !== '共同'), [people]);
  const budget = trip?.settings?.budget ?? null;
  const accountingCurrency = useMemo(() => resolveTripAccountingCurrency(trip), [trip]);
  const tripCurrency = useMemo(() => resolveTripForeignCurrency(trip), [trip]);
  const activeRate = useMemo(() => resolveTripRefRate(trip), [trip]);
  const effectiveToday = useMemo(() => today || resolveToday(''), [today]);
  const fmt = (n) => formatAccountingAmount(n, accountingCurrency);

  const mode = useMemo(() => chartsMode(trip, today), [trip, today]);
  const rem = useMemo(
    () =>
      remainingPerDay({
        budget,
        expenses,
        startDate: trip?.startDate,
        endDate: trip?.endDate,
        today,
      }),
    [budget, expenses, trip?.startDate, trip?.endDate, today],
  );
  const tva = useMemo(() => todayVsAverage(expenses, trip, today), [expenses, trip, today]);
  const pay = useMemo(() => paymentSplit(expenses), [expenses]);
  const cats = useMemo(() => categorySplit(expenses, REF_CATEGORIES), [expenses]);
  const daily = useMemo(() => dailyStacks(expenses, trip, today, REF_CATEGORIES), [expenses, trip, today]);
  const top5 = useMemo(() => topExpenses(expenses, 5), [expenses]);
  const exchangeRates = trip?.exchangeRates || null;
  const assignee = useMemo(
    () => assigneeSplit(expenses, people, exchangeRates),
    [expenses, people, exchangeRates],
  );
  const settlement = useMemo(
    () => settleUp(expenses, people, exchangeRates, settlements),
    [expenses, people, exchangeRates, settlements],
  );
  const board = useMemo(
    () => buildSettlementBoard(expenses, people, exchangeRates, settlements, settlement.rows),
    [expenses, people, exchangeRates, settlements, settlement.rows],
  );
  const breakdown = useMemo(
    () => (settlePerson ? settlementBreakdown(expenses, people, exchangeRates, settlePerson) : null),
    [expenses, people, exchangeRates, settlePerson],
  );

  useEffect(() => {
    setEditingSettlement(null);
  }, [settlePerson]);

  useEffect(() => {
    if (!settlePerson || typeof document === 'undefined') return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setSettlePerson(null);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [settlePerson]);

  const handleMarkAllRepaid = () => {
    const rows = settlement.transfers.map((tr) => buildSettlementRow(
      {
        from: tr.from,
        to: tr.to,
        amount: tr.amount,
        currency: accountingCurrency,
        date: effectiveToday,
        note: '',
      },
      {
        accountingCurrency,
        tripCurrency,
        rate: activeRate,
      },
    ));
    if (rows.length === 0) return;
    if (rows.length > 1 && typeof settlementActions?.addAll === 'function') {
      settlementActions.addAll(rows);
      return;
    }
    rows.forEach((row) => settlementActions?.add?.(row));
  };

  const handleSettleOneExpense = (share) => {
    if (!share || share.kind === 'credit' || share.kind === 'adjust') return;
    const name = share.title || t('common.unnamedStore');
    const dateLabel = shareMonthDay(share.dateKey);
    const note = dateLabel
      ? t('notebook.settle.paidOffNote', { name, date: dateLabel })
      : t('notebook.settle.paidOffNoteUndated', { name });
    const row = buildSettlementRow(
      {
        from: share.debtor,
        to: share.creditor,
        amount: share.amountHKD,
        currency: accountingCurrency,
        date: effectiveToday,
        note,
        expenseId: share.expenseId,
      },
      {
        accountingCurrency,
        tripCurrency,
        rate: activeRate,
      },
    );
    settlementActions?.add?.(row);
  };

  const handleExcludeFromSplit = (expenseId) => {
    if (!expenseId) return;
    onSetExcludeFromSplit?.(expenseId, true);
  };

  const handleRestoreSplit = (expenseId) => {
    if (!expenseId) return;
    onSetExcludeFromSplit?.(expenseId, false);
  };

  const total = useMemo(() => expenses.reduce((s, e) => s + Number(e?.hkdAmount || 0), 0), [expenses]);
  const byDayDated = useMemo(() => groupLedger(expenses).filter((g) => g.iso), [expenses]);
  const dayCount = byDayDated.length || 1;
  const summaryAvg = Math.round(total / dayCount);
  const displayPerson = (name) => (name === '共同' ? t('expenseCard.shared') : name);
  const displayCategory = (cat) => t(`categories.${cat}`, { defaultValue: cat });
  const hasExpenses = expenses.length > 0;

  const primarySummaryLabel =
    mode === 'review' ? t('notebook.charts.totalSpend') : t('notebook.charts.spentToday');
  const primarySummaryValue = mode === 'review' ? total : tva.today;
  const secondarySummaryValue = mode === 'review' ? summaryAvg : tva.avg;

  const todaySection =
    hasExpenses || rem ? (
      <section
        key="today"
        data-section="today"
        className="jr-taped-card jr-grid relative min-w-0 space-y-2.5 p-3.5 lg:col-span-2"
      >
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <WashiLabel tone="navy" tilt={-1}>
            {t('notebook.charts.todayTitle')}
          </WashiLabel>
          <span className="font-display text-xs font-medium tabular-nums text-ink-muted">
            {t('notebook.charts.itemsCount', { count: expenses.length })} ·{' '}
            {t('notebook.charts.daysWithSpend', { count: dayCount })}
          </span>
        </div>

        <div className="jr-read-panel min-w-0 px-3.5 py-2.5">
          <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
            <div className="min-w-0">
              <p className="font-hand text-xs font-medium text-ink-muted">
                {t('notebook.charts.totalSpend')}
              </p>
              <p
                data-testid="charts-hero-total"
                className="jr-amount-hero mt-0.5 break-words font-display text-amount-hero font-bold leading-none tracking-tight tabular-nums text-ink"
              >
                {fmt(total)}
              </p>
            </div>
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-dashed border-ink-soft/25 pt-2 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
              <div className="min-w-0">
                <p className="font-hand text-meta font-medium text-ink-muted">
                  {t('notebook.charts.spentToday')}
                </p>
                <p className="mt-0.5 break-words font-display text-sm font-bold tabular-nums text-ink-soft">
                  {fmt(tva.today)}
                </p>
              </div>
              <div className="min-w-0">
                <p className="font-hand text-meta font-medium text-ink-muted">
                  {t('notebook.charts.tripDailyAvg')}
                </p>
                <p className="mt-0.5 break-words font-display text-sm font-bold tabular-nums text-ink-soft">
                  {fmt(secondarySummaryValue)}
                </p>
              </div>
            </div>
          </div>
        </div>

        {rem && (
          <div className="min-w-0 space-y-1.5 border-t border-dashed border-ink-soft/30 pt-2">
            <SummaryRouteProgress rem={rem} />
            <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 font-display text-xs tabular-nums">
              <span className={`min-w-0 break-words font-semibold ${rem.over ? 'text-stamp' : 'text-route'}`}>
                {rem.over
                  ? t('notebook.charts.overBudget', { amount: fmt(Math.abs(rem.left)) })
                  : mode === 'before'
                    ? t('notebook.charts.allowanceBefore', { amount: fmt(rem.perDay) })
                    : mode === 'review'
                      ? t('notebook.charts.reviewBudgetUsed', {
                          budget: fmt(rem.budget),
                          pct: rem.pct,
                        })
                      : rem.lastDay
                        ? t('notebook.charts.allowanceLastDay', { amount: fmt(rem.perDay) })
                        : t('notebook.charts.allowanceRemaining', { amount: fmt(rem.perDay) })}
              </span>
              <span className="min-w-0 break-words font-medium text-ink-muted">
                {t('notebook.charts.budgetProgress', {
                  spent: fmt(rem.spent),
                  budget: fmt(rem.budget),
                  pct: rem.pct,
                })}
              </span>
            </div>
          </div>
        )}
      </section>
    ) : null;

  const cashPct = pay.total > 0 ? Math.round((pay.cash.total / pay.total) * 100) : 0;
  const cardPct = pay.total > 0 ? Math.round((pay.card.total / pay.total) * 100) : 0;

  const paymentSection = (
    <section
      key="payment"
      data-section="payment"
      className="jr-taped-card jr-grid relative min-w-0 space-y-2 p-3.5"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <WashiLabel tilt={-1}>{t('notebook.charts.cashVsCard')}</WashiLabel>
        <span className="text-meta font-medium text-ink-muted">
          {t('notebook.charts.tapToFilterLedger')}
        </span>
      </div>

      <div className="jr-read-panel space-y-2 p-2.5">
        <div className="flex h-2.5 overflow-hidden rounded-sm border border-ink/50 bg-paper-shade/75">
          {pay.cash.total > 0 && (
            <div
              className="jr-hatch h-full border-r border-ink/50 bg-mustard/75 transition-all last:border-r-0"
              style={{ width: `${Math.max(6, cashPct)}%` }}
            />
          )}
          {pay.card.total > 0 && (
            <div
              className="jr-hatch h-full bg-route/70 transition-all"
              style={{ width: `${Math.max(6, cardPct)}%` }}
            />
          )}
        </div>

        <div className="grid min-w-0 grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="chart-pay-cash"
            onClick={() => onOpenLedger?.({ payment: 'cash' })}
            className="flex min-h-11 min-w-0 items-center justify-between gap-1.5 rounded-sm border border-ink-soft/35 bg-paper px-2.5 py-1.5 text-left transition-colors hover:bg-paper-shade/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
          >
            <span className="inline-flex min-w-0 items-center gap-1.5 font-hand text-xs font-bold text-ink">
              <span
                aria-hidden="true"
                className="jr-hatch h-2.5 w-2.5 shrink-0 rounded-sm border border-ink/60 bg-mustard/75"
              />
              <span className="truncate">{t('notebook.charts.cash')}</span>
            </span>
            <span className="shrink-0 whitespace-nowrap font-display text-xs font-bold tabular-nums text-ink">
              {fmt(pay.cash.total)} · {cashPct}%
            </span>
          </button>

          <button
            type="button"
            data-testid="chart-pay-card"
            onClick={() => onOpenLedger?.({ payment: 'card' })}
            className="flex min-h-11 min-w-0 items-center justify-between gap-1.5 rounded-sm border border-ink-soft/35 bg-paper px-2.5 py-1.5 text-left transition-colors hover:bg-paper-shade/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
          >
            <span className="inline-flex min-w-0 items-center gap-1.5 font-hand text-xs font-bold text-ink">
              <span
                aria-hidden="true"
                className="jr-hatch h-2.5 w-2.5 shrink-0 rounded-sm border border-ink/60 bg-route/70"
              />
              <span className="truncate">{t('notebook.charts.card')}</span>
            </span>
            <span className="shrink-0 whitespace-nowrap font-display text-xs font-bold tabular-nums text-ink">
              {fmt(pay.card.total)} · {cardPct}%
            </span>
          </button>
        </div>
      </div>
    </section>
  );

  // SVG Donut geometry (annular sectors with wash fills + hatch pattern + thin ink outline + callouts)
  const { segments: donutSegments, callouts: donutCallouts } = buildCategoryDonutModel(
    cats,
    total,
    displayCategory,
  );
  const formattedTotal = fmt(total);
  const totalSpaceIdx = formattedTotal.indexOf(' ');
  const totalCodePart = totalSpaceIdx > 0 ? formattedTotal.slice(0, totalSpaceIdx) : '';
  const totalNumberPart =
    totalSpaceIdx > 0 ? formattedTotal.slice(totalSpaceIdx + 1) : formattedTotal;
  const centerLabelText = t('notebook.charts.totalSpend');

  const categorySection = (
    <section
      key="category"
      data-section="category"
      className="jr-taped-card jr-grid relative min-w-0 space-y-2.5 p-3.5"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <WashiLabel tilt={-1}>{t('notebook.charts.categoryTitle')}</WashiLabel>
        <span className="font-display text-meta font-medium tabular-nums text-ink-muted">
          {t('notebook.charts.itemsCount', { count: expenses.length })}
        </span>
      </div>

      <div className="flex flex-col items-center gap-3">
        <div className="relative flex w-full max-w-[340px] shrink-0 items-center justify-center">
          <svg
            viewBox={`0 0 ${DONUT_VIEWBOX_WIDTH} ${DONUT_VIEWBOX_HEIGHT}`}
            className="h-auto w-full max-w-[340px] shrink-0"
            role="img"
            aria-label={t('notebook.charts.categoryDonutAria')}
          >
            <defs>
              <pattern
                id={donutHatchId}
                width="6"
                height="6"
                patternTransform="rotate(-45)"
                patternUnits="userSpaceOnUse"
              >
                <line
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="6"
                  stroke="rgb(var(--c-ink) / 0.14)"
                  strokeWidth="1.2"
                />
              </pattern>
            </defs>

            {donutSegments.map((seg) => (
              <g
                key={seg.cat}
                data-testid={`chart-donut-slice-${seg.cat}`}
                className="cursor-pointer transition-opacity hover:opacity-85"
                onClick={() => onOpenLedger?.({ category: seg.cat })}
              >
                <path
                  d={seg.d}
                  fill={seg.fill}
                  fillRule="evenodd"
                  stroke="rgb(var(--c-ink) / 0.65)"
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                />
                <path
                  d={seg.d}
                  fill={`url(#${donutHatchId})`}
                  fillRule="evenodd"
                  pointerEvents="none"
                />
              </g>
            ))}

            {donutCallouts.map((call) => (
              <g
                key={`callout-${call.cat}`}
                data-testid={`chart-donut-label-${call.cat}`}
                className="cursor-pointer"
                onClick={() => onOpenLedger?.({ category: call.cat })}
              >
                <polyline
                  data-testid={`chart-donut-leader-${call.cat}`}
                  points={call.leaderPoints}
                  fill="none"
                  stroke="rgb(var(--c-ink) / 0.55)"
                  strokeWidth="1.15"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle
                  cx={call.p1.x}
                  cy={call.p1.y}
                  r="1.6"
                  fill="rgb(var(--c-ink) / 0.65)"
                />
                <text
                  x={call.labelX}
                  y={call.textBaselineY}
                  textAnchor={call.textAnchor}
                  fontSize="12"
                  letterSpacing={call.letterSpacing}
                  data-multiline={call.multiline ? 'true' : 'false'}
                  className="fill-current font-hand font-bold text-ink"
                >
                  {call.multiline ? (
                    <>
                      <tspan
                        data-testid={`chart-donut-label-name-${call.cat}`}
                        x={call.labelX}
                        y={call.line1Y}
                      >
                        {call.side === 'right' ? `${call.categoryName} ` : call.categoryName}
                      </tspan>
                      <tspan
                        data-testid={`chart-donut-label-pct-${call.cat}`}
                        x={call.labelX}
                        y={call.line2Y}
                        letterSpacing="0"
                        className="font-display font-bold tabular-nums text-ink-soft"
                      >
                        {call.side === 'right' ? `${call.pct}%` : ` ${call.pct}%`}
                      </tspan>
                    </>
                  ) : (
                    <>
                      {call.categoryName}{' '}
                      <tspan
                        data-testid={`chart-donut-label-pct-${call.cat}`}
                        letterSpacing="0"
                        className="font-display font-bold tabular-nums text-ink-soft"
                      >
                        {call.pct}%
                      </tspan>
                    </>
                  )}
                </text>
              </g>
            ))}

            <text
              data-testid="chart-donut-center-label"
              x={DONUT_CX}
              y={DONUT_CY - 11}
              textAnchor="middle"
              fontSize="12"
              letterSpacing={centerLabelText.length > 6 ? '-0.2' : undefined}
              className="fill-current font-hand font-medium text-ink-muted"
            >
              {centerLabelText}
            </text>
            <text
              data-testid="chart-donut-center-total"
              x={DONUT_CX}
              y={DONUT_CY + 3}
              textAnchor="middle"
              fontSize="12"
              className="fill-current font-display font-bold tabular-nums text-ink"
            >
              {totalCodePart ? (
                <>
                  <tspan x={DONUT_CX} y={DONUT_CY + 3} fontSize="12" className="fill-current text-ink-soft">
                    {totalCodePart}
                  </tspan>{' '}
                  <tspan
                    x={DONUT_CX}
                    y={DONUT_CY + 17}
                    fontSize={totalNumberPart.length > 9 ? '12' : '13'}
                  >
                    {totalNumberPart}
                  </tspan>
                </>
              ) : (
                <tspan x={DONUT_CX} y={DONUT_CY + 9} fontSize="12">
                  {formattedTotal}
                </tspan>
              )}
            </text>
          </svg>
        </div>

        <div className="w-full min-w-0 space-y-1.5">
          {cats.map((row) => {
            const washTone = CATEGORY_WASH_TONE[row.cat] || 'leaf';
            const washShape = CATEGORY_WASH_SHAPE[row.cat] || 1;
            const swatchFill = CATEGORY_DONUT_FILL[row.cat] || CATEGORY_DONUT_FILL.其他;
            return (
              <button
                key={row.cat}
                type="button"
                data-testid={`chart-cat-${row.cat}`}
                onClick={() => onOpenLedger?.({ category: row.cat })}
                className="flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-sm border border-ink-soft/35 bg-paper px-3 py-1.5 text-left transition-colors hover:bg-paper-shade/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
              >
                <span
                  aria-hidden="true"
                  data-testid={`chart-cat-swatch-${row.cat}`}
                  data-fill={swatchFill}
                  className="jr-hatch h-3 w-3 shrink-0 rounded-full border border-ink/65"
                  style={{
                    backgroundColor: swatchFill,
                    borderColor: 'rgb(var(--c-ink) / 0.65)',
                  }}
                />
                <WashBlob tone={washTone} shape={washShape} className="h-7 w-7 shrink-0">
                  <JournalIcon name={row.cat} className="h-3.5 w-3.5 text-ink" />
                </WashBlob>
                <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                  <span className="min-w-0 break-words font-hand text-sm font-bold text-ink">
                    {displayCategory(row.cat)} · {t('notebook.charts.itemsCount', { count: row.count })}
                  </span>
                  <span className="font-display text-sm font-bold tabular-nums text-ink">
                    {fmt(row.total)} · {row.pct}%
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );

  const avgPct = daily.max > 0 ? Math.min(100, Math.max(0, Math.round((daily.avg / daily.max) * 100))) : 0;

  const dailySection = (
    <section
      key="daily"
      data-section="daily"
      className="jr-taped-card jr-grid relative min-w-0 space-y-2 p-3.5 lg:order-1"
    >
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
        <WashiLabel tilt={-1}>{t('notebook.charts.dailyTitle')}</WashiLabel>
        {daily.rows.length > 0 && (
          <p className="font-display text-sm font-bold tabular-nums text-ink-soft">
            <span className="font-hand text-meta font-medium text-ink-muted">
              {t('notebook.charts.dailyAvg')}{' '}
            </span>
            {fmt(daily.avg)}
          </p>
        )}
      </div>

      {daily.rows.length > 0 && (
        <div data-testid="charts-daily-legend" className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
          {REF_CATEGORIES.map((cat) => (
            <span key={cat} className="inline-flex items-center gap-1 font-hand text-xs text-ink-muted">
              <span className={`inline-block h-2.5 w-2.5 rounded-sm ${CATEGORY_BAR_WASH[cat] || CATEGORY_BAR_WASH.其他}`} />
              {displayCategory(cat)}
            </span>
          ))}
        </div>
      )}

      {daily.rows.length === 0 ? (
        <div
          data-testid="charts-daily-empty"
          className="space-y-2 rounded-sm border border-dashed border-ink-soft/45 bg-paper/85 px-3 py-4 text-center"
        >
          <WashBlob tone="sky" shape={2} className="h-11 w-11">
            <PlaneIcon className="h-5 w-5 text-route" />
          </WashBlob>
          <div>
            <p className="mt-1 font-hand text-sm font-bold text-ink">
              {t('notebook.charts.dailyNotStarted')}
            </p>
            <p className="mt-0.5 text-xs text-ink-muted">
              {t('notebook.empty.chartsPreTripHint')}
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {daily.rows.map((row) => {
            const barPct =
              daily.max > 0 ? Math.max(row.total > 0 ? 6 : 0, Math.round((row.total / daily.max) * 100)) : 0;
            return (
              <button
                key={row.iso}
                type="button"
                data-testid={`chart-bar-${row.iso}`}
                onClick={() => onOpenDay?.(row.iso)}
                className={`flex min-h-11 w-full min-w-0 flex-col justify-center gap-1.5 rounded-sm border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route ${
                  row.isToday
                    ? 'border-tape-navy bg-route-soft/45 ring-1 ring-tape-navy'
                    : 'border-ink-soft/40 bg-paper hover:bg-paper-shade/60'
                }`}
              >
                <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <span className="inline-flex min-w-0 flex-wrap items-center gap-1.5 text-xs font-bold text-ink">
                    {row.isToday && <TodayRing className="h-4 w-4 shrink-0" />}
                    <span>{shortDayLabel(row.iso, t)}</span>
                    {row.isToday && (
                      <span className="rounded-sm border border-ink-soft bg-tape-navy px-1.5 py-0.5 font-hand text-xs font-bold leading-none text-paper">
                        {t('notebook.charts.todayBadge')}
                      </span>
                    )}
                  </span>
                  <span className="font-display text-sm font-bold tabular-nums text-route">
                    {fmt(row.total)}
                  </span>
                </div>

                <div className="relative h-3.5 w-full rounded-sm border border-ink/60 bg-paper-shade/75">
                  {barPct > 0 && (
                    <div
                      className="flex h-full overflow-hidden rounded-sm"
                      style={{ width: `${barPct}%` }}
                    >
                      {row.segments.map((seg) => {
                        const segTone = CATEGORY_BAR_WASH[seg.cat] || CATEGORY_BAR_WASH.其他;
                        const segPct = row.total > 0 ? (seg.total / row.total) * 100 : 0;
                        return (
                          <span
                            key={seg.cat}
                            className={`jr-hatch h-full border-r border-ink/50 last:border-r-0 ${segTone}`}
                            style={{ width: `${segPct}%` }}
                          />
                        );
                      })}
                    </div>
                  )}
                  {daily.avg > 0 && daily.max > 0 && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -bottom-1 -top-1 w-0 border-l border-dashed border-ink-soft"
                      style={{ left: `${avgPct}%` }}
                    />
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );

  const top5Section = (
    <section
      key="top5"
      data-section="top5"
      className="jr-taped-card jr-grid relative min-w-0 space-y-2 p-3.5"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <WashiLabel tilt={-1}>{t('notebook.charts.top5Title')}</WashiLabel>
        <span className="font-display text-meta font-medium tabular-nums text-ink-muted">
          {t('notebook.charts.itemsCount', { count: top5.length })}
        </span>
      </div>

      <div className="jr-read-panel divide-y divide-ink-soft/20 overflow-hidden">
        {top5.map((e, idx) => {
          const washTone = CATEGORY_WASH_TONE[e.category] || 'leaf';
          const washShape = CATEGORY_WASH_SHAPE[e.category] || 1;
          return (
            <button
              key={e.id}
              type="button"
              data-testid={`chart-top-${e.id}`}
              onClick={() => onOpenLedger?.({ focus: e.id })}
              className="flex min-h-11 w-full min-w-0 items-center justify-between gap-2.5 bg-paper/90 px-3 py-2 text-left transition-colors hover:bg-paper-shade/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-route"
            >
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-ink-soft/35 bg-paper-shade font-display text-xs font-bold tabular-nums text-ink-soft">
                {idx + 1}
              </span>
              <WashBlob tone={washTone} shape={washShape} className="h-7 w-7 shrink-0">
                <JournalIcon name={e.category} className="h-3.5 w-3.5 text-ink" />
              </WashBlob>
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 break-words text-sm font-bold leading-snug text-ink">
                  {e.store}
                </p>
                <p className="mt-0.5 text-meta text-ink-muted">
                  {e.date ? shortDayLabel(expenseDateKey(e.date), t) : t('notebook.charts.undated')}
                  {' · '}
                  {displayCategory(e.category)}
                </p>
              </div>
              <span className="shrink-0 whitespace-nowrap font-display text-sm font-bold tabular-nums text-ink">
                {fmt(e.hkdAmount)}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );

  const assigneeSection = (
    <section
      key="assignee"
      data-section="assignee"
      className="jr-taped-card jr-grid relative min-w-0 space-y-2 p-3.5 lg:order-4"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <WashiLabel tilt={-1}>{t('notebook.charts.assigneeTitle')}</WashiLabel>
        <span className="text-meta text-ink-muted">
          {t('notebook.charts.tapToViewLedger')}
        </span>
      </div>

      <div className="space-y-1.5">
        {assignee.rows.map((row) => {
          const pIdx = participants.indexOf(row.person);
          const fillTone =
            row.person === '共同'
              ? 'bg-route/70'
              : pIdx === 0
                ? 'bg-coral/70'
                : pIdx === 1
                  ? 'bg-mustard/75'
                  : 'bg-sage/75';
          const isZero = row.total === 0;
          const barPct = row.total > 0 ? Math.min(100, Math.max(4, Math.abs(row.pct))) : 0;
          return (
            <button
              key={row.person}
              type="button"
              data-testid={`chart-assignee-${row.person}`}
              onClick={() => onOpenLedger?.({ person: row.person })}
              className={`min-h-11 w-full min-w-0 rounded-sm border px-3 text-left transition-colors hover:bg-paper-shade/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route ${
                isZero
                  ? 'flex items-center justify-between border-dashed border-ink-soft/30 bg-paper/70 py-1.5 opacity-85'
                  : 'space-y-1.5 border-ink-soft/35 bg-paper py-2'
              }`}
            >
              <div className="flex w-full min-w-0 flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                <span className="min-w-0 break-words font-hand text-xs font-bold text-ink">
                  {displayPerson(row.person)}
                  <span className="ml-1.5 font-display text-meta font-normal tabular-nums text-ink-muted">
                    ({t('notebook.charts.itemsCount', { count: row.count })})
                  </span>
                </span>
                <span
                  className={`font-display text-sm tabular-nums ${
                    isZero ? 'font-medium text-ink-muted' : 'font-bold text-ink'
                  }`}
                >
                  {fmt(row.total)} · {row.pct}%
                </span>
              </div>
              {!isZero && (
                <div className="h-2 overflow-hidden rounded-sm border border-ink/50 bg-paper-shade/75">
                  <div
                    className={`jr-hatch h-full transition-all ${fillTone}`}
                    style={{ width: `${barPct}%` }}
                  />
                </div>
              )}
            </button>
          );
        })}
      </div>

      {assignee.shares.length > 0 && (
        <p data-testid="chart-assignee-shares" className="min-w-0 break-words font-display text-xs tabular-nums text-ink-muted">
          {t('notebook.charts.sharesLine', {
            shares: assignee.shares.map((s) => `${displayPerson(s.person)} ${fmt(s.share)}`).join(' · '),
          })}
        </p>
      )}
    </section>
  );

  const settleSection = (
    <SettlementCard
      key="settle"
      settlement={settlement}
      board={board}
      participantsCount={participants.length}
      displayPerson={displayPerson}
      fmt={fmt}
      t={t}
      onMarkAll={handleMarkAllRepaid}
      onPaid={handleSettleOneExpense}
      onExclude={handleExcludeFromSplit}
      onRestore={handleRestoreSplit}
      onOpenPerson={setSettlePerson}
    />
  );


  const emptySection = (
    <section
      key="empty"
      data-testid="charts-empty"
      className="jr-taped-card jr-grid relative flex min-w-0 flex-col items-center justify-center space-y-2.5 px-4 py-8 text-center lg:col-span-2"
    >
      <WashBlob tone="sky" shape={1} className="h-12 w-12">
        <SuitcaseIcon className="h-6 w-6 text-route" />
      </WashBlob>
      <div className="space-y-1">
        <p className="font-hand text-base font-bold text-ink">
          {t('notebook.empty.chartsEmptyTitle')}
        </p>
        <p className="text-xs text-ink-muted">
          {t('notebook.empty.chartsEmptyHint')}
        </p>
      </div>
    </section>
  );

  const personSettleRow = useMemo(() => {
    if (!breakdown) return null;
    return (
      settlement.rows.find((r) => r.person === breakdown.person) || {
        person: breakdown.person,
        paid: breakdown.paidTotal,
        owed: breakdown.owedTotal,
        repaid: 0,
        received: 0,
        net: breakdown.net,
        remaining: breakdown.net,
      }
    );
  }, [breakdown, settlement.rows]);

  const sheetSettlements = useMemo(() => {
    if (!breakdown) return [];
    return settlements.filter(
      (s) =>
        s &&
        (s.from === breakdown.person ||
          s.to === breakdown.person ||
          hasUnknownParticipant(s, participants)),
    );
  }, [breakdown, settlements, participants]);

  const suggestedTransfer = useMemo(() => {
    if (!breakdown) return null;
    return (
      settlement.transfers.find(
        (tr) => tr.from === breakdown.person || tr.to === breakdown.person,
      ) ||
      settlement.transfers[0] ||
      null
    );
  }, [breakdown, settlement.transfers]);

  const settleSheetNode = breakdown ? (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center overflow-x-hidden bg-ink/40 backdrop-blur-sm sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settle-sheet-title"
      data-testid="settle-sheet"
      onClick={(e) => {
        if (e.target === e.currentTarget) setSettlePerson(null);
      }}
    >
      <div className="max-h-[85vh] w-full max-w-lg min-w-0 space-y-4 overflow-y-auto overflow-x-hidden rounded-t-card border border-ink-soft/60 bg-paper p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] shadow-xl sm:rounded-sm">
        <div className="flex min-w-0 items-center justify-between gap-2 border-b border-dashed border-ink-soft/35 pb-2.5">
          <h2 id="settle-sheet-title" className="min-w-0 flex-1 break-words font-hand text-lg font-bold text-ink">
            {t('notebook.settle.sheetTitle', { name: displayPerson(breakdown.person) })}
          </h2>
          <button
            type="button"
            aria-label={t('notebook.settle.close')}
            onClick={() => setSettlePerson(null)}
            className="inline-flex h-11 w-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-sm border border-ink-soft/40 bg-paper text-ink-soft hover:bg-paper-shade focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
          >
            {Icon.x('h-4 w-4')}
          </button>
        </div>

        <div
          data-testid="settle-sheet-formula"
          className="min-w-0 space-y-1.5 rounded-sm border border-ink-soft/45 bg-paper px-3 py-2.5"
        >
          <div className="flex min-w-0 items-baseline justify-between gap-2">
            <span className="font-hand text-sm font-bold text-ink">{t('notebook.settle.formulaPaid')}</span>
            <span data-testid="settle-sheet-paid-total" className="shrink-0 whitespace-nowrap font-display text-sm font-bold tabular-nums text-ink">
              {fmt(breakdown.paidTotal)}
            </span>
          </div>
          <div className="flex min-w-0 items-baseline justify-between gap-2">
            <span className="font-hand text-sm font-bold text-ink">{t('notebook.settle.formulaOwed')}</span>
            <span data-testid="settle-sheet-owed-total" className="shrink-0 whitespace-nowrap font-display text-sm font-bold tabular-nums text-ink">
              {fmt(breakdown.owedTotal)}
            </span>
          </div>
          {(personSettleRow?.repaid || 0) > 0.5 ? (
            <div data-testid="settle-sheet-repaid" className="flex min-w-0 items-baseline justify-between gap-2">
              <span className="font-hand text-sm font-bold text-ink">{t('notebook.settle.formulaRepaid')}</span>
              <span className="shrink-0 whitespace-nowrap font-display text-sm font-bold tabular-nums text-route">
                {fmt(personSettleRow.repaid)}
              </span>
            </div>
          ) : null}
          {(personSettleRow?.received || 0) > 0.5 ? (
            <div data-testid="settle-sheet-received" className="flex min-w-0 items-baseline justify-between gap-2">
              <span className="font-hand text-sm font-bold text-ink">{t('notebook.settle.formulaReceived')}</span>
              <span className="shrink-0 whitespace-nowrap font-display text-sm font-bold tabular-nums text-stamp">
                {fmt(personSettleRow.received)}
              </span>
            </div>
          ) : null}
          <p className="min-w-0 break-words text-xs text-ink-muted">{t('notebook.settle.formulaEquation')}</p>
          <div className="flex min-w-0 items-baseline justify-between gap-2 border-t border-dashed border-ink-soft/40 pt-1.5">
            <span className="font-hand text-sm font-bold text-ink">{t('notebook.settle.formulaResult')}</span>
            <span
              data-testid="settle-sheet-balance"
              className={`shrink-0 whitespace-nowrap font-display text-base font-bold tabular-nums ${
                (personSettleRow?.net ?? breakdown.net) > 0.5
                  ? 'text-route'
                  : (personSettleRow?.net ?? breakdown.net) < -0.5
                    ? 'text-stamp'
                    : 'text-ink-muted'
              }`}
            >
              {formatNetAmount(personSettleRow?.net ?? breakdown.net, accountingCurrency)}
            </span>
          </div>
          <p data-testid="settle-sheet-exclude-note" className="min-w-0 break-words text-xs text-ink-muted">
            {t('notebook.settle.excludeNote')}
          </p>
        </div>

        {/* Paid section */}
        <div className="space-y-2">
          <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
            <h3 className="min-w-0 flex-1 break-words font-hand text-xs font-bold text-ink-muted">
              {t('notebook.settle.paidTitle', { name: displayPerson(breakdown.person) })}
            </h3>
            <span className="shrink-0 whitespace-nowrap font-display text-sm font-bold tabular-nums text-ink">
              {fmt(breakdown.paidTotal)}
            </span>
          </div>

          {breakdown.paidLines.length === 0 ? (
            <p className="rounded-sm border border-ink-soft/40 bg-paper px-3 py-2 text-xs text-ink-muted">
              {t('notebook.settle.noPaid')}
            </p>
          ) : (
            <div className="space-y-1.5">
              {breakdown.paidLines.map((line) => (
                <div
                  key={line.id}
                  className="min-w-0 space-y-1 rounded-sm border border-ink-soft/40 bg-paper px-3 py-2"
                >
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 flex-1 break-words text-sm font-bold text-ink">
                      {line.title || t('common.unnamedStore')}
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-xs text-ink-muted">
                      {line.date ? shortDayLabel(expenseDateKey(line.date), t) : t('notebook.settle.undated')}
                    </span>
                    <span className="shrink-0 whitespace-nowrap font-display text-sm font-bold tabular-nums text-route">
                      {fmt(line.hkd)}
                    </span>
                  </div>
                  {line.jointPayer ? (
                    <p className="min-w-0 break-words text-xs text-ink-muted" data-testid="settle-joint-payer-tag">
                      {t('notebook.settle.jointPayerTag', { n: line.share })}
                    </p>
                  ) : line.blankPayer ? (
                    <p className="min-w-0 break-words text-xs text-ink-muted">
                      {t('notebook.settle.blankPayerTag', { name: displayPerson(breakdown.person) })}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Owed section */}
        <div className="space-y-2">
          <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
            <h3 className="min-w-0 flex-1 break-words font-hand text-xs font-bold text-ink-muted">
              {t('notebook.settle.owedTitle')}
            </h3>
            <span className="shrink-0 whitespace-nowrap font-display text-sm font-bold tabular-nums text-ink">
              {fmt(breakdown.owedTotal)}
            </span>
          </div>

          {breakdown.owedLines.length === 0 ? (
            <p className="rounded-sm border border-ink-soft/40 bg-paper px-3 py-2 text-xs text-ink-muted">
              {t('notebook.settle.noOwed')}
            </p>
          ) : (
            <div className="space-y-1.5">
              {breakdown.owedLines.map((line) => {
                const subParts = [];
                if (line.own > 0) {
                  subParts.push(t('notebook.settle.ownPart', { amount: fmt(line.own) }));
                }
                if (line.sharedPart > 0) {
                  subParts.push(
                    t('notebook.settle.sharedPart', {
                      amount: fmt(line.sharedPart),
                      n: line.sharedCount,
                    }),
                  );
                }
                return (
                  <div
                    key={line.id}
                    className="flex min-w-0 flex-wrap items-start justify-between gap-2 rounded-sm border border-ink-soft/40 bg-paper px-3 py-2"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="min-w-0 break-words text-sm font-bold text-ink">
                        {line.title || t('common.unnamedStore')}
                      </p>
                      {subParts.length > 0 && (
                        <p className="min-w-0 break-words font-display text-xs tabular-nums text-ink-muted">
                          {subParts.join(' · ')}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 whitespace-nowrap font-display text-sm font-bold tabular-nums text-ink">
                      {fmt(line.total)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Repayments section */}
        <div data-testid="settle-sheet-repayments" className="min-w-0 space-y-2.5">
          <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
            <h3 className="min-w-0 flex-1 break-words font-hand text-xs font-bold text-ink-muted">
              {t('notebook.settle.repaymentSection')}
            </h3>
            {personSettleRow && (
              <span
                data-testid="settle-sheet-status"
                className={`shrink-0 whitespace-nowrap font-display text-sm font-bold tabular-nums ${
                  personSettleRow.remaining > 0.5
                    ? 'text-route'
                    : personSettleRow.remaining < -0.5
                      ? 'text-stamp'
                      : 'text-route'
                }`}
              >
                {Math.abs(personSettleRow.remaining) < 0.5
                  ? t('notebook.settle.settled')
                  : personSettleRow.remaining < 0
                    ? t('notebook.settle.stillOwes', {
                        amount: fmt(Math.abs(personSettleRow.remaining)),
                      })
                    : t('notebook.settle.toReceive', {
                        amount: fmt(personSettleRow.remaining),
                      })}
              </span>
            )}
          </div>

          {sheetSettlements.length === 0 ? (
            <p className="rounded-sm border border-ink-soft/40 bg-paper px-3 py-2 text-xs text-ink-muted">
              {t('notebook.settle.emptyRepayments')}
            </p>
          ) : (
            <div className="space-y-1.5">
              {sheetSettlements.map((s) => {
                const unknown = hasUnknownParticipant(s, participants);
                const isRepaidByPerson = s.from === breakdown.person;
                const isReceivedByPerson = s.to === breakdown.person;
                const dirLabel = isRepaidByPerson
                  ? t('notebook.settle.repaid')
                  : isReceivedByPerson
                    ? t('notebook.settle.received')
                    : t('notebook.settle.ledgerRepaymentTag');
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setEditingSettlement(s)}
                    className="flex min-h-11 w-full min-w-0 flex-wrap items-center justify-between gap-2 rounded-sm border border-dashed border-route/50 bg-paper px-3 py-2 text-left transition-colors hover:bg-paper-shade/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span aria-hidden="true" className="shrink-0 font-bold text-route">
                          ⇄
                        </span>
                        <span className="shrink-0 rounded-sm bg-route-soft px-1.5 py-0.5 font-hand text-xs font-bold text-route">
                          {dirLabel}
                        </span>
                        <span className="min-w-0 break-words text-sm font-bold text-ink">
                          {t('notebook.settle.repaidTo', {
                            from: displayPerson(s.from),
                            to: displayPerson(s.to),
                          })}
                        </span>
                        {unknown && (
                          <span
                            data-testid="settle-unknown-member"
                            className="shrink-0 rounded-sm border border-stamp/45 bg-paper px-1.5 py-0.5 font-hand text-xs font-bold text-stamp"
                          >
                            {t('notebook.settle.unknownMember')}
                          </span>
                        )}
                      </div>
                      {(s.date || s.note) && (
                        <p className="min-w-0 break-words text-xs text-ink-muted">
                          {[
                            s.date ? shortDayLabel(expenseDateKey(s.date), t) : '',
                            s.note || '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 whitespace-nowrap font-display text-sm font-bold tabular-nums text-route">
                      {fmt(s.hkdAmount)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {(participants.length >= 2 || editingSettlement) && (
            <RepaymentForm
              participants={participants}
              initial={
                editingSettlement || {
                  from: suggestedTransfer?.from || breakdown.person || participants[0] || '',
                  to:
                    suggestedTransfer?.to ||
                    participants.find(
                      (p) => p !== (suggestedTransfer?.from || breakdown.person),
                    ) ||
                    participants[0] ||
                    '',
                  amount: suggestedTransfer?.amount ? String(suggestedTransfer.amount) : '',
                  currency: accountingCurrency,
                  date: effectiveToday,
                  note: '',
                }
              }
              accountingCurrency={accountingCurrency}
              tripCurrency={tripCurrency}
              rate={activeRate}
              oweAmount={editingSettlement ? 0 : suggestedTransfer?.amount || 0}
              transfers={editingSettlement ? null : settlement.transfers}
              today={effectiveToday}
              onSave={(row) => {
                if (editingSettlement?.id) {
                  settlementActions?.update?.(editingSettlement.id, row);
                  setEditingSettlement(null);
                } else {
                  settlementActions?.add?.(row);
                }
              }}
              onDelete={
                editingSettlement
                  ? () => {
                      settlementActions?.remove?.(editingSettlement);
                      setEditingSettlement(null);
                    }
                  : undefined
              }
              onCancel={editingSettlement ? () => setEditingSettlement(null) : undefined}
            />
          )}
        </div>

        {/* View in ledger link button */}
        <button
          type="button"
          data-testid="settle-sheet-ledger"
          onClick={() => {
            const targetPayer = breakdown.person;
            setSettlePerson(null);
            onOpenLedger?.({ payer: targetPayer });
          }}
          className="jr-btn-navy inline-flex min-h-11 min-w-11 w-full items-center justify-center whitespace-nowrap rounded-sm px-4 py-2.5 font-hand text-sm font-bold text-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
        >
          {t('notebook.settle.viewInLedger')}
        </button>
      </div>
    </div>
  ) : null;

  const chartsTitle = t('notebook.charts.title');
  const chartsTitleScript = t('notebook.charts.titleScript');
  const showChartsTitleScript = Boolean(chartsTitleScript) && chartsTitleScript !== chartsTitle;

  return (
    <div
      data-testid="page-charts"
      className="w-full max-w-full min-w-0 overflow-x-hidden space-y-3 px-4 pb-6 pt-3.5 lg:mx-auto lg:max-w-6xl"
    >
      <div className="relative flex min-w-0 items-center justify-between gap-2">
        <div className="min-w-0">
          {showChartsTitleScript && (
            <p className="font-hand text-xs font-bold tracking-wider text-ink-soft">
              {chartsTitleScript}
            </p>
          )}
          <h1 className="font-hand text-2xl font-bold tracking-wider text-ink">{chartsTitle}</h1>
        </div>
      </div>

      <div className="jr-chart-tabs" role="group" aria-label={chartsTitle}>
        {[
          ['overview', 'tabOverview'],
          ['analysis', 'tabAnalysis'],
          ['settlement', 'settleTitle'],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            data-testid={`charts-tab-${id}`}
            aria-pressed={chartTab === id}
            aria-controls={`charts-panel-${id}`}
            className="min-h-11 min-w-0 rounded-md px-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-route"
            onClick={() => setChartTab(id)}
          >
            {t(`notebook.charts.${label}`)}
          </button>
        ))}
      </div>

      <div id="charts-panel-overview" hidden={chartTab !== 'overview'} className="min-w-0 space-y-3.5">
        {todaySection}
        {!hasExpenses && chartTab === 'overview' && emptySection}
        {hasExpenses && dailySection}
      </div>
      <div id="charts-panel-analysis" hidden={chartTab !== 'analysis'} className="min-w-0 space-y-3.5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
        {hasExpenses ? (
          <>
            <div className="min-w-0 space-y-3.5">
              {categorySection}
              {paymentSection}
            </div>
            <div className="min-w-0 space-y-3.5">
              {assigneeSection}
              {top5Section}
            </div>
          </>
        ) : chartTab === 'analysis' ? emptySection : null}
      </div>
      <div id="charts-panel-settlement" hidden={chartTab !== 'settlement'} className="min-w-0 space-y-3.5">
        {hasExpenses ? settleSection : chartTab === 'settlement' ? emptySection : null}
      </div>

      {settleSheetNode &&
        (typeof document !== 'undefined' ? createPortal(settleSheetNode, document.body) : settleSheetNode)}
    </div>
  );
}
