<script lang="ts">
  // Bucket list pane (design #6a mobile list / #9a desktop three columns,
  // check-off is CheckOff.svelte, add-a-dream is AddBucket.svelte, empty
  // state invented — see below). Fetches GET /api/bucket on mount and
  // after add/done/remove, mirroring src/components/songs/Songs.svelte's
  // "fetch-once, derive everything, refresh in place after any mutation"
  // shape.
  //
  // `BucketItem` (matching src/pages/api/bucket/index.ts's
  // serializeBucketItem() output) is duplicated here rather than imported
  // from that route module — mirrors src/components/memories/
  // Memories.svelte's own documented choice to keep a feature's
  // client/server type in sync by hand rather than import across the
  // pages/api boundary.
  import { onMount } from 'svelte';
  import { portal } from '../../lib/portal';
  import AddBucket from './AddBucket.svelte';
  import CheckOff from './CheckOff.svelte';
  import { t } from '../../lib/i18n';
  import type { SafeCouple, SafePartner } from '../../lib/safe';

  export interface BucketItem {
    id: number;
    title: string;
    grp: 'next-reunion' | 'someday' | 'done';
    addedBy: number;
    doneAt: string | null; // YYYY-MM-DD, set only once grp === 'done'
    proofThumbUrl: string | null;
    proofOrigUrl: string | null;
  }

  interface Props {
    couple: SafeCouple;
    partners: SafePartner[];
    me: SafePartner;
    addOpen: boolean;
    onAddOpenChange: (open: boolean) => void;
  }

  const { couple, partners, me, addOpen, onAddOpenChange }: Props = $props();

  let items = $state<BucketItem[] | null>(null); // null = still loading
  let loadError = $state(false);
  let checkOffItem = $state<BucketItem | null>(null);
  /** Which done item's proof photo is showing full-size — #6a/#9a have no
   *  dedicated detail screen for a done row, so this small portal overlay
   *  is this task's own invented "maybe view proof" affordance (same
   *  spirit as src/components/memories/MemoryDetail.svelte's invented
   *  detail view), not a port of any specific mockup id. */
  let lightboxItem = $state<BucketItem | null>(null);

  async function refresh() {
    loadError = false;
    try {
      const res = await fetch('/api/bucket');
      if (!res.ok) throw new Error(`GET /api/bucket -> ${res.status}`);
      items = await res.json();
    } catch (err) {
      console.error('Bucket: failed to load', err);
      loadError = true;
    }
  }

  onMount(() => {
    void refresh();

    function onKeydown(e: KeyboardEvent) {
      if (e.key === 'Escape' && lightboxItem) lightboxItem = null;
    }
    document.addEventListener('keydown', onKeydown);
    return () => document.removeEventListener('keydown', onKeydown);
  });

  const nextReunionItems = $derived((items ?? []).filter((i) => i.grp === 'next-reunion'));
  const somedayItems = $derived((items ?? []).filter((i) => i.grp === 'someday'));
  // Most recently completed first — the raw GET order (id asc) doesn't
  // reflect completion order at all, since an item's row id is fixed at
  // creation time, long before (and independent of) when it gets checked
  // off.
  const doneItems = $derived(
    (items ?? []).filter((i) => i.grp === 'done').sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? '')),
  );
  const total = $derived((items ?? []).length);
  const doneCount = $derived(doneItems.length);
  const progressPct = $derived(total > 0 ? (doneCount / total) * 100 : 0);

  // "NEXT REUNION · AUG 18" (#6a/#9a's own header copy) — couple.nextReunion
  // is a plain YYYY-MM-DD wall-clock date (like bucket_item.doneAt itself),
  // never an instant, so no timezone conversion belongs here.
  const nextReunionLabel = $derived.by(() => {
    if (!couple.nextReunion) return null;
    const [, m, d] = couple.nextReunion.split('-').map(Number);
    return `${t.months[m - 1].toUpperCase()} ${d}`;
  });

  function dateLabel(ymd: string): string {
    const [y, m, d] = ymd.split('-').map(Number);
    return `${t.months[m - 1]} ${d}, ${y}`;
  }

  /** "added by {name}" / "added by you" — #6a/#9a's own row copy, grepped
   *  verbatim (contrast src/components/songs/Songs.svelte's "she/he
   *  added", a different row format that's that screen's own choice). */
  function addedByLabel(addedBy: number): string {
    if (addedBy === me.id) return t.bucket.addedByYou;
    return partners.find((p) => p.id === addedBy)?.name ?? t.bucket.addedByThem;
  }

  function avatarUrl(addedBy: number): string {
    return partners.find((p) => p.id === addedBy)?.avatarUrl ?? me.avatarUrl;
  }

  /** him -> rose, her -> lavender — same role-based ring convention as
   *  src/components/songs/Songs.svelte and src/components/memories/
   *  Memories.svelte. */
  function ringClass(addedBy: number): string {
    const p = partners.find((x) => x.id === addedBy);
    return p?.role === 'him' ? 'ring--rose' : 'ring--lavender';
  }

  function openCheckOff(item: BucketItem) {
    checkOffItem = item;
  }

  function openLightbox(item: BucketItem) {
    if (item.proofOrigUrl) lightboxItem = item;
  }

  function onAdded(item: BucketItem) {
    items = [...(items ?? []), item];
    onAddOpenChange(false);
  }

  function onDone(updated: BucketItem) {
    items = (items ?? []).map((i) => (i.id === updated.id ? updated : i));
    checkOffItem = null;
  }

  function onRemoved(id: number) {
    items = (items ?? []).filter((i) => i.id !== id);
    checkOffItem = null;
    if (lightboxItem?.id === id) lightboxItem = null;
  }
