<script lang="ts">
  // Memories pane (design #5a timeline, #5b detail is MemoryDetail.svelte,
  // empty state #8a). Fetches GET /api/memories on mount, then does all
  // grouping/filtering/flashback-matching client-side from that one list —
  // mirrors src/components/letters/Letters.svelte's shape (fetch-once,
  // derive everything, refresh() after any mutation).
  //
  // `MemoryItem` (matching src/pages/api/memories/index.ts's
  // serializeMemory() output) is duplicated across this file, MemoryDetail
  // and AddMemory rather than imported from one shared lib module — Task
  // 14's file scope keeps this feature self-contained to
  // src/pages/api/memories/* and src/components/memories/*, so a handful
  // of small, obviously-in-sync type/helper duplications are a deliberate
  // scope trade-off (see index.ts's header comment for the API side of the
  // same trade-off).
  import { onMount } from 'svelte';
  import MemoryDetail from './MemoryDetail.svelte';
  import AddMemory from './AddMemory.svelte';
  import { totals, wallClock } from '../../lib/dates';
  import type { SafeCouple, SafePartner } from '../../lib/safe';
  import { t } from '../../lib/i18n';

  export interface MemoryItem {
    id: number;
    thumbUrl: string;
    origUrl: string;
    takenOn: string; // YYYY-MM-DD, a plain calendar date (no time component)
    place: string | null;
    caption: string | null;
    addedBy: number;
    visitTag: string | null;
    createdAt: string;
    // GPS-place task: set only when the source photo carried an EXIF GPS
    // tag — see src/db/schema.ts's `memory.lat`/`memory.lng` doc comment.
    lat: number | null;
    lng: number | null;
  }

  interface Props {
    couple: SafeCouple;
    partners: SafePartner[];
    me: SafePartner;
    addOpen: boolean;
    onAddOpenChange: (open: boolean) => void;
    /** A memory to open straight into its detail view (set by Home's
     *  showcase via Shell); `onOpenIdHandled` clears the request. */
    openId?: number | null;
    onOpenIdHandled?: () => void;
  }

  const { couple, partners, me, addOpen, onAddOpenChange, openId = null, onOpenIdHandled }: Props = $props();

  let memories = $state<MemoryItem[] | null>(null); // null = still loading
  let loadError = $state(false);
  let selectedTag = $state<string>('all');
  let expandedMonths = $state<Set<string>>(new Set());
  let openDetail = $state<MemoryItem | null>(null);

  // Computed once (not a ticking clock) — mirrors src/components/shell/
  // Header.svelte's togetherDays and src/components/letters/Compose.svelte's
  // `now`, neither of which need per-second updates.
  const now = new Date();
  const totDays = totals(new Date(couple.togetherSinceUtc), now).days;

  async function refresh() {
    loadError = false;
    try {
      const res = await fetch('/api/memories');
      if (!res.ok) throw new Error(`GET /api/memories -> ${res.status}`);
      memories = await res.json();
    } catch (err) {
      console.error('Memories: failed to load', err);
      loadError = true;
    }
  }

  onMount(refresh);

  // Waits for the list: the request can arrive before the first fetch
  // has. An id that isn't in the list (deleted since Home loaded its own
  // copy) is dropped rather than left pending forever.
  $effect(() => {
    if (openId === null || memories === null) return;
    const target = memories.find((m) => m.id === openId);
    if (target) openDetail = target;
    onOpenIdHandled?.();
  });

  const ringClass = me.role === 'him' ? 'ring--rose' : 'ring--lavender';

  // Distinct visit tags, most-recently-taken trip first (the mockup's chip
  // order reads as newest-trip-first, e.g. "roma jul '26" before
  // "roma dec '25") — derived from each tag's latest `takenOn` among the
  // full (unfiltered) list.
  const tags = $derived.by(() => {
    const latest = new Map<string, string>();
    for (const m of memories ?? []) {
      if (!m.visitTag) continue;
      const cur = latest.get(m.visitTag);
      if (!cur || m.takenOn > cur) latest.set(m.visitTag, m.takenOn);
    }
    return [...latest.entries()].sort((a, b) => (a[1] < b[1] ? 1 : -1)).map(([tag]) => tag);
  });

  // If the selected chip's tag stops existing (its last memory was deleted
  // or retagged via MemoryDetail's edit), fall back to "all" rather than
  // silently rendering zero groups under a chip that's still highlighted as
  // active but no longer matches anything.
  $effect(() => {
    if (selectedTag !== 'all' && !tags.includes(selectedTag)) selectedTag = 'all';
  });

  const filtered = $derived(
    selectedTag === 'all' ? (memories ?? []) : (memories ?? []).filter((m) => m.visitTag === selectedTag),
  );

  interface MonthGroup {
    key: string;
    label: string;
    subtitle: string;
    items: MemoryItem[];
  }

  // Groups by the takenOn calendar month directly (no timezone conversion
  // needed — takenOn is already a wall-clock date, unlike e.g. letters'
  // opensAt, which is an instant). String comparison of "YYYY-MM" keys
  // sorts newest-first correctly without any Date parsing.
  const groups = $derived.by((): MonthGroup[] => {
    const map = new Map<string, MemoryItem[]>();
    for (const m of filtered) {
      const key = m.takenOn.slice(0, 7);
      const arr = map.get(key);
      if (arr) arr.push(m);
      else map.set(key, [m]);
    }
    return [...map.keys()]
      .sort()
      .reverse()
      .map((key) => {
        const items = map.get(key)!;
        const [y, mo] = key.split('-').map(Number);
        // Most-common `place` among this month's memories, for the "roma ·
        // 18 photos" subtitle (design #5a). The mockup also shows "apart ·
        // 9 photos" for a month with no shared destination, implying a
        // together/apart concept this schema doesn't track — approximated
        // here by simply omitting the place segment when no memory that
        // month has one, rather than inventing a together/apart field.
        const placeCounts = new Map<string, number>();
        for (const it of items) {
          if (it.place) placeCounts.set(it.place, (placeCounts.get(it.place) ?? 0) + 1);
        }
        let topPlace: string | null = null;
        let topCount = 0;
        for (const [place, count] of placeCounts) {
          if (count > topCount) {
            topPlace = place;
            topCount = count;
          }
        }
        const photoWord = t.memories.monthPhotoCount({ n: items.length });
        return {
          key,
          label: `${t.memories.monthsFull[mo - 1]} ${y}`,
          subtitle: topPlace ? `${topPlace} · ${photoWord}` : photoWord,
          items,
        };
      });
  });

  // Per-month visible cap before a "+N" overflow tile takes over the last
  // grid slot (design #5a). The mockup's own two sample months don't add up
  // consistently against any single cap (July: 5 shown + "+13" = 18 total;
  // June: 2 shown + "+6" = 8, not the stated "9 photos") — a static
  // hand-authored placeholder inconsistency, not a rule to replicate. This
  // uses a fixed cap instead, so the tile's own count and the header's
  // "N photos" always agree: <=6 photos shows everything (an overflow tile
  // for just one hidden photo would be silly), otherwise 5 tiles + one
  // "+{remainder}" tile.
  const VISIBLE_CAP = 5;

  function visibleItems(g: MonthGroup): MemoryItem[] {
    if (expandedMonths.has(g.key) || g.items.length <= VISIBLE_CAP + 1) return g.items;
    return g.items.slice(0, VISIBLE_CAP);
  }

  function overflowCount(g: MonthGroup): number {
    if (expandedMonths.has(g.key) || g.items.length <= VISIBLE_CAP + 1) return 0;
    return g.items.length - VISIBLE_CAP;
  }

  function expandMonth(key: string) {
    expandedMonths = new Set(expandedMonths).add(key);
  }

  // "One day like today" flashback (design #5a, README §Interactions
  // "Memories"): the most recent memory whose takenOn month-day matches
  // today's in the anchor tz — computed from the FULL list (not the
  // trip-filtered one), since it's a standalone "today in history" callout
  // rather than part of trip browsing. `memories` is already takenOn-desc
  // from the API, so the first month-day match is the most recent one.
  const flashback = $derived.by((): MemoryItem | null => {
    if (!memories || memories.length === 0) return null;
    const today = wallClock(now, couple.anchorTz);
    return (
      memories.find((m) => {
        const [, mo, d] = m.takenOn.split('-').map(Number);
        return mo === today.m && d === today.d;
      }) ?? null
    );
  });

  function flashbackEyebrow(m: MemoryItem): string {
    const [y, mo, d] = m.takenOn.split('-').map(Number);
    return t.memories.flashbackEyebrow({ date: `${t.months[mo - 1].toUpperCase()} ${d}, ${y}` });
  }

  function closeDetail() {
    openDetail = null;
  }

  function onDetailUpdated(updated: MemoryItem) {
    memories = (memories ?? []).map((m) => (m.id === updated.id ? updated : m));
    openDetail = updated;
  }

  function onDetailDeleted(id: number) {
    memories = (memories ?? []).filter((m) => m.id !== id);
    openDetail = null;
  }

  function onAdded(added: MemoryItem) {
    memories = [added, ...(memories ?? [])];
    onAddOpenChange(false);
  }
