<script lang="ts">
  // Home / dashboard pane. Mobile composition per design_handoff_contigo/
  // Contigo Mockups.dc.html #3a, top to bottom: globe, counter card
  // overlapping it, reunion/anniversary countdowns, milestones strip
  // (#3c, Task 17 — #3a itself predates that task and doesn't show it,
  // but its own vertical flow places it here), clock cards, the "swipe
  // left for memories →" hint (#3a, mobile only — #2b's desktop grid has
  // no swipe gesture to hint at), with the memory showcase
  // (Showcase.svelte) between the clocks and that hint. Desktop
  // (>=1200px), #2b's three columns: the phone's card stack in a
  // phone-width column on the left, the globe in the middle, and the
  // memory showcase as a full-height photo on the right. Every column is
  // as tall as the pane — the cards column is the one with fixed content,
  // the globe and the showcase stretch to match it. A couple with no
  // memories yet gets two columns (cards, globe) rather than an empty
  // third. Weather (Task 10) is fetched once here and handed down to
  // ClockCards.
  //
  // Single shared ticker: Home owns the one 1Hz `now` and hands it down to
  // every child that ticks (CounterCard, CountdownCards, ClockCards) so
  // they all recompute from the exact same instant on the exact same
  // frame — otherwise each component's own `setInterval` fires at a
  // slightly different offset and the seconds tile / clocks can visibly
  // read up to ~1s apart from each other. One timer for the app's
  // lifetime (this pane stays mounted across tab switches — intended,
  // matches the prototype's always-live counter) instead of three.
  import { onMount } from 'svelte';
  import CounterCard from './CounterCard.svelte';
  import CountdownCards from './CountdownCards.svelte';
  import ClockCards from './ClockCards.svelte';
  import Globe from './Globe.svelte';
  import Milestones from './Milestones.svelte';
  import Showcase from './Showcase.svelte';
  import type { MemoryItem } from '../memories/Memories.svelte';
  import type { Role, SafeCouple, SafePartner } from '../../lib/safe';
  import type { WeatherInfo } from '../../lib/weather';
  import { t } from '../../lib/i18n';

  interface Props {
    couple: SafeCouple;
    partners: SafePartner[];
    me: SafePartner;
    /** Task 13: drives the desktop-only "a letter opened today" card
     *  (design #2b) — server-computed in src/pages/index.astro via
     *  src/lib/letters.ts openedTodayFlag(), not a second client fetch. */
    lettersOpenedToday: boolean;
    onGoToLetters: () => void;
    /** Tapped a photo in the memory showcase — Shell switches to the
     *  Memories pane and opens that memory's detail view. */
    onOpenMemory: (id: number) => void;
  }

  const { couple, partners, me, lettersOpenedToday, onGoToLetters, onOpenMemory }: Props = $props();
  // Not used yet — Home doesn't need "who's logged in" for anything of its
  // own (the header already rings `me`'s avatar); kept as a prop so future
  // dashboard personalization (e.g. "welcome back" copy) doesn't need to
  // touch Shell again.
  void me;

  let now = $state(new Date());
  $effect(() => {
    const id = setInterval(() => {
      now = new Date();
    }, 1000);
    return () => clearInterval(id);
  });

  // Weather (Task 10): one fetch on mount, not a poll — the server holds a
  // 15-minute cache (src/lib/weather.ts), so the meaningful "refresh" path
  // is just reloading the page, same as the rest of the dashboard's data.
  // Left as `{}` (both roles unset) on any fetch failure — ClockCards
  // already renders the city-only fallback for that case, no error UI
  // needed here.
  //
  // onMount, not $effect: this fetch reads no reactive state and should
  // run exactly once for the component's lifetime. An $effect here would
  // work today (it has no dependencies to re-run on), but it's the wrong
  // tool — a later edit that reads a signal inside it would silently turn
  // this into a refetch loop. onMount can't do that; it only ever runs
  // once, by construction.
  let weather = $state<Partial<Record<Role, WeatherInfo | null>>>({});

  // Memory showcase: the same list the Memories pane fetches for itself
  // (one more GET, once, on mount — same reasoning as weather below).
  // Stays `[]` while loading, on failure, and for a couple with no
  // memories yet: in all three the showcase simply isn't there, and the
  // desktop grid keeps its two-column shape instead of holding an empty
  // third column open.
  let showcaseMemories = $state<MemoryItem[]>([]);
  onMount(() => {
    fetch('/api/memories')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: MemoryItem[] | null) => {
        if (Array.isArray(data)) showcaseMemories = data;
      })
      .catch(() => {
        // Network error: no showcase this session.
      });
  });

  onMount(() => {
    fetch('/api/weather')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Partial<Record<Role, WeatherInfo | null>> | null) => {
        if (data) weather = data;
      })
      .catch(() => {
        // Network error: leave `weather` at {} — city-only fallback.
      });
  });
