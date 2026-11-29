<script lang="ts">
  // Add-song sheet (design #6d: paste a link -> resolved preview -> "why is
  // it ours?" note -> save). Portal/backdrop/Escape/confirm-guard structure
  // copied verbatim from src/components/letters/Compose.svelte and
  // src/components/memories/AddMemory.svelte.
  //
  // Resolve happens through OUR OWN POST /api/songs (url-only body — see
  // that route's header comment for the two-mode POST shape and its
  // resolveEmbedMeta-then-oEmbed fallback order), never a direct browser
  // fetch to Spotify: neither the embed page nor the oEmbed endpoint has a
  // CORS allowance for arbitrary origins, so a client-side fetch would
  // just fail — the server-side round trip is a hard requirement, not a
  // style choice.
  //
  // Spec requirement (README/#6d + this task's own brief): a failed
  // resolve must not block adding the song — both of Spotify's lookups
  // being flaky/down/rate-limited is real and the whole point of "paste a
  // link" is still satisfied if the person can just type the title (and
  // now, usually, the artist too — see `resolve()`'s `data.artist` below)
  // themselves. So a 502 resolve_failed switches the preview into a
  // manual-entry state instead of a dead end; only a genuinely unparseable
  // link (400 invalid_url) blocks the save entirely, since there'd be no
  // spotifyId/spotifyType to store at all.
  import { onMount } from 'svelte';
  import { portal } from '../../lib/portal';
  import type { SongItem } from './Songs.svelte';
  import { t } from '../../lib/i18n';

  interface Props {
    onclose: () => void;
    onadded: (song: SongItem) => void;
  }

  const { onclose, onadded }: Props = $props();

  type ResolveStatus = 'idle' | 'resolving' | 'found' | 'failed' | 'invalid';

  let url = $state('');
  let resolveStatus = $state<ResolveStatus>('idle');
  let lastResolvedUrl = $state<string | null>(null);
  let thumbnailUrl = $state<string | null>(null);
  let title = $state('');
  let artist = $state('');
  let note = $state('');
  let submitting = $state(false);
  let submitError = $state<string | null>(null);
  let urlInputEl: HTMLInputElement | undefined;

  async function resolve() {
    const trimmed = url.trim();
    if (!trimmed || trimmed === lastResolvedUrl) return;
    lastResolvedUrl = trimmed;
    resolveStatus = 'resolving';
    thumbnailUrl = null;
    try {
      const res = await fetch('/api/songs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 400) {
        resolveStatus = 'invalid';
        return;
      }
      if (!res.ok) {
        // 502 resolve_failed (or anything else unexpected): the link
        // itself is presumed valid — createLetter-equivalent create mode
        // below re-parses it independently, so manual entry can proceed.
        resolveStatus = 'failed';
        return;
      }
      title = data.title ?? '';
      // Owner feedback: pre-fill artist too, still editable — resolveEmbedMeta
      // (src/lib/spotify.ts) scrapes the embed page specifically because
      // the oEmbed fallback used before had no artist field at all; when
      // the API had to fall back to oEmbed, `data.artist` comes back ''
      // and this field just stays blank for manual entry, same as before.
      artist = data.artist ?? '';
      thumbnailUrl = data.thumbnailUrl ?? null;
      resolveStatus = 'found';
    } catch (err) {
      console.error('AddSong: resolve failed', err);
      resolveStatus = 'failed';
    }
  }

  function onUrlKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      void resolve();
    }
  }

  const showPreview = $derived(resolveStatus === 'found' || resolveStatus === 'failed');
  const canSubmit = $derived(showPreview && title.trim().length > 0 && !submitting);

  function attemptClose() {
    if (submitting) return;
    if (url.trim() || title.trim() || artist.trim() || note.trim()) {
      if (!window.confirm(t.addSong.discardConfirm)) return;
    }
    onclose();
  }

  onMount(() => {
    urlInputEl?.focus();

    function onKeydown(e: KeyboardEvent) {
      if (e.key === 'Escape') attemptClose();
    }
    document.addEventListener('keydown', onKeydown);
    return () => document.removeEventListener('keydown', onKeydown);
  });

  async function submit() {
    if (!canSubmit) return;
    submitting = true;
    submitError = null;
    try {
      const res = await fetch('/api/songs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: url.trim(),
          title: title.trim(),
          artist: artist.trim(),
          note: note.trim(),
          // Captured verbatim from the resolve preview (not user-editable
          // — there's no thumbnail input) so create mode can persist it;
          // see src/pages/api/songs/index.ts's create-mode comment for why
          // this is stashed at create time rather than re-resolved later.
          thumbnailUrl,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const code: string | undefined = data.error;
        const errors = t.addSong.submitErrors as Record<string, string>;
        submitError = (code && errors[code]) || errors.default;
        submitting = false;
        return;
      }
      const created: SongItem = await res.json();
      onadded(created);
    } catch {
      submitError = t.addSong.networkError;
      submitting = false;
    }
  }
</script>

