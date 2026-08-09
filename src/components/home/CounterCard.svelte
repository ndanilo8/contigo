<script lang="ts">
  // "Contigo desde" counter card — design_handoff_contigo/Contigo
  // Mockups.dc.html #3a (English dashboard, the copy source of truth:
  // "years"/"months"/"days", "DAYS"/"HOURS"/"MINUTES"/"SECONDS", the
  // analogy line) grepped verbatim; #2a is the same composite structure
  // (Y/M/D digit row, 2x2 totals grid with the seconds tile rose-tinted)
  // in its earlier Spanish-copy turn. Copy now comes from the i18n dicts
  // (Task 18) via `t`, set once per page load by Shell.svelte's setLang().
  //
  // README §Interactions "Counters": ticks every second, all date math
  // anchored to couple.anchorTz (never local tz) via src/lib/dates.ts.
  //
  // `now` is a prop, not owned state: Home.svelte runs the single shared
  // 1Hz ticker for the whole dashboard (counter, countdowns, clocks) so
  // they can never drift a fraction of a second apart from each other —
  // this component is a pure derived view of it.
  import { ymdDiff, totals, formatThousands, analogyNumbers, analogyTickIndex, wallClock } from '../../lib/dates';
  import type { SafeCouple } from '../../lib/safe';
  import { t } from '../../lib/i18n';

  interface Props {
    couple: SafeCouple;
    now: Date;
  }

  const { couple, now }: Props = $props();

  const since = new Date(couple.togetherSinceUtc);

  // Computed once — togetherSinceUtc is a fixed instant, not something that
  // ticks.
  const sinceLabel = (() => {
    const w = wallClock(since, couple.anchorTz);
    const hh = String(w.hh).padStart(2, '0');
    const mm = String(w.mm).padStart(2, '0');
    return `${w.d} ${t.months[w.m - 1]} ${w.y}, ${hh}:${mm}`;
  })();

  const ymd = $derived(ymdDiff(since, now, couple.anchorTz));
  const tot = $derived(totals(since, now));

  // Analogy line: rotates every 15s (owner addendum, Task 18 — started at
  // 20s, shortened once more lines made the rotation richer), derived from
  // the shared `now` tick so both partners' devices land on the same line
  // at the same moment — see analogyTickIndex()'s own comment in dates.ts
  // for why no timezone is needed for that property to hold. `{#key
  // analogyIndex}` below (not a manual crossfade) re-mounts `.analogy` on
  // every index change so the `fadeup` keyframe (tokens.css) replays as a
  // fresh entrance each time; prefers-reduced-motion is already handled
  // globally by that same stylesheet.
  //
  // ANALOGY_COUNT is a plain constant (not `analogyLines.length`, read
  // below) so analogyTickIndex's own `% count` argument doesn't have to
  // wait on the lines array — both this and analogyLines are `$derived`
  // off the exact same six-entry shape, so keeping the count as its own
  // named constant next to that list is what actually keeps them from
  // drifting apart if a 7th line is ever added and one of the two call
  // sites is missed.
  const ANALOGY_COUNT = 6;
  const analogyIndex = $derived(analogyTickIndex(now, ANALOGY_COUNT));
  const analogyLines = $derived.by(() => {
    const nums = analogyNumbers(tot);
    return [
      t.home.analogyMoons({ n: formatThousands(nums.moons) }),
      t.home.analogyHeartbeats({ n: formatThousands(nums.heartbeatMillions) }),
      t.home.analogyIss({ n: formatThousands(nums.issOrbits) }),
      t.home.analogySunTrip({ n: formatThousands(nums.sunTripMillionKm) }),
      t.home.analogyVoyager({ n: formatThousands(nums.voyagerMillionKm) }),
      t.home.analogySunrises({ n: formatThousands(nums.sunrises) }),
    ];
  });
  const analogy = $derived(analogyLines[analogyIndex]);
</script>

