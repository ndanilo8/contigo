<script lang="ts">
  // Add-memory sheet, opened via the FAB or Memories.svelte's "+ add memory"
  // link. No dedicated mockup id (the brief: "a sheet consistent with
  // Compose (#5d) conventions") — structure/portal/backdrop/Escape-with-
  // confirm-guard copied from src/components/letters/Compose.svelte;
  // upload spinner/error/retry copied from src/components/setup/
  // AvatarPicker.svelte.
  //
  // Single photo per save, matching the mockups' add flow (no multi-photo
  // picker like Compose's letter attachments) — see the task brief.
  //
  // EXIF: exifr.parse() revives DateTimeOriginal via `new Date(y, m-1, d,
  // hh, mm, ss)` (a LOCAL-time constructor — see node_modules/exifr/src/
  // dicts/tiff-revivers.mjs's reviveDate()), so reading it back with
  // .getFullYear()/.getMonth()/.getDate() (local getters, not UTC ones)
  // recovers exactly the date the camera recorded, regardless of this
  // browser's own timezone. No EXIF tag -> falls back to today (anchor tz)
  // rather than leaving the field empty; the user can always correct it.
  //
  // GPS place prefill: exifr also exposes a dedicated `exifr.gps()` helper
  // (its own lighter-weight, GPS-only read internally — see
  // node_modules/exifr/src/highlevel/gps.mjs) kept as a SEPARATE call from
  // the DateTimeOriginal parse() above, in its own try/catch, so a
  // missing/corrupt GPS tag can never affect the date prefill and
  // vice versa. When present, {latitude, longitude} is reverse-geocoded
  // via /api/geocode (server-side — Nominatim requires a custom
  // User-Agent header browsers won't let client fetch() set; see
  // src/lib/geo.ts's header comment) to prefill `place` as "City,
  // Country", with the same "from photo ✓" badge treatment
  // src/components/bucket/CheckOff.svelte already uses for its date
  // prefill — cleared the moment the user hand-edits the place field.
  import { onMount } from 'svelte';
  import { portal } from '../../lib/portal';
  import { wallClock } from '../../lib/dates';
  import type { MemoryItem } from './Memories.svelte';
  import { t } from '../../lib/i18n';

  interface Props {
    existingTags: string[];
    anchorTz: string;
    onclose: () => void;
    onadded: (m: MemoryItem) => void;
  }

  const { existingTags, anchorTz, onclose, onadded }: Props = $props();

  function todayYmd(): string {
    const w = wallClock(new Date(), anchorTz);
    return `${w.y}-${String(w.m).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`;
  }

  let takenOn = $state(todayYmd());
  let place = $state('');
  let caption = $state('');
  let visitTag = $state('');

  /** true only while `place` still reflects a successful EXIF-GPS ->
   *  geocode prefill — cleared the moment the user hand-edits the field.
   *  Mirrors CheckOff.svelte's `fromPhoto` for its date field. */
  let placeFromPhoto = $state(false);
  /** The photo's own GPS coordinates (when present), sent along with the
   *  memory regardless of whether `place` was later hand-edited — the
   *  location itself doesn't stop being true just because the text does. */
  let photoLat = $state<number | null>(null);
  let photoLng = $state<number | null>(null);

  let fileInput: HTMLInputElement | undefined;
  let pendingFile: File | null = null;
  let previewUrl = $state<string | null>(null);
  let key = $state<string | null>(null);
  let thumbKey = $state<string | null>(null);
  let uploadStatus = $state<'idle' | 'uploading' | 'error'>('idle');
  let uploadError = $state('');
  let submitting = $state(false);
  let submitError = $state<string | null>(null);

  async function upload(file: File) {
    uploadStatus = 'uploading';
    uploadError = '';
    try {
      const form = new FormData();
      form.set('photo', file);
      const res = await fetch('/api/upload', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) {
        const errors = t.addMemory.uploadErrors as Record<string, string>;
        uploadError = errors[data.error] ?? t.addMemory.uploadErrors.default;
        uploadStatus = 'error';
        return;
      }
      key = data.key;
      thumbKey = data.thumbKey;
      uploadStatus = 'idle';
    } catch (err) {
      console.error('AddMemory: upload failed', err);
      uploadError = t.addMemory.cantReachApp;
      uploadStatus = 'error';
    }
  }

  async function prefillFromExif(file: File) {
    try {
      const exifr = (await import('exifr')).default;
      const data = await exifr.parse(file, ['DateTimeOriginal']);
      const dt = data?.DateTimeOriginal;
      if (dt instanceof Date && !Number.isNaN(dt.getTime())) {
        const y = dt.getFullYear();
        const m = String(dt.getMonth() + 1).padStart(2, '0');
        const d = String(dt.getDate()).padStart(2, '0');
        takenOn = `${y}-${m}-${d}`;
      }
    } catch (err) {
      // Not fatal — old photos (and many screenshots/edited exports)
      // legitimately have no EXIF at all; the date field just keeps
      // today's default and the user corrects it by hand.
      console.error('AddMemory: EXIF date read failed', err);
    }

    try {
      const exifr = (await import('exifr')).default;
      const gps = await exifr.gps(file);
      if (gps && typeof gps.latitude === 'number' && typeof gps.longitude === 'number') {
        photoLat = gps.latitude;
        photoLng = gps.longitude;
        const res = await fetch(`/api/geocode?lat=${gps.latitude}&lng=${gps.longitude}`);
        if (res.ok) {
          const geo: { place: string | null } = await res.json();
          if (geo.place) {
            place = geo.place;
            placeFromPhoto = true;
          }
        }
      }
    } catch (err) {
      // Not fatal — most photos have no GPS tag at all (disabled by the
      // user, or never had one to begin with); the place field just stays
      // whatever it already was, and photoLat/photoLng stay null so
      // submit() sends no coordinates.
      console.error('AddMemory: EXIF GPS read failed', err);
    }
  }

  function onPlaceInput() {
    // Hand-edited: no longer "from photo" — mirrors CheckOff.svelte's
    // onDateChanged clearing its own fromPhoto flag. The underlying
    // photoLat/photoLng are left untouched: the coordinates stay true
    // regardless of what the user types in the text field.
    placeFromPhoto = false;
  }

  function onFileSelected(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // allow re-selecting the same file later
    if (!file) return;

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(file);
    pendingFile = file;
    key = null;
    thumbKey = null;
    placeFromPhoto = false;
    photoLat = null;
    photoLng = null;
    void upload(file);
    void prefillFromExif(file);
  }

  function retryUpload() {
    if (pendingFile) void upload(pendingFile);
  }

  function removePhoto() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    pendingFile = null;
    key = null;
    thumbKey = null;
    uploadStatus = 'idle';
    uploadError = '';
  }

  function attemptClose() {
    if (submitting) return;
    if (pendingFile || place.trim() || caption.trim() || visitTag.trim()) {
      if (!window.confirm(t.addMemory.discardConfirm)) return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    onclose();
  }

  const canSubmit = $derived(!!key && !!thumbKey && !!takenOn && uploadStatus !== 'uploading' && !submitting);

  async function submit() {
    if (!canSubmit) return;
    submitting = true;
    submitError = null;
    try {
      const res = await fetch('/api/memories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key,
          thumbKey,
          takenOn,
          place: place.trim() || undefined,
          caption: caption.trim() || undefined,
          visitTag: visitTag.trim() || undefined,
          lat: photoLat ?? undefined,
          lng: photoLng ?? undefined,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const errors = t.addMemory.submitErrors as Record<string, string>;
        submitError = (data.error && errors[data.error]) || t.addMemory.submitErrors.default;
        submitting = false;
        return;
      }
      const created: MemoryItem = await res.json();
      // No URL.revokeObjectURL(previewUrl) here: the created row's thumbUrl
      // now goes through the real /api/img/ proxy, but nothing in this
      // component references previewUrl again either way — left to the
      // browser's normal navigation-time cleanup, same tradeoff
      // AvatarPicker.svelte's own doc comment documents.
      onadded(created);
    } catch {
      submitError = t.addMemory.networkError;
      submitting = false;
    }
  }

  onMount(() => {
    // Initial focus on the photo picker — it's the first, required step.
    fileInput?.focus();

    function onKeydown(e: KeyboardEvent) {
      if (e.key === 'Escape') attemptClose();
    }
    document.addEventListener('keydown', onKeydown);
    return () => document.removeEventListener('keydown', onKeydown);
  });
</script>

<div class="sheet-backdrop" role="presentation" onclick={attemptClose} use:portal>
  <div class="sheet" role="dialog" aria-modal="true" aria-label={t.addMemory.newMemoryAria} onclick={(e) => e.stopPropagation()}>
    <div class="head">
      <span class="head-title">{t.addMemory.title}</span>
      <button type="button" class="cancel" onclick={attemptClose}>{t.addMemory.cancel}</button>
    </div>

    <div class="photo-row">
      {#if previewUrl}
        <div class="thumb">
          <img src={previewUrl} alt="" />
          {#if uploadStatus === 'uploading'}
            <span class="thumb-spinner" aria-hidden="true"></span>
          {/if}
          <button type="button" class="remove" onclick={removePhoto} aria-label={t.addMemory.removePhotoAria}>✕</button>
        </div>
      {:else}
        <button type="button" class="attach-add" onclick={() => fileInput?.click()}>
          <span class="plus">+</span>
          <span class="attach-label">{t.addMemory.photoLabel}</span>
        </button>
      {/if}
      <input
        bind:this={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        aria-label={t.addMemory.pickPhotoAria}
        class="visually-hidden"
        onchange={onFileSelected}
      />
    </div>
    {#if uploadStatus === 'error'}
      <div class="upload-error" role="alert">
        <span>{uploadError}</span>
        <button type="button" class="retry" onclick={retryUpload}>{t.addMemory.retry}</button>
      </div>
    {/if}

    <div class="field">
      <label class="label" for="mem-taken-on">{t.addMemory.takenOnLabel}</label>
      <input id="mem-taken-on" class="input" type="date" bind:value={takenOn} />
    </div>

    <div class="field">
      <div class="label-row">
        <label class="label" for="mem-place">{t.addMemory.placeLabel}</label>
        {#if placeFromPhoto}<span class="from-photo-badge">{t.addMemory.fromPhotoCheck}</span>{/if}
      </div>
      <input
        id="mem-place"
        class="input"
        type="text"
        bind:value={place}
        oninput={onPlaceInput}
        placeholder={t.addMemory.placePlaceholder}
        maxlength="80"
      />
    </div>

    <div class="field">
      <label class="label" for="mem-caption">{t.addMemory.wordsLabel}</label>
      <textarea
        id="mem-caption"
        class="input textarea"
        bind:value={caption}
        placeholder={t.addMemory.wordsPlaceholder}
        rows="4"
      ></textarea>
    </div>

    <div class="field">
      <label class="label" for="mem-visit-tag">{t.addMemory.visitTagLabel}</label>
      <input
        id="mem-visit-tag"
        class="input"
        type="text"
        list="mem-tag-options"
        bind:value={visitTag}
        placeholder={t.addMemory.visitTagPlaceholder}
        maxlength="40"
      />
      <datalist id="mem-tag-options">
        {#each existingTags as tag (tag)}
          <option value={tag}></option>
        {/each}
      </datalist>
    </div>

    {#if submitError}
      <div class="error">{submitError}</div>
    {/if}

    <button type="button" class="save-btn" disabled={!canSubmit} onclick={submit}>
      {submitting ? t.addMemory.saving : t.addMemory.submit}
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

  .photo-row {
    display: flex;
  }

  .thumb {
    position: relative;
    width: 100px;
    height: 82px;
    border-radius: 12px;
    overflow: hidden;
    flex: none;
  }

  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .thumb-spinner {
    position: absolute;
    inset: 0;
    margin: auto;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    border: 2px solid rgba(243, 233, 241, 0.25);
    border-top-color: var(--color-rose);
    animation: spin 0.8s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .remove {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: rgba(28, 20, 32, 0.75);
    border: none;
    color: var(--color-text);
    font-size: 9px;
    font-weight: var(--font-weight-semibold);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
  }

  .attach-add {
    width: 100px;
    height: 82px;
    border-radius: 12px;
    border: 1.5px dashed var(--color-rose-border-strong);
    background: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    cursor: pointer;
    flex: none;
  }

  .plus {
    font-weight: var(--font-weight-regular);
    font-size: 20px;
    color: var(--color-rose);
    line-height: 1;
  }

  .attach-label {
    font-weight: var(--font-weight-bold);
    font-size: 9px;
    color: var(--color-text-secondary);
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }

  .upload-error {
    display: flex;
    gap: 10px;
    align-items: center;
    font-weight: var(--font-weight-medium);
    font-size: 10.5px;
    color: var(--color-error);
  }

  .retry {
    background: none;
    border: none;
    padding: 0;
    color: var(--color-text);
    text-decoration: underline;
    font-size: 10.5px;
    font-weight: var(--font-weight-bold);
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

  .label-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .label-row .label {
    margin-bottom: 0;
  }

  /* Same "from photo ✓" badge treatment as CheckOff.svelte's .date-badge. */
  .from-photo-badge {
    font-weight: var(--font-weight-semibold);
    font-size: 9px;
    color: var(--color-lavender);
    background: rgba(180, 154, 232, 0.12);
    border-radius: var(--radius-pill);
    padding: 3px 9px;
    white-space: nowrap;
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
    line-height: 1.7;
    resize: vertical;
    min-height: 80px;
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