</script>

<div class="memories">
  <div class="title-row">
    <div class="title">{t.memories.title}{#if memories && memories.length > 0}<span class="count"> · {memories.length}</span>{/if}</div>
    <img src={me.avatarUrl} alt="" class="avatar {ringClass}" />
  </div>

  {#if loadError}
    <div class="load-error">
      <div class="load-error-text">{t.memories.loadError}</div>
      <button type="button" class="retry-btn" onclick={refresh}>{t.common.retry}</button>
    </div>
  {:else if memories === null}
    <!-- loading: no flash of the empty state -->
  {:else if memories.length === 0}
    <div class="empty">
      <svg width="128" height="104" viewBox="0 0 128 104" class="empty-icon">
        <g transform="rotate(-8 44 56)">
          <rect x="12" y="22" width="64" height="74" rx="6" fill="#2b1f31" stroke="rgba(233,143,177,.45)" stroke-width="1.5" />
          <rect x="19" y="29" width="50" height="46" rx="3" fill="#332538" />
          <path
            d="M22 68l12-14 9 10 7-8 13 15"
            fill="none"
            stroke="rgba(233,143,177,.6)"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
          <circle cx="55" cy="39" r="4.5" fill="rgba(243,208,110,.75)" />
          <rect x="24" y="81" width="30" height="4" rx="2" fill="rgba(243,233,241,.18)" />
        </g>
        <g transform="rotate(7 86 46)">
          <rect x="54" y="8" width="64" height="74" rx="6" fill="#2b1f31" stroke="rgba(180,154,232,.5)" stroke-width="1.5" />
          <rect x="61" y="15" width="50" height="46" rx="3" fill="#332538" />
          <path
            d="M86 52c-8-6-13-10.5-13-15.3 0-3.4 2.6-6 5.9-6 1.9 0 3.8.9 5 2.4a6.6 6.6 0 0 1 5-2.4c3.3 0 5.9 2.6 5.9 6 0 4.8-5 9.3-12.8 15.3z"
            fill="rgba(233,143,177,.7)"
          />
          <rect x="66" y="67" width="30" height="4" rx="2" fill="rgba(243,233,241,.18)" />
        </g>
      </svg>
      <div class="empty-title">{t.memories.emptyTitle}</div>
      <!-- i18n: whole parameterized sentence (Task 18) — t.memories.emptySub
           mirrors Letters.svelte's empty-state birthday countdown. -->
      <div class="empty-sub">
        {t.memories.emptySub({ totDays })}
      </div>
      <button type="button" class="empty-cta" onclick={() => onAddOpenChange(true)}>{t.memories.emptyCta}</button>
      <div class="empty-hint">{t.memories.emptyHint}</div>
    </div>
  {:else}
    <div class="chip-row">
      <div class="chips">
        <button type="button" class="chip" class:chip--active={selectedTag === 'all'} onclick={() => (selectedTag = 'all')}>
          {t.memories.allChip}
        </button>
        {#each tags as tag (tag)}
          <button type="button" class="chip" class:chip--active={selectedTag === tag} onclick={() => (selectedTag = tag)}>
            {tag}
          </button>
        {/each}
      </div>
      <button type="button" class="add-link" onclick={() => onAddOpenChange(true)}>{t.memories.addMemoryCta}</button>
    </div>

    {#if flashback}
      <button type="button" class="flashback" onclick={() => (openDetail = flashback)}>
        <img src={flashback.thumbUrl} alt="" class="flashback-img" />
        <div class="flashback-scrim"></div>
        <div class="flashback-text">
          <div class="flashback-eyebrow">{flashbackEyebrow(flashback)}</div>
          <div class="flashback-caption">{flashback.caption || flashback.place || t.memories.flashbackFallback}</div>
        </div>
      </button>
    {/if}

    <div class="groups">
      {#each groups as g, gi (g.key)}
        <div class="group">
          <div class="group-head">
            <span class="group-label">{g.label}</span>
            <span class="group-sub">{g.subtitle}</span>
          </div>
          <div class="grid" class:grid--first={gi === 0}>
            {#each visibleItems(g) as item (item.id)}
              <button type="button" class="tile" onclick={() => (openDetail = item)} aria-label={t.memories.openMemoryAria}>
                <img src={item.thumbUrl} alt="" loading="lazy" />
              </button>
            {/each}
            {#if overflowCount(g) > 0}
              <button type="button" class="tile tile--overflow" onclick={() => expandMonth(g.key)}>
                +{overflowCount(g)}
              </button>
            {/if}
          </div>
        </div>
      {/each}
    </div>
  {/if}
</div>

{#if openDetail}
  <MemoryDetail
    memory={openDetail}
    {me}
    {partners}
    anchorTz={couple.anchorTz}
    existingTags={tags}
    onclose={closeDetail}
    onupdated={onDetailUpdated}
    ondeleted={onDetailDeleted}
  />
{/if}

{#if addOpen}
  <AddMemory existingTags={tags} anchorTz={couple.anchorTz} onclose={() => onAddOpenChange(false)} onadded={onAdded} />
{/if}

<style>
  .memories {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .title {
    font-weight: var(--font-weight-black);
    font-size: 19px;
    color: var(--color-text);
  }

  .count {
    font-weight: var(--font-weight-semibold);
    font-size: 11px;
    color: var(--color-text-secondary);
  }

  .avatar {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    object-fit: cover;
    box-sizing: border-box;
    border: 2px solid transparent;
  }

  .ring--rose {
    border-color: var(--color-rose);
  }

  .ring--lavender {
    border-color: var(--color-lavender);
  }

  .chip-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .chips {
    display: flex;
    gap: 7px;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .chips::-webkit-scrollbar {
    display: none;
  }

  .chip {
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-bold);
    font-size: 10.5px;
    color: var(--color-text-secondary);
    background: rgba(243, 233, 241, 0.06);
    border: none;
    border-radius: var(--radius-pill);
    padding: 6px 13px;
    white-space: nowrap;
    cursor: pointer;
    flex: none;
  }

  .chip--active {
    color: var(--color-on-rose);
    background: var(--color-rose);
  }

  .add-link {
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-bold);
    font-size: 11px;
    color: var(--color-rose);
    background: rgba(233, 143, 177, 0.1);
    border: 1px solid rgba(233, 143, 177, 0.3);
    border-radius: var(--radius-pill);
    padding: 6px 14px;
    white-space: nowrap;
    cursor: pointer;
    flex: none;
  }

  .flashback {
    display: block;
    position: relative;
    border-radius: var(--radius-card-lg);
    overflow: hidden;
    background: linear-gradient(135deg, rgba(233, 143, 177, 0.14), rgba(180, 154, 232, 0.1));
    border: 1px solid rgba(233, 143, 177, 0.35);
    padding: 0;
    cursor: pointer;
    width: 100%;
    text-align: left;
    font-family: var(--font-family-base);
  }

  .flashback-img {
    display: block;
    width: 100%;
    height: 150px;
    object-fit: cover;
  }

  .flashback-scrim {
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, transparent 40%, rgba(28, 20, 32, 0.9));
  }

  .flashback-text {
    position: absolute;
    bottom: 10px;
    left: 14px;
    right: 14px;
  }

  .flashback-eyebrow {
    font-weight: var(--font-weight-black);
    font-size: 10px;
    letter-spacing: var(--tracking-label);
    color: var(--color-rose);
  }

  .flashback-caption {
    font-weight: var(--font-weight-bold);
    font-size: 13.5px;
    color: var(--color-text);
    margin-top: 3px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .groups {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .group-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-bottom: 8px;
  }

  .group-label {
    font-weight: var(--font-weight-black);
    font-size: 13px;
    color: var(--color-text);
  }

  .group-sub {
    font-weight: var(--font-weight-semibold);
    font-size: 10px;
    color: var(--color-text-muted);
  }

  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    gap: 6px;
  }

  .tile {
    aspect-ratio: 1;
    /* no matching token (nearest is 12px) — design #5a's grid tiles are
       10px exactly. */
    border-radius: 10px;
    overflow: hidden;
    border: none;
    padding: 0;
    cursor: pointer;
    background: var(--color-input);
    position: relative;
  }

  .tile img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .tile--overflow {
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-black);
    font-size: 13px;
    color: var(--color-text);
    background: rgba(28, 20, 32, 0.55);
  }

  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 30px 0 10px;
  }

  .empty-icon {
    display: block;
    margin-bottom: 8px;
  }

  .empty-title {
    font-weight: var(--font-weight-black);
    font-size: 17px;
    color: var(--color-text);
    margin-top: 12px;
  }

  .empty-sub {
    font-weight: var(--font-weight-medium);
    font-size: 12px;
    line-height: 1.7;
    color: rgba(243, 233, 241, 0.5);
    text-align: center;
    margin-top: 8px;
    max-width: 250px;
  }

  .empty-highlight {
    color: var(--color-rose);
    font-weight: var(--font-weight-bold);
  }

  .empty-cta {
    background: var(--color-rose);
    color: var(--color-on-rose);
    font-weight: var(--font-weight-black);
    font-size: 12.5px;
    letter-spacing: var(--tracking-button-sm);
    border: none;
    border-radius: var(--radius-input);
    padding: 13px 26px;
    margin-top: 22px;
    cursor: pointer;
    font-family: var(--font-family-base);
  }

  .empty-hint {
    font-weight: var(--font-weight-medium);
    font-size: 10px;
    color: var(--color-text-muted);
    margin-top: 12px;
  }

  .load-error {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 40px 20px;
    text-align: center;
  }

  .load-error-text {
    font-weight: var(--font-weight-semibold);
    font-size: 12px;
    color: var(--color-text-secondary);
  }

  .retry-btn {
    background: rgba(233, 143, 177, 0.1);
    border: 1px solid var(--color-rose-border-strong);
    color: var(--color-rose);
    font-weight: var(--font-weight-black);
    font-size: 11px;
    letter-spacing: 0.06em;
    border-radius: 11px;
    padding: 9px 18px;
    cursor: pointer;
    font-family: var(--font-family-base);
  }

  /* Desktop (design #5e): 4 columns, and the first group's first tile
     spans 2 rows as a "hero" tile. Only the memories-pane half of #5e is in
     scope here — the letters rail alongside it is a separate task. */
  @media (min-width: 1200px) {
    .memories {
      /* Desktop content cap (see tokens.css --content-max-width and
         Shell.svelte's `.pane`) — otherwise this pane's tile grid
         stretched edge-to-edge on wide monitors instead of staying capped
         like #5e's own 1200px frame. */
      max-width: calc(var(--content-max-width) - 64px);
      margin: 0 auto;
    }

    .grid {
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
    }

    .grid--first .tile:first-child {
      grid-row: span 2;
    }
  }
</style>