<div class="card">
  <!-- i18n: "contigo desde" never translates (README §Interactions / mockup
       #3g preferences note) — see src/lib/i18n/en.ts's `home.sinceLabel`. -->
  <div class="since-label">{t.home.sinceLabel({ date: sinceLabel })}</div>

  <div class="ymd-row">
    <div class="ymd"><span class="ymd-value nums">{ymd.years}</span><span class="ymd-unit">{t.home.years}</span></div>
    <div class="ymd"><span class="ymd-value nums">{ymd.months}</span><span class="ymd-unit">{t.home.months}</span></div>
    <div class="ymd"><span class="ymd-value nums">{ymd.days}</span><span class="ymd-unit">{t.home.days}</span></div>
  </div>

  <div class="totals-grid">
    <div class="tile">
      <div class="tile-value nums">{formatThousands(tot.days)}</div>
      <div class="tile-label">{t.home.tileDays}</div>
    </div>
    <div class="tile">
      <div class="tile-value nums">{formatThousands(tot.hours)}</div>
      <div class="tile-label">{t.home.tileHours}</div>
    </div>
    <div class="tile">
      <div class="tile-value nums">{formatThousands(tot.minutes)}</div>
      <div class="tile-label">{t.home.tileMinutes}</div>
    </div>
    <div class="tile tile--rose">
      <div class="tile-value nums">{formatThousands(tot.seconds)}</div>
      <div class="tile-label">{t.home.tileSeconds}</div>
    </div>
  </div>

  {#key analogyIndex}
    <div class="analogy">{analogy}</div>
  {/key}
</div>

<style>
  .card {
    /* #3a literals — neither matches an existing surface/border token
       (background sits between --color-card and opaque black at 94%
       alpha; the border alpha, .25, falls between
       --color-rose-border-subtle .18 and --color-rose-border .3). */
    background: rgba(37, 26, 43, 0.94);
    border: 1px solid rgba(233, 143, 177, 0.25);
    border-radius: var(--radius-card-xl);
    padding: 16px 18px;
    backdrop-filter: blur(6px);
    box-sizing: border-box;
  }

  .since-label {
    font-weight: var(--font-weight-bold);
    font-size: var(--font-size-label);
    /* #3a uses the label's upper letter-spacing bound, not the .14em
       default — kept literal rather than reusing .section-label so this
       one line doesn't drift if that shared default ever changes. */
    letter-spacing: var(--tracking-label-lg);
    text-transform: uppercase;
    color: var(--color-text-secondary);
    margin-bottom: 9px;
  }

  .ymd-row {
    display: flex;
    align-items: baseline;
    gap: 13px;
  }

  .ymd-value {
    font-weight: var(--font-weight-black);
    font-size: var(--font-size-counter-sm);
    line-height: 1;
    color: var(--color-text);
  }

  .ymd-unit {
    font-weight: var(--font-weight-semibold);
    font-size: 10.5px;
    color: var(--color-text-secondary);
    margin-left: 4px;
  }

  .totals-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin-top: 13px;
  }

  .tile {
    /* #3a literals — a near-invisible tint on --color-text's rgb, not one
       of tokens.css's named surfaces (which are all opaque). */
    background: rgba(243, 233, 241, 0.04);
    border: 1px solid rgba(243, 233, 241, 0.07);
    border-radius: 11px;
    padding: 9px 12px;
  }

  .tile--rose {
    /* Background alpha (.08) is #3a's own literal — no token that light
       exists (--color-rose-border-subtle is .18); the border alpha (.3)
       is exactly --color-rose-border, so that one's a token, not a guess. */
    background: rgba(233, 143, 177, 0.08);
    border-color: var(--color-rose-border);
  }

  .tile-value {
    font-weight: var(--font-weight-bold);
    font-size: 15px;
    color: var(--color-text);
  }

  .tile--rose .tile-value {
    color: var(--color-rose);
  }

  .tile-label {
    font-weight: var(--font-weight-bold);
    font-size: 9px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--color-text-secondary);
  }

  .analogy {
    font-weight: var(--font-weight-medium);
    font-size: 10px;
    color: var(--color-text-muted);
    text-align: center;
    margin-top: 9px;
    /* Owner addendum (Task 18): the line rotates every 15s — {#key
       analogyIndex} above remounts this element on each rotation so the
       entrance replays, "a smooth transition... nice to watch" rather than
       a hard cut. prefers-reduced-motion is handled globally
       (tokens.css). */
    animation: fadeup var(--motion-fadeup-duration-sm) ease;
  }
</style>