</script>

<div class="bucket">
  <div class="title-row">
    <div class="title">{t.bucket.title}{#if total > 0}<span class="count">{t.bucket.doneOfTotal({ done: doneCount, total })}</span>{/if}</div>
    <img src={me.avatarUrl} alt="" class="avatar avatar--mobile {ringClass(me.id)}" />
    <!-- Desktop (>=1200px, no FAB there per #9a): this pill (#9a's own "+
         add a dream") is how a dream gets added there — same
         "harmless to also show alongside the FAB" reasoning as
         src/components/songs/Songs.svelte's "+ add a song". -->
    <button type="button" class="add-link avatar--desktop" onclick={() => onAddOpenChange(true)}>{t.bucket.addDreamCta}</button>
  </div>

  {#if items && total > 0}
    <div class="progress-track">
      <div class="progress-fill" style="width:{progressPct}%"></div>
    </div>
  {/if}

  {#if loadError}
    <div class="load-error">
      <div class="load-error-text">{t.bucket.loadError}</div>
      <button type="button" class="retry-btn" onclick={refresh}>{t.bucket.retry}</button>
    </div>
  {:else if items === null}
    <!-- loading: no flash of the empty state -->
  {:else if total === 0}
    <!-- No dedicated mockup for a bucket-empty screen — styled after
         src/components/songs/Songs.svelte's own invented empty-state
         recipe (eyebrow + icon + title + sub + filled CTA), reusing the
         checklist glyph from src/components/shell/TabBar.svelte's bucket
         tab icon, with this screen's own copy. -->
    <div class="empty">
      <div class="eyebrow">{t.bucket.emptyEyebrow}</div>
      <svg width="72" height="72" viewBox="0 0 72 72" class="empty-icon">
        <circle cx="36" cy="36" r="34" fill="#2b1f31" stroke="rgba(233,143,177,.45)" stroke-width="1.5" />
        <g transform="translate(20,20)" fill="none" stroke="rgba(233,143,177,.55)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M4 6.5h12M4 12.5h12M4 18.5h8" />
          <path d="m18 16.5 2 2 3.5-3.5" />
        </g>
      </svg>
      <div class="empty-title">{t.bucket.emptyTitle}</div>
      <div class="empty-sub">{t.bucket.emptySub}</div>
      <button type="button" class="empty-cta" onclick={() => onAddOpenChange(true)}>{t.bucket.emptyCta}</button>
    </div>
  {:else}
    <!-- #6a stacks all three groups in one column; #9a lays the SAME three
         groups out as a 3-column grid at desktop width (its own "the
         whole map of dreams" framing). `.groups`/`.column` below is
         exactly that: a single flex column on mobile, a 3-up CSS grid
         from 1200px, with each group's header+rows kept together inside
         one `.column` so the grid places whole groups, not individual
         rows. -->
    <div class="groups">
      {#if nextReunionItems.length > 0}
        <div class="column">
          <div class="group-label group-label--rose">
            {t.bucket.nextReunion}{#if nextReunionLabel} &middot; {nextReunionLabel}{/if}
          </div>
          {#each nextReunionItems as item (item.id)}
            <button type="button" class="row row--open row--rose" onclick={() => openCheckOff(item)}>
              <span class="checkbox checkbox--rose" aria-hidden="true"></span>
              <div class="row-body">
                <div class="row-title">{item.title}</div>
                <div class="row-meta">{t.bucket.addedBy({ name: addedByLabel(item.addedBy) })}</div>
              </div>
            </button>
          {/each}
        </div>
      {/if}

      {#if somedayItems.length > 0}
        <div class="column">
          <div class="group-label group-label--muted group-label--spaced">{t.bucket.someday}</div>
          {#each somedayItems as item (item.id)}
            <button type="button" class="row row--open row--muted" onclick={() => openCheckOff(item)}>
              <span class="checkbox checkbox--muted" aria-hidden="true"></span>
              <div class="row-body">
                <div class="row-title">{item.title}</div>
                <div class="row-meta">{t.bucket.addedBy({ name: addedByLabel(item.addedBy) })}</div>
              </div>
            </button>
          {/each}
        </div>
      {/if}

      {#if doneItems.length > 0}
        <div class="column">
          <div class="group-label group-label--muted group-label--spaced">{t.bucket.doneTogether({ n: doneItems.length })}</div>
          {#each doneItems as item (item.id)}
            <button type="button" class="row row--done" onclick={() => openLightbox(item)}>
              <span class="checkbox checkbox--done" aria-hidden="true">&#10003;</span>
              <div class="row-body">
                <div class="row-title row-title--done">{item.title}</div>
                {#if item.doneAt}<div class="row-meta">{dateLabel(item.doneAt)}</div>{/if}
              </div>
              {#if item.proofThumbUrl}
                <div class="proof-thumb"><img src={item.proofThumbUrl} alt="" /></div>
              {/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
</div>

{#if addOpen}
  <AddBucket onclose={() => onAddOpenChange(false)} onadded={onAdded} />
{/if}

{#if checkOffItem}
  <CheckOff item={checkOffItem} anchorTz={couple.anchorTz} onclose={() => (checkOffItem = null)} ondone={onDone} onremoved={onRemoved} />
{/if}

{#if lightboxItem}
  <div class="lightbox-backdrop" role="presentation" onclick={() => (lightboxItem = null)} use:portal>
    <div class="lightbox" role="dialog" aria-modal="true" aria-label={lightboxItem.title} onclick={(e) => e.stopPropagation()}>
      <button type="button" class="lightbox-close" onclick={() => (lightboxItem = null)} aria-label={t.bucket.closeAria}>&#10005;</button>
      <img src={lightboxItem.proofOrigUrl} alt={lightboxItem.title} class="lightbox-img" />
      <div class="lightbox-caption">
        {lightboxItem.title}{#if lightboxItem.doneAt}&nbsp;&middot; {dateLabel(lightboxItem.doneAt)}{/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .bucket {
    display: flex;
    flex-direction: column;
    gap: 11px;
  }

  /* Desktop content cap (design #9a's own 1200px frame; see tokens.css
     --content-max-width and Shell.svelte's `.pane`) — without this the
     three-column dream map stretched edge-to-edge on wide monitors instead
     of staying capped like the rest of the desktop chrome. */
  @media (min-width: 1200px) {
    .bucket {
      max-width: calc(var(--content-max-width) - 64px);
      margin: 0 auto;
    }
  }

  .title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 2px;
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

  .avatar--mobile {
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

  .add-link.avatar--desktop {
    display: none;
  }

  @media (min-width: 1200px) {
    .avatar--mobile {
      display: none;
    }
    .add-link.avatar--desktop {
      display: inline-flex;
    }
  }

  .add-link {
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-bold);
    font-size: 11px;
    color: var(--color-rose);
    background: rgba(233, 143, 177, 0.1);
    border: 1px solid var(--color-rose-border);
    border-radius: var(--radius-pill);
    padding: 6px 14px;
    white-space: nowrap;
    cursor: pointer;
  }

  .progress-track {
    height: 6px;
    border-radius: 4px;
    background: rgba(243, 233, 241, 0.07);
    overflow: hidden;
  }

  .progress-fill {
    height: 100%;
    border-radius: 4px;
    background: linear-gradient(90deg, var(--color-rose), var(--color-lavender));
  }

  .groups {
    display: flex;
    flex-direction: column;
    gap: 11px;
  }

  .column {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  @media (min-width: 1200px) {
    /* #9a: the same three groups as #6a, laid out as three columns
       instead of stacked — each `.column` becomes one grid cell, so a
       group's own header+rows travel together. */
    .groups {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 16px;
      align-items: start;
    }
    /* The mobile stacking gap (group-label--spaced, below) only makes
       sense within a single flowing column; in the grid every column's
       label is its own first item, so it must NOT carry that extra
       offset or the three columns' rows stop lining up. (`.groups`
       prefix: the base rule is declared further down this file, so an
       equal-specificity selector here would lose to it.) */
    .groups .group-label--spaced {
      margin-top: 0;
    }
  }

  .group-label {
    font-weight: var(--font-weight-bold);
    font-size: 9.5px;
    letter-spacing: var(--tracking-label);
    color: var(--color-rose);
  }

  .group-label--muted {
    color: var(--color-text-muted);
  }

  .group-label--spaced {
    margin-top: 6px;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 13px;
    border-radius: var(--radius-card);
    padding: 13px 15px;
    box-sizing: border-box;
    width: 100%;
    text-align: left;
    font-family: var(--font-family-base);
    cursor: pointer;
    border: 1px solid transparent;
  }

  .row--open.row--rose {
    background: var(--color-card);
    border-color: rgba(233, 143, 177, 0.25);
  }

  .row--open.row--muted {
    background: var(--color-card);
    border-color: var(--color-hairline);
  }

  .row--done {
    background: rgba(180, 154, 232, 0.06);
    border-color: var(--color-lavender-border);
  }

  .checkbox {
    width: 22px;
    height: 22px;
    border-radius: 7px;
    flex: none;
    box-sizing: border-box;
  }

  .checkbox--rose {
    border: 1.5px solid var(--color-rose-border-strong);
  }

  .checkbox--muted {
    border: 1.5px solid rgba(243, 233, 241, 0.2);
  }

  .checkbox--done {
    background: var(--color-lavender);
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: var(--font-weight-black);
    font-size: 12px;
    color: var(--color-on-lavender);
  }

  .row-body {
    flex: 1;
    min-width: 0;
  }

  .row-title {
    font-weight: var(--font-weight-black);
    font-size: 13.5px;
    color: var(--color-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .row-title--done {
    color: rgba(243, 233, 241, 0.6);
    text-decoration: line-through;
    text-decoration-color: var(--color-lavender-border-strong);
  }

  .row-meta {
    font-weight: var(--font-weight-semibold);
    font-size: 10px;
    color: var(--color-text-secondary);
    margin-top: 2px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .proof-thumb {
    width: 44px;
    height: 36px;
    border-radius: 8px;
    overflow: hidden;
    flex: none;
  }

  .proof-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 30px 0 10px;
  }

  .eyebrow {
    font-weight: var(--font-weight-bold);
    font-size: 9.5px;
    letter-spacing: var(--tracking-label);
    color: var(--color-text-muted);
    align-self: flex-start;
    margin-bottom: 18px;
  }

  .empty-icon {
    display: block;
  }

  .empty-title {
    font-weight: var(--font-weight-black);
    font-size: 15px;
    color: var(--color-text);
    margin-top: 16px;
  }

  .empty-sub {
    font-weight: var(--font-weight-medium);
    font-size: 11.5px;
    line-height: 1.7;
    color: rgba(243, 233, 241, 0.5);
    text-align: center;
    margin-top: 6px;
    max-width: 250px;
  }

  .empty-cta {
    background: rgba(233, 143, 177, 0.1);
    border: 1px solid var(--color-rose-border-strong);
    color: var(--color-rose);
    font-weight: var(--font-weight-black);
    font-size: 11.5px;
    letter-spacing: 0.06em;
    border-radius: 11px;
    padding: 11px 20px;
    margin-top: 14px;
    cursor: pointer;
    font-family: var(--font-family-base);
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

  /* ---- proof lightbox (invented — see the script-block comment above) --- */

  .lightbox-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(18, 13, 22, 0.85);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    box-sizing: border-box;
    z-index: 45;
  }

  .lightbox {
    position: relative;
    width: 100%;
    max-width: 480px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }

  .lightbox-img {
    width: 100%;
    max-height: 70dvh;
    object-fit: contain;
    border-radius: var(--radius-card-lg);
  }

  .lightbox-caption {
    font-weight: var(--font-weight-bold);
    font-size: 13px;
    color: var(--color-text);
    text-align: center;
  }

  .lightbox-close {
    position: absolute;
    top: -14px;
    right: -6px;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: rgba(28, 20, 32, 0.85);
    border: none;
    color: var(--color-text);
    font-size: 13px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
  }
</style>
