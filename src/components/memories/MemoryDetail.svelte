<script lang="ts">
  // Memory detail (design #5b): full photo, date, place, words, who added
  // it. The mockup itself has no edit/delete affordance (5b is a read-only
  // view), so this task's "edit fields -> PATCH, delete -> confirm ->
  // DELETE" requirement is realized here as a small inline edit toggle +
  // delete link below the "added by" row — invented UI in the same spirit
  // as src/components/letters/Compose.svelte's "opens on" shortcuts, which
  // also have no single literal mockup source.
  //
  // Portal + Escape/backdrop-close pattern copied from Compose.svelte.
  import { onMount } from 'svelte';
  import { portal } from '../../lib/portal';
  import PlaceInput from '../PlaceInput.svelte';
  import type { SafePartner } from '../../lib/safe';
  import type { MemoryItem } from './Memories.svelte';
  import { t } from '../../lib/i18n';

  interface Props {
    memory: MemoryItem;
    me: SafePartner;
    partners: SafePartner[];
    anchorTz: string;
    existingTags: string[];
    onclose: () => void;
    onupdated: (m: MemoryItem) => void;
    ondeleted: (id: number) => void;
  }

  const { memory, me, partners, existingTags, onclose, onupdated, ondeleted }: Props = $props();

  function dateLabel(ymd: string): string {
    const [y, m, d] = ymd.split('-').map(Number);
    const mon = t.months[m - 1];
    return `${mon.charAt(0).toUpperCase()}${mon.slice(1)} ${d}, ${y}`;
  }

  // Added-by row's date, distinct from the head-row's `dateLabel` above:
  // design #5b's exact string is "added by {name} · jul 23" — lowercase
  // month abbreviation, day, no year, no comma. t.months is already
  // lowercase 3-letter (matching other "aug 30"-style labels elsewhere in
  // this app), so this is just day-of-month appended, no case-folding.
  function shortDateLabel(ymd: string): string {
    const [, m, d] = ymd.split('-').map(Number);
    return `${t.months[m - 1]} ${d}`;
  }

  const addedByName = $derived(
    memory.addedBy === me.id ? t.memoryDetail.you : (partners.find((p) => p.id === memory.addedBy)?.name ?? '—'),
  );

  // GPS-place task: the place line becomes an external Google Maps link
  // whenever there's something to point it at — real coordinates (from the
  // photo's EXIF GPS tag) take precedence for accuracy over a text search,
  // which falls back to searching the free-text `place` string itself.
  // `null` (neither present) means no link — the caller checks this before
  // rendering an <a> at all.
  const mapsHref = $derived(
    memory.lat != null && memory.lng != null
      ? `https://www.google.com/maps/search/?api=1&query=${memory.lat},${memory.lng}`
      : memory.place
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(memory.place)}`
        : null,
  );

  let editing = $state(false);
  let editPlace = $state('');
  let editCaption = $state('');
  let editVisitTag = $state('');
  let editTakenOn = $state('');
  let saving = $state(false);
  let deleting = $state(false);
  let error = $state<string | null>(null);

  function startEdit() {
    editPlace = memory.place ?? '';
    editCaption = memory.caption ?? '';
    editVisitTag = memory.visitTag ?? '';
    editTakenOn = memory.takenOn;
    error = null;
    editing = true;
  }

  function cancelEdit() {
    editing = false;
    error = null;
  }

  async function save() {
    if (!editTakenOn) {
      error = t.memoryDetail.errors.invalid_taken_on;
      return;
    }
    saving = true;
    error = null;
    try {
      const res = await fetch(`/api/memories/${memory.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          takenOn: editTakenOn,
          place: editPlace.trim() || null,
          caption: editCaption.trim() || null,
          visitTag: editVisitTag.trim() || null,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const errors = t.memoryDetail.errors as Record<string, string>;
        error = errors[data.error] || t.memoryDetail.errors.default;
        return;
      }
      const updated: MemoryItem = await res.json();
      onupdated(updated);
      editing = false;
    } catch {
      error = t.memoryDetail.networkError;
    } finally {
      saving = false;
    }
  }

  async function remove() {
    if (!window.confirm(t.memoryDetail.deleteConfirm)) return;
    deleting = true;
    error = null;
    try {
      const res = await fetch(`/api/memories/${memory.id}`, { method: 'DELETE' });
      if (!res.ok) {
        error = t.memoryDetail.deleteError;
        return;
      }
      ondeleted(memory.id);
    } catch {
      error = t.memoryDetail.networkError;
    } finally {
      deleting = false;
    }
  }

  function attemptClose() {
    if (saving || deleting) return;
    onclose();
  }

  let backBtnEl: HTMLButtonElement | undefined;

  onMount(() => {
    // Initial focus on the back/close button — matches Compose.svelte's
    // titleInputEl.focus() (the first thing a screen reader or keyboard
    // user should land on when the sheet opens). Compose focuses its first
    // input instead since it opens to an empty form; this view opens to a
    // read-only detail with no input, so the back button is the
    // equivalent "first interactive thing" here.
    backBtnEl?.focus();

    function onKeydown(e: KeyboardEvent) {
      if (e.key === 'Escape') attemptClose();
    }
    document.addEventListener('keydown', onKeydown);
    return () => document.removeEventListener('keydown', onKeydown);
  });
