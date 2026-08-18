<script lang="ts">
  // Songs pane (design #6c list, #6d add-song is AddSong.svelte, #7a/#7b
  // Spotify iframe embeds, empty state invented — see below). Fetches
  // GET /api/songs on mount and after add/pin; delete instead just splices
  // the local array (no full refetch needed for a removal) — mirrors
  // src/components/letters/Letters.svelte's "fetch-once, derive
  // everything, refresh() after any mutation" shape.
  //
  // `SongItem` (matching src/pages/api/songs/index.ts's serializeSong()
  // output) is duplicated here rather than imported from that route module
  // — mirrors src/components/memories/Memories.svelte's own documented
  // choice to keep a feature's client/server type in sync by hand rather
  // than import across the pages/api boundary.
  import { onMount } from 'svelte';
  import AddSong from './AddSong.svelte';
  import type { SafeCouple, SafePartner } from '../../lib/safe';
  import { t } from '../../lib/i18n';

  export interface SongItem {
    id: number;
    spotifyId: string;
    spotifyType: 'track' | 'playlist';
    title: string;
    artist: string;
    note: string;
    addedBy: number;
    addedOn: string; // YYYY-MM-DD, a plain calendar date (no time component)
    isOurSong: boolean;
    /** Null for rows created before the thumbnail_url migration, or when a
     *  resolve genuinely found no image — Songs.svelte renders the house
     *  placeholder (the note-glyph/heart box) for those, no backfill. */
    thumbnailUrl: string | null;
  }

  interface Props {
    couple: SafeCouple;
    partners: SafePartner[];
    me: SafePartner;
    addOpen: boolean;
    onAddOpenChange: (open: boolean) => void;
  }

  const { partners, me, addOpen, onAddOpenChange }: Props = $props();

  let songs = $state<SongItem[] | null>(null); // null = still loading
  let loadError = $state(false);
  /** Id of the row whose embed is currently open — at most one at a time,
   *  same "tap toggles, tapping elsewhere doesn't auto-close" shape as
   *  src/components/letters/Letters.svelte's `expandedId`. Shared between
   *  the pinned #6c card and the regular rows below it (both compare
   *  against their own real `song.id`) — clicking either now expands the
   *  same way, per the owner's own "click-to-expand exactly like normal
   *  rows" feedback. */
  let expandedId = $state<number | null>(null);
  let pinningId = $state<number | null>(null);
  let pinError = $state<string | null>(null);
  let deletingId = $state<number | null>(null);
  let deleteError = $state<string | null>(null);

  async function refresh() {
    loadError = false;
    try {
      const res = await fetch('/api/songs');
      if (!res.ok) throw new Error(`GET /api/songs -> ${res.status}`);
      songs = await res.json();
    } catch (err) {
      console.error('Songs: failed to load', err);
      loadError = true;
    }
  }

  onMount(refresh);

  const ourSong = $derived((songs ?? []).find((s) => s.isOurSong) ?? null);
  const restSongs = $derived((songs ?? []).filter((s) => !s.isOurSong));

  function dateLabel(ymd: string): string {
    const [y, m, d] = ymd.split('-').map(Number);
    return `${t.months[m - 1]} ${d}, ${y}`;
  }

  /** "you" / "she" / "he" per README/#6c's row copy ("she added · feb 3,
   *  2026 · ..."), gendered from the ADDER's own gender — not a fixed
   *  "she", since the adder might be either partner (mirrors
   *  src/components/letters/Compose.svelte's otherPartner.gender check). */
  function addedWord(addedBy: number): string {
    if (addedBy === me.id) return t.songs.addedWordYou;
    const other = partners.find((p) => p.id === addedBy);
    return t.songs.addedWordOther({ gender: other?.gender ?? 'm' });
  }

  function avatarUrl(addedBy: number): string {
    return partners.find((p) => p.id === addedBy)?.avatarUrl ?? me.avatarUrl;
  }

  /** him -> rose, her -> lavender: the same role-based ring convention as
   *  src/components/memories/Memories.svelte and src/components/shell/
   *  Header.svelte (contrast src/components/letters/LetterCard.svelte's
   *  ring, which is deliberately from-me-based instead — that screen's own
   *  documented choice, not the app's default). #6c's sample rows match
   *  this: "you" (him, in the mockup's own login) rings rose, the
   *  her-role name rings lavender. */
  function ringClass(addedBy: number): string {
    const p = partners.find((x) => x.id === addedBy);
    return p?.role === 'him' ? 'ring--rose' : 'ring--lavender';
  }

  // Spotify's official iframe embed heights: 152 for a track is grepped
  // verbatim from #7a's own inner player div (`height:152px`); 352 for a
  // playlist is Spotify's documented embed height for that type (#7b has
  // no literal iframe to grep — it's a hand-drawn simulation of the real
  // widget, not markup with a real height attribute).
  const TRACK_EMBED_HEIGHT = 152;
  const PLAYLIST_EMBED_HEIGHT = 352;

  function embedHeight(type: 'track' | 'playlist'): number {
    return type === 'track' ? TRACK_EMBED_HEIGHT : PLAYLIST_EMBED_HEIGHT;
  }

  function embedSrc(s: Pick<SongItem, 'spotifyType' | 'spotifyId'>): string {
    return `https://open.spotify.com/embed/${s.spotifyType}/${s.spotifyId}`;
  }

  function openUrl(s: Pick<SongItem, 'spotifyType' | 'spotifyId'>): string {
    return `https://open.spotify.com/${s.spotifyType}/${s.spotifyId}`;
  }

  function toggleExpand(id: number) {
    expandedId = expandedId === id ? null : id;
  }

  async function pin(id: number) {
    pinningId = id;
    pinError = null;
    try {
      const res = await fetch(`/api/songs/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isOurSong: true }),
      });
      if (!res.ok) throw new Error(`PATCH /api/songs/${id} -> ${res.status}`);
      await refresh();
    } catch (err) {
      console.error('Songs: failed to pin', id, err);
      pinError = t.songs.pinError;
    } finally {
      pinningId = null;
    }
  }

  function onAdded(s: SongItem) {
    songs = [s, ...(songs ?? [])];
    onAddOpenChange(false);
  }

  /** Understated delete action + confirm, house style copied from
   *  src/components/memories/MemoryDetail.svelte's remove() — the API
   *  DELETE already existed (src/pages/api/songs/[id].ts), this just wires
   *  a row-level affordance to it. Lives in the expanded panel next to the
   *  pin button, not on the compact row, same reasoning as pin-link's own
   *  placement note below. */
  async function remove(id: number) {
    if (!window.confirm(t.songs.deleteConfirm)) return;
    deletingId = id;
    deleteError = null;
    try {
      const res = await fetch(`/api/songs/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`DELETE /api/songs/${id} -> ${res.status}`);
      if (expandedId === id) expandedId = null;
      songs = (songs ?? []).filter((s) => s.id !== id);
    } catch (err) {
      console.error('Songs: failed to delete', id, err);
      deleteError = t.songs.deleteError;
    } finally {
      deletingId = null;
    }
  }