</script>

<div class="home" class:home--showcase={showcaseMemories.length > 0}>
  <div class="area-globe">
    <!-- Task 11: Globe (d3-geo orthographic, hearts arc between the two
         partners' seeded coordinates — src/components/home/Globe.svelte /
         src/lib/globe.ts). -->
    <div class="globe-region">
      <Globe {partners} />
    </div>
  </div>

  <div class="area-counter">
    <CounterCard {couple} {now} />
  </div>

  <div class="area-countdown">
    <CountdownCards {couple} {now} />
  </div>

  <!-- Task 17: Milestones strip (design #3c mobile / #2b "HITOS" desktop
       left column) — placed under the countdown cards, above the clock
       cards, on both breakpoints (mobile flow per #3a; desktop grid area
       below via the media query). -->
  <div class="area-milestones">
    <Milestones {couple} />
  </div>

  <div class="area-clocks">
    <ClockCards {partners} {now} {weather} />
  </div>

  {#if showcaseMemories.length > 0}
    <div class="area-showcase">
      <Showcase memories={showcaseMemories} anchorTz={couple.anchorTz} onOpen={onOpenMemory} />
    </div>
  {/if}

  <div class="area-hint">{t.home.swipeHint}</div>

  {#if lettersOpenedToday}
    <!-- Desktop-only (design #2b, below the clock cards) — no
         mobile mockup (#3a) shows this card, so it stays desktop-only per
         the task brief. -->
    <div class="area-letter-banner">
      <button type="button" class="letter-banner" onclick={onGoToLetters}>
        <svg width="26" height="20" viewBox="0 0 26 20" fill="none" stroke="var(--color-lavender)" stroke-width="1.5">
          <rect x="0.75" y="0.75" width="24.5" height="18.5" rx="4" />
        </svg>
        <span class="letter-banner-text">
          <span class="letter-banner-title">{t.home.letterOpenedTodayTitle}</span>
          <span class="letter-banner-sub">{t.home.letterOpenedTodaySub}</span>
        </span>
      </button>
    </div>
  {/if}
</div>

<style>
  .home {
    display: flex;
    flex-direction: column;
    /* Fill the pane even when the cards are shorter than it (tablets, tall
       phones): the globe below takes whatever height is left over instead
       of the pane ending in a blank band above the tab bar. */
    min-height: 100%;
  }

  .area-globe {
    /* Cancels the pane's own 16px padding (Shell.svelte's `.pane`) so the
       globe bleeds edge-to-edge like #3a, without that component touching
       Shell's CSS. */
    margin: -16px -16px 0;
    /* #3a's 280px is the floor; grows into any spare height (see .home). */
    flex: 1 0 280px;
    min-height: 280px;
    display: flex;
  }

  .globe-region {
    /* Globe.svelte paints its own sphere fill (SVG radialGradient,
       `#globe-psp` — same 3 stops this used to approximate with CSS) —
       this wrapper only supplies the box Globe measures itself against,
       and (on desktop, below) clips it to rounded corners. */
    flex: 1;
    min-width: 0;
    overflow: hidden;
    /* The counter card below overlaps this box by 58px (.area-counter);
       Globe.svelte reads this to keep the couple centred in what's left. */
    --globe-pad-bottom: 58px;
  }

  .area-counter {
    /* #3a: `margin:-58px 16px 0` — the pane's own 16px padding already
       supplies the side insets, so only the overlap remains to do here. */
    margin-top: -58px;
    position: relative;
    z-index: 2;
  }

  .area-countdown {
    margin-top: 14px;
  }

  .area-milestones {
    margin-top: 14px;
  }

  .area-clocks {
    margin-top: 10px;
  }

  .area-showcase {
    margin-top: 12px;
    /* A landscape card in the stacked layout: tall enough to read as a
       photo, capped so it doesn't push the tablet's globe off screen. */
    height: clamp(190px, 46vw, 300px);
  }

  .area-hint {
    /* #3a literal: font:600 10px, color #75627a (--color-text-muted),
       text-align:center, padding-top:2px — the mockup's flex column also
       has gap:10px between this and the clock grid above it, which here
       is a margin-top on this element instead (same spacing, no shared
       flex-column wrapper needed). */
    font-weight: var(--font-weight-semibold);
    font-size: 10px;
    color: var(--color-text-muted);
    text-align: center;
    margin-top: 10px;
    padding-top: 2px;
  }

  .area-letter-banner {
    /* Hidden on mobile — see the {#if} site's comment: no #3a mockup shows
       this card, only #2b's desktop layout. */
    display: none;
  }

  .letter-banner {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 12px;
    background: linear-gradient(90deg, rgba(180, 154, 232, 0.15), rgba(180, 154, 232, 0.05));
    border: 1px solid var(--color-lavender-border-strong);
    border-radius: var(--radius-card);
    padding: 12px 16px;
    box-sizing: border-box;
    cursor: pointer;
    font-family: var(--font-family-base);
    text-align: left;
  }

  .letter-banner-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .letter-banner-title {
    font-weight: var(--font-weight-bold);
    font-size: 12px;
    color: var(--color-text);
  }

  .letter-banner-sub {
    font-weight: var(--font-weight-semibold);
    font-size: 10px;
    color: var(--color-text-secondary);
  }

  @media (min-width: 1200px) {
    /* No swipe gesture to hint at on desktop. */
    .area-hint {
      display: none;
    }

    .home {
      display: grid;
      /* A phone-width card column (the cards are the phone design's own,
         so they sit at the width they were drawn for) + the globe. */
      grid-template-columns: 340px minmax(0, 1fr);
      /* One row per card, then a flexible last row: the globe (and the
         showcase) span all of them, so they are exactly as tall as the
         pane, and any slack lands under the last card instead of being
         smeared between cards. */
      grid-template-rows: repeat(5, auto) 1fr;
      column-gap: 20px;
      row-gap: 14px;
      /* Shell's `.pane` supplies the 32px side padding that matches
         Header's own — subtract it (2 x 32px) so this grid's edges align
         with the nav bar above it (see tokens.css --content-max-width). */
      max-width: calc(var(--content-max-width) - 64px);
      margin: 0 auto;
    }

    .home--showcase {
      grid-template-columns: 340px minmax(0, 1fr) 300px;
    }

    .area-globe {
      margin: 0;
      grid-column: 2;
      grid-row: 1 / -1;
      /* Floor for short windows: the pane scrolls rather than squashing
         the map into a strip. */
      min-height: 420px;
    }

    .globe-region {
      border-radius: var(--radius-card-lg);
      border: 1px solid var(--color-hairline);
      /* Nothing overlaps the globe here. */
      --globe-pad-bottom: 0px;
    }

    .area-showcase {
      margin-top: 0;
      height: auto;
      min-height: 420px;
      grid-column: 3;
      grid-row: 1 / -1;
    }

    .area-counter,
    .area-countdown,
    .area-milestones,
    .area-clocks {
      margin-top: 0;
      grid-column: 1;
    }

    .area-counter {
      grid-row: 1;
    }

    .area-countdown {
      grid-row: 2;
    }

    .area-milestones {
      grid-row: 3;
    }

    .area-clocks {
      grid-row: 4;
    }

    .area-letter-banner {
      display: block;
      grid-column: 1;
      grid-row: 5;
    }
  }
</style>
