<script lang="ts">
  // Live local-time clock cards — design_handoff_contigo/Contigo
  // Mockups.dc.html #3a (grepped verbatim: icon + time + "CITY · 24°"
  // style label line, his card before hers). Weather (icon +
  // temperature, Task 10) is threaded in via the `weather` prop; when a
  // role's entry is null (no data yet, or the fetch failed) that card
  // renders the city-only fallback instead of a fake icon/temperature.
  //
  // `now` is a prop, not owned state: Home.svelte runs the single shared
  // 1Hz ticker for the whole dashboard so the clocks here can never drift
  // out of the same frame as the counter card's seconds tile.
  import { wallClock } from '../../lib/dates';
  import type { Role, SafePartner } from '../../lib/safe';
  import type { WeatherInfo } from '../../lib/weather';
  import { t } from '../../lib/i18n';

  interface Props {
    partners: SafePartner[];
    now: Date;
    // Task 10 fills this in per role; left unset (both null), every card
    // renders the city-only fallback — no fake icon, no fake degrees.
    weather?: Partial<Record<Role, WeatherInfo | null>>;
  }

  const { partners, now, weather = {} }: Props = $props();

  // $derived (not a plain const): `partners` can change post-mount once
  // profile edits exist (e.g. a city/tz correction), and this should track
  // that instead of freezing whatever was true at first mount.
  // #3a order: his city first, then hers — matches the seeded couple's
  // roles (src/db/seed-dev.ts), not a hardcoded city name.
  const cards = $derived(
    [partners.find((p) => p.role === 'him'), partners.find((p) => p.role === 'her')].filter(
      (p): p is SafePartner => !!p,
    ),
  );

  function timeFor(tz: string) {
    const w = wallClock(now, tz);
    return `${String(w.hh).padStart(2, '0')}:${String(w.mm).padStart(2, '0')}`;
  }

  function placeLine(p: SafePartner) {
    const w = weather[p.role];
    return w ? `${p.city} · ${w.temp}°` : p.city;
  }

  // Comparison line — README §Interactions "Weather": "It's N° warmer
  // where he is." / "...where she is." (plain text, no highlight; exact
  // copy grepped from Contigo Mockups.dc.html turn 2a's weather
  // scene-card variant, the only mockup that renders it — #3a/#2b's clock
  // cards omit the line entirely but the README specs it as part of the
  // feature). Omitted when either temp is missing or the temps are equal
  // (no "0° warmer" reading). Gender comes from the warmer partner's own
  // `gender` field (Task 18), not the `him`/`her` ROLE key `weather` is
  // indexed by — those usually agree, but role and gender are independent
  // facts about a partner (see Wizard.svelte's "how we speak to you"
  // toggle), so this resolves the real partner row instead of assuming.
  const comparisonLine = $derived.by(() => {
    const him = weather.him;
    const her = weather.her;
    if (!him || !her || him.temp === her.temp) return null;
    const diff = Math.abs(him.temp - her.temp);
    const warmerRole: Role = him.temp > her.temp ? 'him' : 'her';
    const warmerPartner = partners.find((p) => p.role === warmerRole);
    return t.home.warmerLine({ diff, gender: warmerPartner?.gender ?? 'm' });
  });
</script>

<div class="grid">
  {#each cards as p (p.id)}
    <div class="card">
      <div class="icon-slot" aria-hidden="true">
        {#if weather[p.role]}
          {@const w = weather[p.role]}
          <img src={`/weather/${w.icon}.svg`} alt="" width="40" height="40" />
        {/if}
      </div>
      <div class="info">
        <time class="time nums" datetime={timeFor(p.tz)}>{timeFor(p.tz)}</time>
        <div class="place">{placeLine(p)}</div>
      </div>
    </div>
  {/each}
</div>

{#if comparisonLine}
  <div class="comparison">{comparisonLine}</div>
{/if}

<style>
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }

  .card {
    display: flex;
    align-items: center;
    gap: 10px;
    background: var(--color-card);
    border: 1px solid var(--color-hairline);
    border-radius: var(--radius-card-sm);
    padding: 10px 12px;
    box-sizing: border-box;
  }

  .icon-slot {
    width: 40px;
    height: 40px;
    flex: none;
  }

  .icon-slot img {
    display: block;
    width: 100%;
    height: 100%;
  }

  .time {
    /* <time> is inline by default; keep the same block-level stacking the
       original div had above .place. */
    display: block;
    font-weight: var(--font-weight-black);
    font-size: 16px;
    color: var(--color-text);
  }

  .place {
    font-weight: var(--font-weight-bold);
    font-size: 9px;
    letter-spacing: var(--tracking-button-sm);
    text-transform: uppercase;
    color: var(--color-text-secondary);
  }

  .comparison {
    /* Contigo Mockups.dc.html turn 2a weather scene-card variant, grepped
       verbatim: font:500 11px, color rgba(243,233,241,.5), centered.
       rgba(243,233,241,...) is exactly --color-text, so color-mix keeps
       this tied to the token instead of a second hardcoded copy of it. */
    font-weight: 500;
    font-size: 11px;
    color: color-mix(in srgb, var(--color-text) 50%, transparent);
    text-align: center;
    margin-top: 8px;
  }
</style>
