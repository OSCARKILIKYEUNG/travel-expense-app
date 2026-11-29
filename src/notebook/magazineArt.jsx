import { useId } from 'react';
import {
  LOGIN_COVERS,
  LOGIN_COVER_CREDITS_HREF,
  findLoginCover,
} from '../components/auth/loginCovers';
import { TornEdge } from '../journal/art/decor';

export { LOGIN_COVER_CREDITS_HREF };

const COVER_BY_ID = Object.fromEntries(LOGIN_COVERS.map((c) => [c.id, c]));

export const MAGAZINE_CHAPTER_PLATES = {
  plan: {
    stage: 'plan',
    coverId: 'tokyo',
    src: COVER_BY_ID.tokyo?.src,
    width: COVER_BY_ID.tokyo?.width || 720,
    height: COVER_BY_ID.tokyo?.height || 960,
    kanji: '前',
    subKanji: '出發前',
    cityKanji: '東京',
    cityRomaji: 'TOKYO',
    objectPosition: '50% 35%',
    altKey: 'notebook.magazine.plateAlt.plan',
    defaultAlt:
      'Scenic ink illustration of Tokyo Tower and the connected low-rise streets around it',
  },
  during: {
    stage: 'during',
    coverId: 'kyoto',
    src: COVER_BY_ID.kyoto?.src,
    width: COVER_BY_ID.kyoto?.width || 720,
    height: COVER_BY_ID.kyoto?.height || 960,
    kanji: '中',
    subKanji: '旅途中',
    cityKanji: '京都',
    cityRomaji: 'KYOTO',
    objectPosition: '50% 40%',
    altKey: 'notebook.magazine.plateAlt.during',
    defaultAlt:
      'Scenic ink illustration of the sloping Yasaka-dori street and Yasaka Pagoda',
  },
  review: {
    stage: 'review',
    coverId: 'kyushu',
    src: COVER_BY_ID.kyushu?.src,
    width: COVER_BY_ID.kyushu?.width || 720,
    height: COVER_BY_ID.kyushu?.height || 960,
    kanji: '後',
    subKanji: '旅遊日記',
    cityKanji: '九州',
    cityRomaji: 'KYUSHU',
    objectPosition: '50% 45%',
    altKey: 'notebook.magazine.plateAlt.review',
    defaultAlt:
      'Scenic ink illustration of Aso grassland and volcanic hills in the Kyushu region',
  },
};

const MASTHEAD_COVER_META = {
  tokyo: {
    cityKanji: '東京',
    altKey: 'notebook.magazine.plateAlt.plan',
    objectPosition: '50% 35%',
  },
  osaka: {
    cityKanji: '大阪',
    altKey: 'notebook.magazine.plateAlt.osaka',
    objectPosition: '50% 40%',
  },
  kyoto: {
    cityKanji: '京都',
    altKey: 'notebook.magazine.plateAlt.during',
    objectPosition: '50% 40%',
  },
  kyushu: {
    cityKanji: '九州',
    altKey: 'notebook.magazine.plateAlt.review',
    objectPosition: '50% 45%',
  },
};

/**
 * Resolve optional issue masthead cover when the trip or user has a `loginCoverId`
 * (including `default-osaka.webp` when `osaka` is selected).
 * The three chapter plates stay fixed to Tokyo / Kyoto / Kyushu.
 */
export function resolveIssueMastheadCover(loginCoverId, trip) {
  const rawId =
    loginCoverId ||
    trip?.loginCoverId ||
    trip?.settings?.loginCoverId ||
    null;
  const matched = findLoginCover(rawId);
  if (!matched) return null;
  const meta = MASTHEAD_COVER_META[matched.id] || MASTHEAD_COVER_META.tokyo;
  return {
    ...matched,
    cityKanji: meta.cityKanji,
    altKey: meta.altKey,
    objectPosition: meta.objectPosition,
  };
}

/**
 * Original low-contrast geometric Seigaiha (青海波) wave pattern SVG (~7% ink).
 */
export function SeigaihaPattern({ className = 'h-full w-full' }) {
  const rawId = useId();
  const patternId = `jr-seigaiha-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 240 60"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      className={`pointer-events-none select-none ${className}`.trim()}
    >
      <defs>
        <pattern
          id={patternId}
          width="36"
          height="18"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M 0 18 A 18 18 0 0 1 36 18 M 6 18 A 12 12 0 0 1 30 18 M 12 18 A 6 6 0 0 1 24 18"
            stroke="rgb(var(--c-route) / 0.1)"
            strokeWidth="1"
            fill="none"
          />
          <path
            d="M -18 9 A 18 18 0 0 1 18 9 M -12 9 A 12 12 0 0 1 12 9 M 18 9 A 18 18 0 0 1 54 9 M 24 9 A 12 12 0 0 1 48 9"
            stroke="rgb(var(--c-ink) / 0.07)"
            strokeWidth="0.9"
            fill="none"
          />
        </pattern>
      </defs>
      <rect x="0" y="0" width="240" height="60" fill={`url(#${patternId})`} />
    </svg>
  );
}

