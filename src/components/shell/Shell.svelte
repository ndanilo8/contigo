<script lang="ts">
  // App shell: header, dots indicator, five swipeable panes, tab bar, FAB.
  //
  // Ported from design_handoff_contigo/Contigo Prototype.dc.html (Component
  // class: `state.tab`, the `swS`/`swE` pointer handlers, `go()` tab
  // switching) and design_handoff_contigo/Contigo Mockups.dc.html #10c
  // (swipe mid-drag, side-by-side panes) and #3a (dots indicator). Desktop
  // nav (no swipe, no tab bar/dots/FAB) is #2b.
  //
  // Swipe spec (README §Interactions "Swipe") deliberately differs from the
  // prototype's ">60px" simplification: production snap threshold is 30% of
  // the viewport width, with 1.5x horizontal-dominance over vertical delta
  // to decide whether a gesture is a page-swipe or a vertical scroll inside
  // the pane (the pane itself keeps native `overflow-y: auto` scrolling via
  // `touch-action: pan-y` on the viewport).
  //
  // All five panes are filled in: Home (Task 9), Letters (Task 13,
  // src/components/letters/Letters.svelte), Memories (Task 14), Songs
  // (Task 15), Bucket (Task 16, src/components/bucket/Bucket.svelte).
  import Header from './Header.svelte';
  import TabBar from './TabBar.svelte';
  import Fab from './Fab.svelte';
  import Home from '../home/Home.svelte';
  import Letters from '../letters/Letters.svelte';
  import Memories from '../memories/Memories.svelte';
  import Bucket from '../bucket/Bucket.svelte';
  import Songs from '../songs/Songs.svelte';
  import type { SafeCouple, SafePartner, TabId } from '../../lib/safe';
  import type { SerializedLetter } from '../../lib/letters';
  import { setLang } from '../../lib/i18n';
  import { onMount } from 'svelte';
  import { watchPartnerActivity } from '../../lib/chime';

  interface Props {
    couple: SafeCouple;
    partners: SafePartner[];
    me: SafePartner;
    /** Task 13: whether any letter was opened today (anchor tz) — drives
     *  Home's desktop-only "a letter opened today" card (design #2b). */
    lettersOpenedToday: boolean;
  }

  const { couple, partners, me, lettersOpenedToday }: Props = $props();

  // i18n (Task 18): Shell is the app's single client:load root (every pane
  // below is a plain imported component, not its own island), so setting
  // the module-level `t` binding here — synchronously, before this
  // component's own template (and therefore every child's) first renders —
  // is enough for the whole tree to read `me`'s language. See
  // src/lib/i18n/index.ts's header comment for why a one-shot module
  // binding (not a store) is the right amount of machinery here.
  setLang(me.lang);

  // Notification chime: plays when the other partner has added something
  // since this device last heard about it — now if the app is open, or on
  // the next open (src/lib/chime.ts). onMount returns its stop function.
  onMount(() => watchPartnerActivity(me.id));

  // Task 13: letters compose sheet + tab-bar badge. Letters.svelte owns the
  // actual list fetch and hands the result up here (via onLettersChange) so
  // Shell can derive the badge without a second, redundant fetch of its
  // own.
  let composeOpen = $state(false);
  let lettersList = $state<SerializedLetter[]>([]);
  const lettersBadge = $derived(lettersList.some((l) => !l.sealed && l.openedAt === null));

  // Task 14: same "parent owns the open flag, pane owns the fetch" shape as
  // composeOpen above — the FAB's onaction below just routes to whichever
  // tab is active.
  let addMemoryOpen = $state(false);

  // Home's memory showcase: tapping a photo there jumps to the Memories
  // pane with that memory's detail view open. Memories owns the detail
  // state (and the list it has to look the id up in), so Shell only
  // carries the request across and clears it once Memories has taken it.
  let openMemoryId = $state<number | null>(null);
  function openMemory(id: number) {
    openMemoryId = id;
    selectTab('memories');
  }

  // Task 15: same shape again, for the songs pane's add-song sheet.
  let addSongOpen = $state(false);

  // Task 16: same shape again, for the bucket pane's add-a-dream sheet.
  // (Bucket's own check-off sheet, unlike compose/add-memory/add-song, is
  // never FAB-routed — it opens from tapping a not-done row, so it's
  // entirely local state inside Bucket.svelte, same as Songs.svelte's own
  // expandedId.)
  let addBucketOpen = $state(false);

  const PANES: { id: TabId; label: string }[] = [
    { id: 'home', label: 'Home' },
    { id: 'memories', label: 'Memories' },
    { id: 'letters', label: 'Letters' },
    { id: 'bucket', label: 'Bucket list' },
    { id: 'songs', label: 'Songs' },
  ];

  let activeIndex = $state(0);
  const activeTab = $derived(PANES[activeIndex].id);

  function selectTab(tab: TabId) {
    const i = PANES.findIndex((p) => p.id === tab);
    if (i >= 0) activeIndex = i;
  }

  // ---- swipe / drag ----
  let viewportEl: HTMLDivElement | undefined;
  let viewportWidth = $state(0);
  let dragDeltaX = $state(0);
  let dragging = $state(false);

  // Gesture-local bookkeeping; never read by the template, so plain
  // variables (not $state) — no reason to trigger reactivity for these.
  let pointerId: number | null = null;
  let startX = 0;
  let startY = 0;
  let decided = false; // has horizontal-vs-vertical dominance been decided?
  let horizontal = false; // decided as a horizontal (page-swipe) gesture

  const HORIZONTAL_DOMINANCE = 1.5; // README §Interactions "Swipe"
  const DECISION_THRESHOLD_PX = 6; // ignore jitter before committing a direction
  const SNAP_THRESHOLD_FRACTION = 0.3; // 30% of viewport width, per README

  function onPointerDown(e: PointerEvent) {
    if (pointerId !== null) return; // a gesture is already in progress
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    decided = false;
    horizontal = false;
    dragDeltaX = 0;
  }

  function onPointerMove(e: PointerEvent) {
    if (pointerId === null || e.pointerId !== pointerId) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    if (!decided) {
      if (Math.abs(dx) < DECISION_THRESHOLD_PX && Math.abs(dy) < DECISION_THRESHOLD_PX) return;
      decided = true;
      horizontal = Math.abs(dx) > Math.abs(dy) * HORIZONTAL_DOMINANCE;
      if (horizontal) {
        dragging = true;
        viewportEl?.setPointerCapture(e.pointerId);
      }
    }

    if (!horizontal) return; // vertical gesture: let the pane's native scroll handle it

    // Rubber-band resistance past the first/last pane, instead of a hard
    // stop, for the "can't go further" feel.
    const clamped = (activeIndex === 0 && dx > 0) || (activeIndex === PANES.length - 1 && dx < 0) ? dx * 0.35 : dx;
    dragDeltaX = clamped;
  }

  // A pointerup/cancel that moved past DECISION_THRESHOLD_PX is a drag, not
  // a tap — but the browser still synthesizes a 'click' on whatever element
  // is under the pointer at release. Panes gain real interactive content
  // starting next task, so a drag ending over e.g. a future "add memory"
  // tile must not also fire that tile's click. Swallow exactly the next
  // click in the capture phase (so it never reaches the target at all),
  // then self-remove — a plain tap never sets this up, so normal taps on
  // pane content are untouched.
  function swallowNextClick(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
  }

  function endGesture(e: PointerEvent) {
    if (pointerId === null || e.pointerId !== pointerId) return;
    if (horizontal) {
      const threshold = viewportWidth * SNAP_THRESHOLD_FRACTION;
      if (dragDeltaX <= -threshold && activeIndex < PANES.length - 1) {
        activeIndex += 1;
      } else if (dragDeltaX >= threshold && activeIndex > 0) {
        activeIndex -= 1;
      }
    }
    // Arm only for horizontal drags ending in pointerup — those are the only
    // gestures the browser follows with a synthetic click. Vertical scrolls
    // and pointercancel endings never produce one, so arming there would
    // leave a stale listener that eats the user's next legitimate tap.
    if (horizontal && e.type === 'pointerup') {
      document.addEventListener('click', swallowNextClick, { capture: true, once: true });
    }
    pointerId = null;
    decided = false;
    horizontal = false;
    dragging = false;
    dragDeltaX = 0;
  }

  const trackX = $derived(-activeIndex * viewportWidth + (dragging ? dragDeltaX : 0));