<div class="sheet-backdrop" role="presentation" onclick={attemptClose} use:portal>
  <div class="sheet" role="dialog" aria-modal="true" aria-label={t.addSong.addAria} onclick={(e) => e.stopPropagation()}>
    <div class="head">
      <span class="head-title">{t.addSong.title}</span>
      <button type="button" class="cancel" onclick={attemptClose}>{t.addSong.cancel}</button>
    </div>

    <div class="field">
      <label class="label" for="song-url">{t.addSong.pasteLinkLabel}</label>
      <input
        id="song-url"
        class="input"
        type="text"
        bind:value={url}
        bind:this={urlInputEl}
        placeholder={t.addSong.linkPlaceholder}
        onblur={resolve}
        onkeydown={onUrlKeydown}
      />
    </div>

    {#if resolveStatus === 'resolving'}
      <div class="resolve-status">{t.addSong.lookingItUp}</div>
    {:else if resolveStatus === 'invalid'}
      <div class="resolve-status resolve-status--error">{t.addSong.resolveErrors.invalid_url}</div>
    {/if}

    {#if showPreview}
      <div class="preview">
        <span class="preview-icon" aria-hidden="true">
          {#if thumbnailUrl}
            <img src={thumbnailUrl} alt="" class="preview-thumb" />
          {:else}
            &#9834;
          {/if}
        </span>
        <div class="preview-fields">
          <input class="preview-title" type="text" bind:value={title} placeholder={t.addSong.titlePlaceholder} maxlength="120" />
          <div class="preview-sub-row">
            <input class="preview-artist" type="text" bind:value={artist} placeholder={t.addSong.artistPlaceholder} maxlength="120" />
            {#if resolveStatus === 'found'}<span class="found-badge">{t.addSong.foundCheck}</span>{/if}
          </div>
        </div>
      </div>
      {#if resolveStatus === 'failed'}
        <div class="resolve-status resolve-status--error">{t.addSong.resolveErrors.resolve_failed}</div>
      {/if}
    {/if}

    <div class="field">
      <label class="label" for="song-note">{t.addSong.whyOursLabel}</label>
      <textarea
        id="song-note"
        class="input textarea"
        bind:value={note}
        placeholder={t.addSong.notePlaceholder}
        rows="3"
      ></textarea>
    </div>

    {#if submitError}
      <div class="error">{submitError}</div>
    {/if}

    <button type="button" class="save-btn" disabled={!canSubmit} onclick={submit}>
      {submitting ? t.addSong.submitting : t.addSong.submit}
    </button>
  </div>
</div>

<style>
  .sheet-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(18, 13, 22, 0.6);
    display: flex;
    align-items: flex-end;
    justify-content: center;
    z-index: 40;
  }

  /* Tablet and up: a centred dialog, not a phone bottom sheet. */
  @media (min-width: 768px) {
    .sheet-backdrop {
      align-items: center;
    }
  }

  .sheet {
    width: 100%;
    max-width: 420px;
    max-height: 92dvh;
    overflow-y: auto;
    background: var(--color-bg);
    border-radius: 20px 20px 0 0;
    padding: 22px 22px calc(28px + env(safe-area-inset-bottom));
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 15px;
    font-family: var(--font-family-base);
  }

  @media (min-width: 768px) {
    .sheet {
      border-radius: 20px;
    }
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .head-title {
    font-weight: var(--font-weight-black);
    font-size: 18px;
    color: var(--color-text);
  }

  .cancel {
    background: none;
    border: none;
    font-weight: var(--font-weight-semibold);
    font-size: 12px;
    color: var(--color-text-secondary);
    cursor: pointer;
    font-family: var(--font-family-base);
  }

  .field {
    display: flex;
    flex-direction: column;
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
    padding: 12px 15px;
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-bold);
    font-size: 14px;
    color: var(--color-text);
  }

  .textarea {
    font-weight: var(--font-weight-regular);
    font-size: 13px;
    line-height: 1.6;
    resize: vertical;
    min-height: 64px;
  }

  .resolve-status {
    font-weight: var(--font-weight-semibold);
    font-size: 10.5px;
    color: var(--color-text-secondary);
    margin-top: -6px;
  }

  .resolve-status--error {
    color: var(--color-error);
  }

  .preview {
    display: flex;
    align-items: center;
    gap: 13px;
    background: var(--color-card);
    border: 1px solid var(--color-lavender-border);
    border-radius: var(--radius-card-md);
    padding: 12px 14px;
  }

  .preview-icon {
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
    color: var(--color-lavender);
    overflow: hidden;
  }

  .preview-thumb {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .preview-fields {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .preview-title,
  .preview-artist {
    width: 100%;
    box-sizing: border-box;
    background: none;
    border: none;
    border-bottom: 1px solid var(--color-hairline);
    padding: 2px 0 4px;
    font-family: var(--font-family-base);
    color: var(--color-text);
  }

  .preview-title {
    font-weight: var(--font-weight-black);
    font-size: 13px;
  }

  .preview-sub-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .preview-artist {
    flex: 1;
    font-weight: var(--font-weight-semibold);
    font-size: 10.5px;
    color: var(--color-text-secondary);
  }

  .found-badge {
    font-weight: var(--font-weight-bold);
    font-size: 10px;
    color: var(--color-spotify);
    white-space: nowrap;
    flex: none;
  }

  .error {
    font-weight: var(--font-weight-semibold);
    font-size: 11px;
    color: var(--color-error);
    text-align: center;
  }

  .save-btn {
    background: var(--color-rose);
    color: var(--color-on-rose);
    font-weight: var(--font-weight-black);
    font-size: 13.5px;
    letter-spacing: var(--tracking-button-sm);
    text-transform: uppercase;
    border: none;
    border-radius: var(--radius-input);
    padding: 14px;
    text-align: center;
    cursor: pointer;
    font-family: var(--font-family-base);
  }

  .save-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }
</style>