</script>

<!-- Backdrop click closes (tablet/desktop dialog layout, below) — but not
     mid-edit, where it would silently drop unsaved changes. -->
<div
  class="overlay"
  role="presentation"
  onclick={(e) => {
    if (e.target === e.currentTarget && !editing) attemptClose();
  }}
  use:portal
>
  <div class="scroller">
    <div class="photo-wrap">
      <img src={memory.origUrl} alt="" class="photo" />
      <button type="button" class="back" bind:this={backBtnEl} onclick={attemptClose} aria-label={t.memoryDetail.backAria}>‹</button>
      <!-- Decorative — the mockup's heart glyph is chrome repeated across
           several detail-style screens, with no bound state/behavior of its
           own here (this schema has no "favorite" concept). -->
      <span class="heart" aria-hidden="true">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="#e98fb1">
          <path
            d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
          />
        </svg>
      </span>
    </div>

    <div class="body">
      {#if !editing}
        <div class="head-row">
          <span class="date">{dateLabel(memory.takenOn)}</span>
          {#if memory.place || memory.visitTag}
            <span class="place">
              <!-- GPS-place task: an explicit external link when there's
                   somewhere to send it (place text or real coordinates) —
                   the visible underline + arrow icon IS the click-through
                   consent here, so this deliberately has no confirm()
                   popup before opening (contrast MemoryDetail's own
                   `remove()`, which does confirm — a destructive action —
                   opening a map in a new tab is not). -->
              {#if mapsHref}
                <a class="place-link" href={mapsHref} target="_blank" rel="noopener" aria-label={t.memoryDetail.openInMapsAria}>
                  📍 {memory.place ?? ''}
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M7 17L17 7M17 7H8M17 7V16" />
                  </svg>
                </a>
              {:else}
                📍 {memory.place ?? ''}
              {/if}
              {memory.place && memory.visitTag ? ' · ' : ''}{memory.visitTag ?? ''}
            </span>
          {/if}
        </div>
        {#if memory.caption}
          <p class="caption">{memory.caption}</p>
        {/if}
        <div class="added-row">
          <img src={me.id === memory.addedBy ? me.avatarUrl : (partners.find((p) => p.id === memory.addedBy)?.avatarUrl ?? me.avatarUrl)} alt="" class="added-avatar" />
          <span class="added-text">{t.memoryDetail.addedByDate({ name: addedByName, date: shortDateLabel(memory.takenOn) })}</span>
        </div>

        {#if error}
          <div class="error">{error}</div>
        {/if}

        <div class="actions">
          <button type="button" class="action-link" onclick={startEdit}>{t.memoryDetail.edit}</button>
          <button type="button" class="action-link action-link--danger" onclick={remove} disabled={deleting}>
            {deleting ? t.memoryDetail.deleting : t.memoryDetail.delete}
          </button>
        </div>
      {:else}
        <div class="field">
          <label class="label" for="mem-taken-on">{t.memoryDetail.takenOnLabel}</label>
          <input id="mem-taken-on" class="input" type="date" bind:value={editTakenOn} />
        </div>
        <div class="field">
          <label class="label" for="mem-edit-place">{t.memoryDetail.placeLabel}</label>
          <PlaceInput id="mem-edit-place" bind:value={editPlace} placeholder={t.memoryDetail.placePlaceholder} />
        </div>
        <div class="field">
          <label class="label" for="mem-caption">{t.memoryDetail.wordsLabel}</label>
          <textarea id="mem-caption" class="input textarea" bind:value={editCaption} rows="4"></textarea>
        </div>
        <div class="field">
          <label class="label" for="mem-visit-tag">{t.memoryDetail.visitTagLabel}</label>
          <input
            id="mem-visit-tag"
            class="input"
            type="text"
            list="mem-tag-options"
            bind:value={editVisitTag}
            placeholder={t.memoryDetail.visitTagPlaceholder}
            maxlength="40"
          />
          <datalist id="mem-tag-options">
            {#each existingTags as tag (tag)}
              <option value={tag}></option>
            {/each}
          </datalist>
        </div>

        {#if error}
          <div class="error">{error}</div>
        {/if}

        <div class="edit-actions">
          <button type="button" class="cancel-btn" onclick={cancelEdit} disabled={saving}>{t.memoryDetail.cancel}</button>
          <button type="button" class="save-btn" onclick={save} disabled={saving}>{saving ? t.memoryDetail.saving : t.memoryDetail.save}</button>
        </div>
      {/if}
    </div>
  </div>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    background: var(--color-bg);
    z-index: 45;
    overflow-y: auto;
  }

  .scroller {
    max-width: 480px;
    margin: 0 auto;
    min-height: 100%;
  }

  /* Tablet and up: a centred dialog over a dimmed app, like every other
     sheet — full-screen is the phone presentation only. (Covering a wide
     browser window edge to edge left a 480px column in a sea of blank.) */
  @media (min-width: 768px) {
    .overlay {
      background: rgba(18, 13, 22, 0.7);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      box-sizing: border-box;
      overflow: hidden;
    }

    .scroller {
      width: 100%;
      margin: 0;
      min-height: 0;
      max-height: 100%;
      overflow-y: auto;
      background: var(--color-bg);
      border: 1px solid var(--color-hairline);
      border-radius: 20px;
    }
  }

  .photo-wrap {
    position: relative;
    height: 340px;
  }

  .photo {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .back,
  .heart {
    position: absolute;
    top: 14px;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: rgba(28, 20, 32, 0.6);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .back {
    left: 14px;
    border: none;
    color: var(--color-text);
    font-weight: var(--font-weight-semibold);
    font-size: 13px;
    cursor: pointer;
    font-family: var(--font-family-base);
  }

  .heart {
    right: 14px;
  }

  .body {
    padding: 16px 20px 24px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .head-row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 10px;
  }

  .date {
    font-weight: var(--font-weight-black);
    font-size: 16px;
    color: var(--color-text);
  }

  .place {
    font-weight: var(--font-weight-bold);
    font-size: 10.5px;
    color: var(--color-rose);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .place-link {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    color: inherit;
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .caption {
    font-weight: var(--font-weight-regular);
    font-size: 13px;
    line-height: 1.7;
    color: rgba(243, 233, 241, 0.8);
    margin: 0;
    white-space: pre-wrap;
  }

  .added-row {
    display: flex;
    gap: 6px;
    align-items: center;
  }

  .added-avatar {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    object-fit: cover;
    border: 1.5px solid var(--color-lavender);
    box-sizing: border-box;
  }

  .added-text {
    font-weight: var(--font-weight-semibold);
    font-size: 10.5px;
    color: var(--color-text-secondary);
  }

  .actions {
    display: flex;
    gap: 16px;
    margin-top: 4px;
  }

  .action-link {
    background: none;
    border: none;
    padding: 0;
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-bold);
    font-size: 11px;
    color: var(--color-text-secondary);
    text-decoration: underline;
    cursor: pointer;
  }

  .action-link--danger {
    color: var(--color-error);
  }

  .action-link:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .field {
    display: flex;
    flex-direction: column;
    /* PlaceInput.svelte's own input, matched to this view's 13px fields. */
    --place-input-font-size: 13px;
  }

  .label {
    font-weight: var(--font-weight-bold);
    font-size: 10px;
    letter-spacing: var(--tracking-label);
    text-transform: uppercase;
    color: var(--color-text-secondary);
    margin-bottom: 7px;
  }

  .input {
    width: 100%;
    box-sizing: border-box;
    background: var(--color-input);
    border: 1px solid var(--color-hairline);
    border-radius: var(--radius-input);
    padding: 11px 14px;
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-bold);
    font-size: 13px;
    color: var(--color-text);
  }

  .textarea {
    font-weight: var(--font-weight-regular);
    font-size: 13px;
    line-height: 1.7;
    resize: vertical;
    min-height: 80px;
  }

  .error {
    font-weight: var(--font-weight-semibold);
    font-size: 11px;
    color: var(--color-error);
  }

  .edit-actions {
    display: flex;
    gap: 10px;
    margin-top: 4px;
  }

  .cancel-btn {
    flex: 1;
    background: var(--color-input);
    border: 1px solid var(--color-hairline);
    color: var(--color-text-secondary);
    font-weight: var(--font-weight-bold);
    font-size: 12px;
    border-radius: var(--radius-input);
    padding: 11px;
    cursor: pointer;
    font-family: var(--font-family-base);
  }

  .save-btn {
    flex: 1;
    background: var(--color-rose);
    color: var(--color-on-rose);
    font-weight: var(--font-weight-black);
    font-size: 12px;
    letter-spacing: var(--tracking-button-sm);
    border: none;
    border-radius: var(--radius-input);
    padding: 11px;
    cursor: pointer;
    font-family: var(--font-family-base);
  }

  .save-btn:disabled,
  .cancel-btn:disabled {
    opacity: 0.6;
    cursor: default;
  }
</style>
