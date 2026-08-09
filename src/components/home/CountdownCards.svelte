<script lang="ts">
  // Reunion + anniversary countdown cards — design_handoff_contigo/Contigo
  // Mockups.dc.html #3a (grepped verbatim: "REUNION" / "ANNIVERSARY"
  // labels, "{{visitD}}d {{visitH}}h", "aug 18, 2026", "{{annivDays}} days",
  // "→ {{nextN}} years · sep 18") and the prototype's `renderVals()` (logic
  // class near the bottom of Contigo Prototype.dc.html) for the actual
  // formulas: visitD/visitH = floor(msUntil / day) / floor(remainder / hour)
  // (always "Xd Yh", even for X=0 — the prototype never switches format
  // below 24h); annivDays/nextN via whole-calendar-date arithmetic in the
  // anchor tz. No mockup shows an empty/unset reunion state, so the
  // null/past fallback ("—" + "set in profile") is this task's own minimal
  // choice per the task brief; the reunion-day clamp to "0d 0h" below
  // mirrors the prototype instead (it never falls back while today is
  // still the reunion date).
  //
  // `now` is a prop, not owned state — see CounterCard's note: Home.svelte
  // runs one shared 1Hz ticker for the whole dashboard so every card
  // recomputes from the exact same instant.
  import { wallClock, zonedInstant } from '../../lib/dates';
  import type { SafeCouple } from '../../lib/safe';
  import { t } from '../../lib/i18n';

  interface Props {
    couple: SafeCouple;
    now: Date;
  }

  const { couple, now }: Props = $props();

  const reunion = $derived.by(() => {
    if (!couple.nextReunion) return null;
    const [ry, rm, rd] = couple.nextReunion.split('-').map(Number);
    const target = zonedInstant(ry, rm, rd, 0, 0, 0, couple.anchorTz);
    const ms = target.getTime() - now.getTime();
    const w = wallClock(target, couple.anchorTz);
    const dateLabel = `${t.months[w.m - 1]} ${w.d}, ${w.y}`;
    if (ms > 0) {
      return { days: Math.floor(ms / 86_400_000), hours: Math.floor((ms % 86_400_000) / 3_600_000), dateLabel, iso: couple.nextReunion };
    }
    // Midnight has passed but today (in anchor tz) is still the reunion
    // date — clamp to "0d 0h" like the prototype, rather than falling
    // through to the unset/genuinely-past state below.
    const today = wallClock(now, couple.anchorTz);
    if (today.y === ry && today.m === rm && today.d === rd) {
      return { days: 0, hours: 0, dateLabel, iso: couple.nextReunion };
    }
    return null; // genuinely past
  });

  const anniversary = $derived.by(() => {
    const [am, ad] = couple.anniversary.split('-').map(Number);
    const w = wallClock(now, couple.anchorTz);
    const sinceYear = wallClock(new Date(couple.togetherSinceUtc), couple.anchorTz).y;
    // Mirrors the prototype: strictly *after* today rolls to next year, so
    // the anniversary's own day still reads as "0 days", not a full year
    // ahead.
    const nextY = w.m > am || (w.m === am && w.d > ad) ? w.y + 1 : w.y;
    const days = Math.round((Date.UTC(nextY, am - 1, ad) - Date.UTC(w.y, w.m - 1, w.d)) / 86_400_000);
    const iso = `${nextY}-${String(am).padStart(2, '0')}-${String(ad).padStart(2, '0')}`;
    return { days, nextN: nextY - sinceYear, dateLabel: `${t.months[am - 1]} ${ad}`, iso };
  });
</script>

<div class="grid">
  <div class="card card--reunion">
    <div class="label label--rose">{t.home.reunionLabel}</div>
    {#if reunion}
      <div class="value nums">{reunion.days}d {reunion.hours}h</div>
      <time class="sub" datetime={reunion.iso}>{reunion.dateLabel}</time>
    {:else}
      <div class="value">—</div>
      <div class="sub">{t.home.reunionUnset}</div>
    {/if}
  </div>

  <div class="card">
    <div class="label">{t.home.anniversaryLabel}</div>
    <div class="value nums">{anniversary.days} {t.home.days}</div>
    <div class="sub">{t.home.anniversaryLine({ n: anniversary.nextN })} · <time datetime={anniversary.iso}>{anniversary.dateLabel}</time></div>
  </div>
</div>

<style>
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }

  .card {
    border-radius: var(--radius-card-sm);
    padding: 11px 13px;
    box-sizing: border-box;
    background: var(--color-card);
    border: 1px solid var(--color-hairline);
  }

  .card--reunion {
    /* #3a literals — the gradient stops (.16 rose / .1 lavender) and the
       border alpha (.35, between --color-rose-border .3 and
       --color-rose-border-strong .55) don't line up with any single
       token, so this stays the mockup's own values rather than a
       best-fit substitution. */
    background: linear-gradient(135deg, rgba(233, 143, 177, 0.16), rgba(180, 154, 232, 0.1));
    border: 1px solid rgba(233, 143, 177, 0.35);
  }

  .label {
    font-weight: var(--font-weight-bold);
    /* Literal 9px — between --font-size-label-sm (8.5px) and
       --font-size-label (10px); the mockup's own value, not a token. */
    font-size: 9px;
    letter-spacing: var(--tracking-label);
    text-transform: uppercase;
    color: var(--color-text-secondary);
  }

  .label--rose {
    color: var(--color-rose);
  }

  .value {
    font-weight: var(--font-weight-black);
    font-size: 18px;
    color: var(--color-text);
    margin-top: 3px;
  }

  .sub {
    font-weight: var(--font-weight-semibold);
    font-size: 9.5px;
    color: var(--color-text-secondary);
    margin-top: 2px;
  }
</style>