</script>

<div class="shell app-window">
  <Header {me} {couple} {partners} active={activeTab} onselect={selectTab} />

  <div class="dots" aria-hidden="true">
    {#each PANES as p, i (p.id)}
      <span class="dot" class:dot--active={i === activeIndex}></span>
    {/each}
  </div>

  <div
    class="viewport"
    bind:this={viewportEl}
    bind:clientWidth={viewportWidth}
    onpointerdown={onPointerDown}
    onpointermove={onPointerMove}
    onpointerup={endGesture}
    onpointercancel={endGesture}
  >
    <div class="track" class:track--dragging={dragging} style="transform: translateX({trackX}px)">
      {#each PANES as p (p.id)}
        <div class="pane">
          {#if p.id === 'home'}
            <Home
              {couple}
              {partners}
              {me}
              {lettersOpenedToday}
              onGoToLetters={() => selectTab('letters')}
              onOpenMemory={openMemory}
            />
          {:else if p.id === 'letters'}
            <Letters
              {couple}
              {partners}
              {me}
              {composeOpen}
              onComposeOpenChange={(open) => (composeOpen = open)}
              onLettersChange={(list) => (lettersList = list)}
            />
          {:else if p.id === 'memories'}
            <Memories
              {couple}
              {partners}
              {me}
              addOpen={addMemoryOpen}
              onAddOpenChange={(open) => (addMemoryOpen = open)}
              openId={openMemoryId}
              onOpenIdHandled={() => (openMemoryId = null)}
            />
          {:else if p.id === 'bucket'}
            <Bucket
              {couple}
              {partners}
              {me}
              addOpen={addBucketOpen}
              onAddOpenChange={(open) => (addBucketOpen = open)}
            />
          {:else if p.id === 'songs'}
            <Songs {couple} {partners} {me} addOpen={addSongOpen} onAddOpenChange={(open) => (addSongOpen = open)} />
          {/if}
        </div>
      {/each}
    </div>
  </div>

  <div class="fab-anchor">
    <Fab
      tab={activeTab}
      onaction={() => {
        if (activeTab === 'letters') composeOpen = true;
        else if (activeTab === 'memories') addMemoryOpen = true;
        else if (activeTab === 'bucket') addBucketOpen = true;
        else if (activeTab === 'songs') addSongOpen = true;
      }}
    />
  </div>
  <TabBar active={activeTab} onselect={selectTab} {lettersBadge} />
</div>

<style>
  .shell {
    display: flex;
    flex-direction: column;
    /* Fallback for runtimes that don't parse `dvh` (older iPadOS/Android
       WebView PWA installs — exactly the class of environment a tablet PWA
       that hasn't seen an OS update in a while falls into): an unsupported
       `height` value is dropped entirely, not defaulted to 0, so without
       this line `.shell` would fall back to `height: auto` and grow to fit
       *all* of its content (this pane's globe+counter+countdowns+
       milestones+clocks can be taller than one screen) instead of staying
       pinned to the viewport. That let `html`/`body` (which set no height
       or overflow of their own — see layouts/Base.astro) become the
       scrolling element, pushing the tab bar (this flex column's last
       child) below the fold — reproduced by forcing `height: auto` here in
       a live session: `.shell` grew past the viewport and the tab bar's
       bottom edge landed off-screen. `100vh` isn't as accurate as `100dvh`
       (it ignores a mobile browser's collapsing toolbar), but it's a valid,
       viewport-bounded value every browser can fall back to; the `100dvh`
       line below overrides it wherever dvh is supported. */
    height: 100vh;
    height: 100dvh;
    background: var(--color-bg);
    overflow: hidden;
    /* At >=1200px the global `.app-window` class on this element
       (styles/tokens.css) turns it into the centred desktop window; the
       rules above are the phone/tablet full-screen behaviour. */
  }

  .dots {
    display: flex;
    justify-content: center;
    gap: 5px;
    padding: 2px 0 6px;
    position: relative;
    z-index: 2;
  }

  .dot {
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: rgba(243, 233, 241, 0.2);
  }

  .dot--active {
    width: 14px;
    height: 4px;
    border-radius: 3px;
    background: var(--color-rose);
  }

  .viewport {
    flex: 1;
    /* Belt-and-suspenders alongside the .shell height fallback above: a
       flex item's default `min-height: auto` only falls back to a
       content-based (i.e. non-zero) automatic minimum when its own
       overflow is `visible` — this item's `overflow: hidden` already
       should suppress that per spec, but pin it explicitly so the column
       never refuses to shrink this item to fit `.shell`'s bounded height,
       even on a WebKit version that doesn't apply that suppression
       reliably. */
    min-height: 0;
    position: relative;
    overflow: hidden;
    /* Allows native vertical scrolling inside a pane; horizontal drags stay
       under the pointer handlers above (README §Interactions "Swipe"). */
    touch-action: pan-y;
  }

  .track {
    display: flex;
    height: 100%;
    will-change: transform;
  }

  .track:not(.track--dragging) {
    transition: transform 320ms cubic-bezier(0.22, 0.61, 0.36, 1);
  }

  .pane {
    flex: 0 0 100%;
    min-width: 0;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    box-sizing: border-box;
    padding: 16px;
  }

  .fab-anchor {
    /* Zero-height: only exists as the FAB's `position: absolute` anchor,
       placed directly above the tab bar (mirrors the mockups/prototype). */
    position: relative;
  }

  @media (min-width: 1200px) {
    .dots,
    .fab-anchor {
      display: none;
    }

    .pane {
      /* Matches the mockups' own desktop card padding (#2b/#5e/#9a/#9b:
         `padding:24px 32px ...`) instead of the mobile 16px above — each
         pane's own top-level content div (Home's `.home`,
         Memories'/Letters'/Bucket's/Songs' own wrapper) then caps its
         *width* at `--content-max-width` minus this 32px×2 side padding
         and centers, so its content edges land exactly under this same
         32px inset — which is also Header's `.header--desktop` side
         padding — keeping the nav bar and every pane's content aligned to
         the same vertical lines. */
      padding: 24px 32px 28px;
    }
  }
</style>