/**
 * Japanese hanko / vermilion ink seal (`--c-stamp`) for `本期焦點` or `完旅`.
 * Keeps `.textContent` strictly equal to `children` so existing test assertions pass.
 */
export function InkSeal({
  children,
  testId,
  ariaHidden = false,
  className = '',
}) {
  return (
    <span
      data-testid={testId}
      aria-hidden={ariaHidden ? 'true' : undefined}
      className={`jr-magazine-seal select-none whitespace-nowrap font-hand text-xs font-bold tracking-wider text-stamp ${className}`.trim()}
    >
      <svg
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 64 24"
        preserveAspectRatio="none"
        fill="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        <rect
          x="2"
          y="2"
          width="60"
          height="20"
          rx="1"
          stroke="rgb(var(--c-stamp) / 0.45)"
          strokeWidth="1"
          strokeDasharray="10 2 18 2"
        />
      </svg>
      <span className="relative z-10">{children}</span>
    </span>
  );
}

/**
 * Decorative vertical Japanese/CJK wordmark (`旅`, `前`, `中`, `後`) in a paper-safe cartouche.
 */
export function VerticalWordmark({
  char,
  sublabel,
  className = '',
}) {
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none inline-flex flex-col items-center justify-center rounded-sm border border-ink-soft/45 bg-paper/95 px-1.5 py-1.5 shadow-sm select-none ${className}`.trim()}
    >
      <span className="jr-magazine-vertical font-hand text-base font-bold text-ink">
        {char}
      </span>
      {sublabel ? (
        <span className="jr-magazine-vertical mt-1 border-t border-ink-soft/35 pt-1 font-hand text-xs font-bold text-route">
          {sublabel}
        </span>
      ) : null}
    </span>
  );
}

/**
 * Tape-safe decorative washi strip positioned at the top edge of a magazine card.
 */
export function CardWashiStrip({ tone = 'kraft', tilt = -1.5 }) {
  const isNavy = tone === 'navy';
  const tapeClass = isNavy ? 'jr-tape-navy' : 'jr-washi';
  return (
    <span
      aria-hidden="true"
      data-jr-decor="washi"
      style={{ '--jr-tilt': `${tilt}deg` }}
      className={`${tapeClass} pointer-events-none absolute -top-2 left-1/2 z-20 h-3 w-16 -translate-x-1/2 select-none`}
    />
  );
}

/**
 * Scenic ink plate for the 3 hub chapter cards (`variant="card"`) and chapter shells (`variant="slim"`).
 */
export function ScenicPlate({
  stage = 'plan',
  variant = 'card',
  t,
  testId,
  className = '',
}) {
  const spec = MAGAZINE_CHAPTER_PLATES[stage] || MAGAZINE_CHAPTER_PLATES.plan;
  const altText =
    typeof t === 'function' ? t(spec.altKey, { defaultValue: spec.defaultAlt }) : spec.defaultAlt;
  const isSlim = variant === 'slim';
  const wrapClass = isSlim ? 'jr-magazine-plate--slim' : 'jr-magazine-plate';
  const resolvedTestId =
    testId || (isSlim ? `chapter-plate-${stage}` : `magazine-plate-${stage}`);

  return (
    <div
      data-testid={resolvedTestId}
      data-cover-id={spec.coverId}
      className={`${wrapClass} ${className}`.trim()}
    >
      <img
        src={spec.src}
        alt={altText}
        width={spec.width}
        height={spec.height}
        decoding="async"
        draggable={false}
        style={{ objectPosition: spec.objectPosition }}
        className="jr-magazine-plate-img"
      />
      <div aria-hidden="true" className="jr-magazine-plate-fade" />

      {/* Top-left paper-safe vertical chapter wordmark (never over the bottom fade edge) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-2.5 top-2.5 z-10 flex items-start gap-1.5"
      >
        <VerticalWordmark
          char={spec.kanji}
          sublabel={isSlim ? spec.subKanji : undefined}
        />
      </div>

      {/* Top-right decorative city kanji & romaji tag */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-2.5 top-2.5 z-10 inline-flex items-center gap-1 rounded-sm border border-ink-soft/40 bg-paper/92 px-2 py-0.5 font-hand text-xs font-bold tracking-wider text-ink shadow-sm select-none"
      >
        <span>{spec.cityKanji}</span>
        <span className="text-ink-soft">·</span>
        <span className="text-route">{spec.cityRomaji}</span>
      </div>
    </div>
  );
}

/**
 * Travel-magazine contents issue masthead (`#magazine` header).
 */
export function IssueMasthead({
  tripName,
  dateLine,
  eyebrow,
  subtitle,
  volLabel,
  issueCover = null,
  t,
}) {
  const coverAlt =
    issueCover && typeof t === 'function'
      ? t(issueCover.altKey, { defaultValue: issueCover.alt })
      : issueCover?.alt || '';

  return (
    <header
      data-testid="magazine-masthead"
      className="jr-magazine-masthead"
    >
      {/* Low-contrast seigaiha wash in the upper band, fading into ivory before the title */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-16 overflow-hidden opacity-90"
      >
        <SeigaihaPattern className="h-full w-full" />
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              'linear-gradient(180deg, transparent 0%, rgb(var(--c-paper) / 0.78) 65%, rgb(var(--c-paper)) 100%)',
          }}
        />
      </div>

      <div className="relative z-10 flex flex-col gap-2.5 px-3.5 pb-3 pt-3.5 sm:flex-row sm:items-start sm:justify-between sm:px-4">
        <div className="flex min-w-0 items-start gap-3">
          {/* Vertical 旅 wordmark — hides below 360px so it never crowds narrow mobile titles */}
          <span
            aria-hidden="true"
            className="hidden min-[360px]:inline-flex shrink-0 flex-col items-center justify-center rounded-sm border border-route/45 bg-paper px-1.5 py-1.5 shadow-sm select-none"
          >
            <span className="jr-magazine-vertical font-hand text-lg font-bold text-route">
              旅
            </span>
          </span>

          <div className="min-w-0 space-y-1">
            <p className="whitespace-nowrap font-hand text-xs font-bold tracking-wider text-route">
              {eyebrow}
            </p>
            <h1 className="font-hand text-2xl font-bold text-ink">
              {tripName}
            </h1>
            {subtitle ? (
              <p className="font-sans text-sm leading-relaxed text-ink-soft">
                {subtitle}
              </p>
            ) : null}
          </div>
        </div>

        {/* Right: issue meta in Huninn + quiet VOL. 手繪旅帳 mark + optional trip login cover echo */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-dashed border-ink-soft/30 pt-2 sm:flex-col sm:items-end sm:justify-start sm:border-t-0 sm:pt-0">
          <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end sm:gap-1">
            <span className="rounded-sm border border-ink-soft/40 bg-paper-shade/80 px-2 py-0.5 font-hand text-xs font-bold tracking-wider text-ink-soft">
              {volLabel}
            </span>
            <span className="font-sans text-xs tabular-nums text-ink-soft">
              {dateLine}
            </span>
          </div>

          {issueCover ? (
            <div
              data-testid="magazine-masthead-cover"
              data-cover-id={issueCover.id}
              className="flex items-center gap-1.5 rounded-sm border border-ink-soft/40 bg-paper p-1 shadow-sm"
            >
              <img
                src={issueCover.src}
                alt={coverAlt}
                width={48}
                height={64}
                decoding="async"
                draggable={false}
                style={{ objectPosition: issueCover.objectPosition }}
                className="h-10 w-8 rounded-sm object-cover select-none"
              />
              <span
                aria-hidden="true"
                className="jr-magazine-vertical pr-0.5 font-hand text-xs font-bold text-ink-soft select-none"
              >
                {issueCover.cityKanji}
              </span>
            </div>
          ) : null}
        </div>
      </div>

      <TornEdge className="h-1.5 w-full" />
    </header>
  );
}

/**
 * Slim chapter opener banner for `PlanView` (`前` / Tokyo) and `ReviewView` (`後` / Kyushu).
 * Keeps all titles, eyebrows, and status badges on solid ivory below the scenic fade.
 */
export function ChapterBanner({
  stage = 'plan',
  eyebrow,
  title,
  t,
  children,
}) {
  return (
    <div
      data-testid={`chapter-banner-${stage}`}
      className="jr-magazine-masthead overflow-hidden rounded-sm border border-ink-soft/45 bg-paper"
    >
      <ScenicPlate stage={stage} variant="slim" t={t} />
      <div className="relative flex flex-wrap items-start justify-between gap-2 bg-paper px-3.5 pb-3 pt-2.5 sm:px-4">
        <div className="space-y-1">
          <p className="whitespace-nowrap font-hand text-xs font-bold tracking-wider text-ink-soft">
            {eyebrow}
          </p>
          <h1 className="font-hand text-2xl font-bold text-ink">{title}</h1>
        </div>
        {children}
      </div>
    </div>
  );
}