</script>

<div class="songs">
  <div class="title-row">
    <div class="title">{t.songs.title}{#if songs && songs.length > 0}<span class="count"> · {songs.length}</span>{/if}</div>
    <img src={me.avatarUrl} alt="" class="avatar avatar--mobile {ringClass(me.id)}" />
    <!-- Desktop (>=1200px, no FAB there per #2b/#9b): the FAB is hidden, so
         this pill (#9b's own "+ add a song") is how a song gets added
         there — same "harmless to also show alongside the FAB" reasoning
         as src/components/letters/Letters.svelte's "+ new" link. -->
    <button type="button" class="add-link avatar--desktop" onclick={() => onAddOpenChange(true)}>{t.songs.addSongCta}</button>
  </div>

  {#if loadError}
    <div class="load-error">
      <div class="load-error-text">{t.songs.loadError}</div>
      <button type="button" class="retry-btn" onclick={refresh}>{t.songs.retry}</button>
    </div>
  {:else if songs === null}
    <!-- loading: no flash of the empty state -->
  {:else if songs.length === 0}
    <!-- No dedicated mockup for a songs-empty screen — styled after #8b's
         letters/bucket empty-state recipe (eyebrow + icon + title + sub +
         filled CTA) with songs' own copy, per this task's own documented
         invented-empty-state allowance. -->
    <div class="empty">
      <div class="eyebrow">{t.songs.emptyEyebrow}</div>
      <svg width="72" height="72" viewBox="0 0 72 72" class="empty-icon">
        <circle cx="36" cy="36" r="34" fill="#2b1f31" stroke="rgba(233,143,177,.45)" stroke-width="1.5" />
        <text x="36" y="45" text-anchor="middle" font-family="Manrope, sans-serif" font-weight="800" font-size="26" fill="rgba(233,143,177,.55)"
          >&#9834;</text
        >
      </svg>
      <div class="empty-title">{t.songs.emptyTitle}</div>
      <div class="empty-sub">{t.songs.emptySub}</div>
      <button type="button" class="empty-cta" onclick={() => onAddOpenChange(true)}>{t.songs.emptyCta}</button>
    </div>
  {:else}
    {#if ourSong}
      <div class="our-song-card">
        <!-- Owner feedback: was a separate play/pause button (badly
             formatted per live testing) — now click-to-expand exactly like
             a normal row (see `.row` below), just with #6c's distinct
             pinned-card styling kept on the wrapper. -->
        <button
          type="button"
          class="our-song-row"
          onclick={() => toggleExpand(ourSong.id)}
          aria-expanded={expandedId === ourSong.id}
        >
          <span class="our-song-icon" aria-hidden="true">
            {#if ourSong.thumbnailUrl}
              <img src={ourSong.thumbnailUrl} alt="" class="our-song-thumb" />
            {:else}
              <svg width="22" height="22" viewBox="0 0 24 24" fill="#e98fb1">
                <path
                  d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
                />
              </svg>
            {/if}
          </span>
          <div class="our-song-body">
            <div class="our-song-label">{t.songs.ourSong}</div>
            <div class="our-song-title">{ourSong.title}{#if ourSong.artist}&nbsp;&mdash; {ourSong.artist}{/if}</div>
            {#if ourSong.note}<div class="our-song-note">{ourSong.note}</div>{/if}
          </div>
        </button>
        {#if expandedId === ourSong.id}
          <div class="embed-shell" style="height:{embedHeight(ourSong.spotifyType)}px">
            <iframe
              class="embed-iframe"
              title={ourSong.title}
              src={embedSrc(ourSong)}
              height={embedHeight(ourSong.spotifyType)}
              width="100%"
              frameborder="0"
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              loading="lazy"
            ></iframe>
          </div>
          {@render embedFooter(ourSong, false)}
        {/if}
      </div>
    {/if}

    {#if pinError}
      <div class="row-error">{pinError}</div>
    {/if}
    {#if deleteError}
      <div class="row-error">{deleteError}</div>
    {/if}

    {#each restSongs as s (s.id)}
      {#if expandedId !== s.id}
        <button type="button" class="row" onclick={() => toggleExpand(s.id)} aria-expanded="false">
          <span class="row-icon" aria-hidden="true">
            {#if s.thumbnailUrl}
              <img src={s.thumbnailUrl} alt="" class="row-thumb" />
            {:else}
              &#9834;
            {/if}
          </span>
          <div class="row-body">
            <div class="row-title">{s.title}{#if s.artist}&nbsp;&mdash; {s.artist}{/if}</div>
            <div class="row-meta"
              >{t.songs.addedLine({ who: addedWord(s.addedBy), date: dateLabel(s.addedOn) })}{#if s.note}&nbsp;&middot; <span
                  class="row-note">&ldquo;{s.note}&rdquo;</span
                >{/if}</div
            >
          </div>
          <img src={avatarUrl(s.addedBy)} alt="" class="row-avatar {ringClass(s.addedBy)}" />
        </button>
      {:else}
        <div class="expanded">
          <button type="button" class="expanded-header" onclick={() => toggleExpand(s.id)} aria-expanded="true">
            <img src={avatarUrl(s.addedBy)} alt="" class="expanded-avatar {ringClass(s.addedBy)}" />
            <div class="expanded-meta"
              >{t.songs.addedLine({ who: addedWord(s.addedBy), date: dateLabel(s.addedOn) })}{#if s.note}&nbsp;&middot; <span
                  class="expanded-note">&ldquo;{s.note}&rdquo;</span
                >{/if}</div
            >
            <span class="chevron" aria-hidden="true">&#9652;</span>
          </button>
          <div class="embed-shell" style="height:{embedHeight(s.spotifyType)}px">
            <iframe
              class="embed-iframe"
              title={s.title}
              src={embedSrc(s)}
              height={embedHeight(s.spotifyType)}
              width="100%"
              frameborder="0"
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              loading="lazy"
            ></iframe>
          </div>
          {@render embedFooter(s, true)}
        </div>
      {/if}
    {/each}
  {/if}
</div>

{#snippet embedFooter(item: SongItem, pinnable: boolean)}
  <!-- Shared by both the pinned #6c "our song" card and every regular
       row's expanded panel, so pin/delete stay in exactly one place —
       `pinnable` just omits the (redundant) pin button for the song
       that's already pinned. -->
  <div class="embed-footer">
    {#if item.spotifyType === 'track'}
      <span class="embed-caption">{t.songs.spotifyEmbedCaption}</span>
    {/if}
    <div class="embed-actions">
      <a class="open-link" href={openUrl(item)} target="_blank" rel="noopener noreferrer">{t.songs.openInSpotify}</a>
      {#if pinnable}
        <!-- No pin affordance appears anywhere in #6c itself (its pinned
             card only shows a PLAY button, never a way to pin a different
             row) — this "pin as our song" button is invented here, in the
             expanded panel rather than on the compact row, so the
             pixel-faithful #6c row stays untouched and this only shows up
             once a row is already open. -->
        <button type="button" class="pin-link" onclick={() => pin(item.id)} disabled={pinningId === item.id}>
          {pinningId === item.id ? t.songs.pinning : t.songs.pinAsOurSong}
        </button>
      {/if}
      <!-- Understated delete, house style (src/components/memories/
           MemoryDetail.svelte's action-link/action-link--danger), also in
           the expanded panel next to pin rather than on the compact row. -->
      <button type="button" class="delete-link" onclick={() => remove(item.id)} disabled={deletingId === item.id}>
        {deletingId === item.id ? t.songs.deleting : t.songs.delete}
      </button>
    </div>
  </div>
{/snippet}

{#if addOpen}
  <AddSong onclose={() => onAddOpenChange(false)} onadded={onAdded} />
{/if}

<style>
  .songs {
    display: flex;
    flex-direction: column;
    gap: 11px;
  }

  /* Desktop content cap (design #9b's own 1200px frame; see tokens.css
     --content-max-width and Shell.svelte's `.pane`) — without this the
     annotated song list stretched edge-to-edge on wide monitors instead of
     staying capped like the rest of the desktop chrome. */
  @media (min-width: 1200px) {
    .songs {
      max-width: calc(var(--content-max-width) - 64px);
      margin: 0 auto;
    }
  }

  .title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 4px;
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

  .our-song-card {
    display: flex;
    flex-direction: column;
    gap: 11px;
    background: linear-gradient(135deg, rgba(233, 143, 177, 0.16), rgba(180, 154, 232, 0.12));
    border: 1px solid var(--color-rose-border-strong);
    border-radius: var(--radius-card-lg);
    padding: 16px;
  }

  .our-song-row {
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    background: none;
    border: none;
    padding: 0;
    text-align: left;
    font-family: var(--font-family-base);
    cursor: pointer;
  }

  .our-song-icon {
    width: 52px;
    height: 52px;
    border-radius: var(--radius-card);
    background: #33203c;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }

  .our-song-thumb {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .our-song-body {
    flex: 1;
    min-width: 0;
  }

  .our-song-label {
    font-weight: var(--font-weight-black);
    font-size: 9px;
    letter-spacing: var(--tracking-label-lg);
    color: var(--color-rose);
  }

  .our-song-title {
    font-weight: var(--font-weight-black);
    font-size: 15px;
    color: var(--color-text);
    margin-top: 3px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .our-song-note {
    font-weight: var(--font-weight-semibold);
    font-size: 10.5px;
    color: var(--color-text-secondary);
    margin-top: 2px;
  }

  .row,
  .expanded-header {
    display: flex;
    align-items: center;
    gap: 13px;
    background: var(--color-card);
    border: 1px solid var(--color-hairline);
    border-radius: var(--radius-card-md);
    padding: 12px 14px;
    box-sizing: border-box;
    width: 100%;
    text-align: left;
    font-family: var(--font-family-base);
    cursor: pointer;
  }

  .row-icon {
    width: 42px;
    height: 42px;
    border-radius: var(--radius-input);
    background: #2b1f31;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: var(--font-weight-black);
    font-size: 13px;
    color: var(--color-text-muted);
    overflow: hidden;
  }

  .row-thumb {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .row-body {
    flex: 1;
    min-width: 0;
  }

  .row-title {
    font-weight: var(--font-weight-black);
    font-size: 13px;
    color: var(--color-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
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

  .row-note {
    font-style: italic;
  }

  .row-avatar {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    object-fit: cover;
    box-sizing: border-box;
    border: 1.5px solid transparent;
    flex: none;
  }

  .expanded {
    display: flex;
    flex-direction: column;
    gap: 11px;
    background: var(--color-card);
    border: 1px solid var(--color-rose-border);
    border-radius: var(--radius-card-lg);
    padding: 13px;
    box-sizing: border-box;
  }

  .expanded-header {
    background: none;
    border: none;
    padding: 0 3px;
  }

  .expanded-avatar {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    object-fit: cover;
    box-sizing: border-box;
    border: 1.5px solid transparent;
    flex: none;
  }

  .expanded-meta {
    flex: 1;
    min-width: 0;
    font-weight: var(--font-weight-semibold);
    font-size: 11px;
    color: var(--color-text-secondary);
  }

  .expanded-note {
    color: var(--color-text);
    font-style: italic;
  }

  .chevron {
    font-weight: var(--font-weight-semibold);
    font-size: 12px;
    color: var(--color-text-muted);
    flex: none;
  }

  .embed-shell {
    border-radius: 13px;
    background: var(--color-embed-bg);
    overflow: hidden;
  }

  .embed-iframe {
    display: block;
    border: none;
    width: 100%;
  }

  .embed-footer {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
  }

  .embed-caption {
    font-weight: var(--font-weight-medium);
    font-size: 9px;
    color: var(--color-text-muted);
    text-align: center;
  }

  .embed-actions {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .open-link {
    font-weight: var(--font-weight-bold);
    font-size: 10px;
    color: var(--color-text-secondary);
    background: rgba(243, 233, 241, 0.06);
    border-radius: var(--radius-pill);
    padding: 6px 13px;
    text-decoration: none;
  }

  .pin-link {
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-bold);
    font-size: 10px;
    color: var(--color-rose);
    background: rgba(233, 143, 177, 0.1);
    border: 1px solid var(--color-rose-border);
    border-radius: var(--radius-pill);
    padding: 6px 13px;
    cursor: pointer;
  }

  .pin-link:disabled {
    opacity: 0.6;
    cursor: default;
  }

  /* Understated text-link, house style — src/components/memories/
     MemoryDetail.svelte's .action-link/.action-link--danger (underline +
     error color) rather than pin-link's filled pill, per the owner's own
     "understated" direction for this one. */
  .delete-link {
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-bold);
    font-size: 10px;
    color: var(--color-error);
    background: none;
    border: none;
    padding: 0;
    text-decoration: underline;
    cursor: pointer;
  }

  .delete-link:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .row-error {
    font-weight: var(--font-weight-semibold);
    font-size: 10.5px;
    color: var(--color-error);
    text-align: center;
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
</style>
