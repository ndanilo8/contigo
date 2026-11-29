<script lang="ts">
  // Check-off sheet (design #6b: checkmark badge, item title, proof-photo
  // dropzone, EXIF-prefilled date, "later" / "done ✓"). Portal/backdrop/
  // Escape/confirm-guard structure and the upload spinner/error/retry
  // shape are copied from src/components/memories/AddMemory.svelte; the
  // EXIF read is copied verbatim from that file's prefillFromExif (see its
  // own doc comment for why .getFullYear()/.getMonth()/.getDate() — LOCAL
  // getters — are what recovers the camera's own recorded date regardless
  // of this browser's timezone; falling back to today's date, in the
  // couple's anchor tz, when there's no EXIF tag at all).
  //
  // #6b itself has no delete affordance (it's purely the "did it, keep the
  // proof" flow) — the small "remove this dream" link at the very bottom
  // is this task's own invented addition, in the same spirit as
  // src/components/memories/MemoryDetail.svelte's invented edit/delete UI:
  // it gives the DELETE /api/bucket/{id} endpoint a reachable UI surface
  // without bolting a delete affordance onto every pixel-faithful row in
  // Bucket.svelte. It is deliberately the quietest thing on the sheet
  // (muted, set apart below a divider): tapping a dream opens this sheet
  // just to look at it, "done" stays disabled until a photo is added, and
  // a red link right under the buttons then read as the main action. The
  // ✕ in the corner is the obvious way out instead.
  //
  // GPS place prefill: #6b has no place field either (a done-dream is just
  // proof + date), but the memory row this check-off spins off (see
  // src/pages/api/bucket/[id]/done.ts) is a first-class Memories entry that
  // deserves a place exactly like one added directly via AddMemory.svelte —
  // so a place field, prefilled from the proof photo's EXIF GPS tag via
  // the same /api/geocode round-trip and "from photo ✓" badge, is this
  // task's own invented addition here too. GPS extraction itself
  // (exifr.gps(), separate from the DateTimeOriginal parse() call so
  // neither prefill can break the other) is copied from
  // src/components/memories/AddMemory.svelte's own prefillFromExif.
  import { onMount } from 'svelte';
  import { portal } from '../../lib/portal';
  import { wallClock } from '../../lib/dates';
  import type { BucketItem } from './Bucket.svelte';
  import { t } from '../../lib/i18n';

  interface Props {
    item: BucketItem;
    anchorTz: string;
    onclose: () => void;
    ondone: (item: BucketItem) => void;
    onremoved: (id: number) => void;
  }

  const { item, anchorTz, onclose, ondone, onremoved }: Props = $props();

  function todayYmd(): string {
    const w = wallClock(new Date(), anchorTz);
    return `${w.y}-${String(w.m).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`;
  }

  let doneOn = $state(todayYmd());
  /** true only while `doneOn` still reflects a successfully-read EXIF tag
   *  (design #6b's "from photo ✓" badge) — cleared the moment the user
   *  hand-edits the date, same "prefill is a suggestion, not a lock" idea
   *  as AddMemory.svelte's takenOn field. */
  let fromPhoto = $state(false);

  let place = $state('');
  /** Same "from photo ✓" idea as `fromPhoto` above, but for the place field
   *  — see the header comment's "GPS place prefill" note. */
  let placeFromPhoto = $state(false);
  /** The proof photo's own GPS coordinates (when present), sent along
   *  regardless of whether `place` was later hand-edited. */
  let photoLat = $state<number | null>(null);
  let photoLng = $state<number | null>(null);

  let fileInput: HTMLInputElement | undefined;
  let dateInput: HTMLInputElement | undefined;
  let pendingFile: File | null = null;
  let previewUrl = $state<string | null>(null);
  let key = $state<string | null>(null);
  let thumbKey = $state<string | null>(null);
  let uploadStatus = $state<'idle' | 'uploading' | 'error'>('idle');
  let uploadError = $state('');
  let submitting = $state(false);
  let submitError = $state<string | null>(null);
  let removing = $state(false);
  let removeError = $state<string | null>(null);

  async function upload(file: File) {
    uploadStatus = 'uploading';
    uploadError = '';
    try {
      const form = new FormData();
      form.set('photo', file);
      const res = await fetch('/api/upload', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) {
        const errors = t.checkOff.uploadErrors as Record<string, string>;
        uploadError = errors[data.error] ?? t.checkOff.uploadErrors.default;
        uploadStatus = 'error';
        return;
      }
      key = data.key;
      thumbKey = data.thumbKey;
      uploadStatus = 'idle';
    } catch (err) {
      console.error('CheckOff: upload failed', err);
      uploadError = t.checkOff.cantReachApp;
      uploadStatus = 'error';
    }
  }

  async function prefillFromExif(file: File) {
    // Own try/catch per prefill (date vs. GPS below) so neither's
    // success/failure affects the other — a photo can have a valid
    // DateTimeOriginal and no GPS tag, or vice versa.
    try {
      const exifr = (await import('exifr')).default;
      const data = await exifr.parse(file, ['DateTimeOriginal']);
      const dt = data?.DateTimeOriginal;
      if (dt instanceof Date && !Number.isNaN(dt.getTime())) {
        const y = dt.getFullYear();
        const m = String(dt.getMonth() + 1).padStart(2, '0');
        const d = String(dt.getDate()).padStart(2, '0');
        doneOn = `${y}-${m}-${d}`;
        fromPhoto = true;
      } else {
        fromPhoto = false;
      }
    } catch (err) {
      // Not fatal — old photos (and many screenshots/edited exports)
      // legitimately have no EXIF at all; the date field just keeps its
      // current value (today, by default) and the user corrects it by hand.
      console.error('CheckOff: EXIF date read failed', err);
      fromPhoto = false;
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
      // Not fatal — most photos have no GPS tag at all; the place field
      // just stays whatever it already was, and photoLat/photoLng stay
      // null so submit() sends no coordinates.
      console.error('CheckOff: EXIF GPS read failed', err);
    }
  }

  function onPlaceInput() {
    // Hand-edited: no longer "from photo" — same idea as onDateChanged
    // clearing `fromPhoto` below. photoLat/photoLng are left untouched.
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

  function onDateChanged(e: Event) {
    doneOn = (e.currentTarget as HTMLInputElement).value || doneOn;
    fromPhoto = false; // hand-edited: no longer "from photo"
  }

  function openDatePicker() {
    // The styled #6b value box is a plain div; a real <input type="date">
    // sits transparently on top of it (see the markup below) so tapping
    // the box opens the native picker. showPicker() isn't implemented in
    // every browser, so this falls back to focus+click, which still opens
    // most UAs' picker on a date input.
    if (typeof dateInput?.showPicker === 'function') {
      dateInput.showPicker();
    } else {
      dateInput?.focus();
      dateInput?.click();
    }
  }

  function dateLabel(ymd: string): string {
    const [y, m, d] = ymd.split('-').map(Number);
    return `${t.months[m - 1]} ${d}, ${y}`;
  }

  function attemptClose() {
    if (submitting || removing) return;
    if (pendingFile && !window.confirm(t.checkOff.discardConfirm)) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    onclose();
  }

  const canSubmit = $derived(!!key && !!thumbKey && !!doneOn && uploadStatus !== 'uploading' && !submitting);

  async function submit() {
    if (!canSubmit) return;
    submitting = true;
    submitError = null;
    try {
      const res = await fetch(`/api/bucket/${item.id}/done`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key,
          thumbKey,
          doneOn,
          place: place.trim() || undefined,
          lat: photoLat ?? undefined,
          lng: photoLng ?? undefined,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const errors = t.checkOff.submitErrors as Record<string, string>;
        submitError = (data.error && errors[data.error]) || errors.default;
        submitting = false;
        return;
      }
      const updated: BucketItem = await res.json();
      // No URL.revokeObjectURL(previewUrl) here: nothing in this component
      // references previewUrl again either way — same trade-off
      // AddMemory.svelte's own submit() documents.
      ondone(updated);
    } catch {
      submitError = t.checkOff.networkError;
      submitting = false;
    }
  }

  async function remove() {
    if (submitting || removing) return;
    if (!window.confirm(t.checkOff.removeConfirm)) return;
    removing = true;
    removeError = null;
    try {
      const res = await fetch(`/api/bucket/${item.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`DELETE /api/bucket/${item.id} -> ${res.status}`);
      onremoved(item.id);
    } catch (err) {
      console.error('CheckOff: remove failed', err);
      removeError = t.checkOff.removeError;
      removing = false;
    }
  }

  onMount(() => {
    // Initial focus on the photo picker — it's the first, required step
    // (mirrors AddMemory.svelte).
    fileInput?.focus();

    function onKeydown(e: KeyboardEvent) {
      if (e.key === 'Escape') attemptClose();
    }
    document.addEventListener('keydown', onKeydown);
    return () => document.removeEventListener('keydown', onKeydown);
  });
</script>

<div class="sheet-backdrop" role="presentation" onclick={attemptClose} use:portal>
  <div class="sheet" role="dialog" aria-modal="true" aria-label={t.checkOff.checkOffAria({ title: item.title })} onclick={(e) => e.stopPropagation()}>
    <button type="button" class="close" onclick={attemptClose} disabled={submitting || removing} aria-label={t.bucket.closeAria}>&#10005;</button>
    <span class="check-badge" aria-hidden="true">&#10003;</span>
    <div class="item-title">{item.title}</div>
    <div class="sub">{t.checkOff.doneKeepProof}</div>

    <div class="photo-zone">
      {#if previewUrl}
        <div class="photo-preview">
          <img src={previewUrl} alt="" />
          {#if uploadStatus === 'uploading'}
            <span class="photo-spinner-overlay" aria-hidden="true"><span class="photo-spinner"></span></span>
          {/if}
          <button type="button" class="photo-remove" onclick={removePhoto} aria-label={t.checkOff.removePhotoAria}>&#10005;</button>
        </div>
      {:else}
        <button type="button" class="photo-add" onclick={() => fileInput?.click()}>
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <circle cx="9" cy="10" r="1.6" />
            <path d="m5 19 5-5 3 3 3.5-3.5L21 18" />
          </svg>
          <span class="photo-add-label">{t.checkOff.addPhotoOfMorning}</span>
          <span class="photo-add-sub">{t.checkOff.alsoLandsInMemories}</span>
        </button>
      {/if}
      <input
        bind:this={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        aria-label={t.checkOff.pickProofAria}
        class="visually-hidden"
        onchange={onFileSelected}
      />
    </div>
    {#if uploadStatus === 'error'}
      <div class="upload-error" role="alert">
        <span>{uploadError}</span>
        <button type="button" class="retry" onclick={retryUpload}>{t.checkOff.retry}</button>
      </div>
    {/if}

    <div class="date-field">
      <div class="date-label">{t.checkOff.whenDidItHappen}</div>
      <div class="date-box" onclick={openDatePicker}>
        <span class="date-value nums">{dateLabel(doneOn)}</span>
        {#if fromPhoto}<span class="date-badge">{t.checkOff.fromPhotoCheck}</span>{/if}
        <input
          bind:this={dateInput}
          type="date"
          class="date-input-native"
          value={doneOn}
          onchange={onDateChanged}
          aria-label={t.checkOff.whenDidItHappenAria}
        />
      </div>
      <div class="date-hint">
        {fromPhoto ? t.checkOff.fromPhotoHint : t.checkOff.tapToSetDate}
      </div>
    </div>

    <div class="place-field">
      <div class="place-label-row">
        <label class="date-label" for="checkoff-place">{t.checkOff.placeLabel}</label>
        {#if placeFromPhoto}<span class="date-badge">{t.checkOff.fromPhotoCheck}</span>{/if}
      </div>
      <input
        id="checkoff-place"
        class="place-input"
        type="text"
        bind:value={place}
        oninput={onPlaceInput}
        placeholder={t.checkOff.placePlaceholder}
        maxlength="80"
      />
    </div>

    {#if submitError}
      <div class="error">{submitError}</div>
    {/if}

    <div class="actions">
      <button type="button" class="later-btn" onclick={attemptClose} disabled={submitting}>{t.checkOff.later}</button>
      <button type="button" class="done-btn" disabled={!canSubmit} onclick={submit}>
        {submitting ? t.checkOff.saving : t.checkOff.doneCta}
      </button>
    </div>

    <div class="danger-zone">
    {#if removeError}
      <div class="error">{removeError}</div>
    {/if}
    <button type="button" class="remove-link" onclick={remove} disabled={removing || submitting}>
      {removing ? t.checkOff.removing : t.checkOff.removeDream}
    </button>
    </div>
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
    padding: 30px 26px calc(34px + env(safe-area-inset-bottom));
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: center;
    font-family: var(--font-family-base);
    position: relative;
  }

  @media (min-width: 768px) {
    .sheet {
      border-radius: 20px;
    }
  }

  /* Same corner ✕ as MilestoneDetail.svelte's sheet. */
  .close {
    position: absolute;
    top: 14px;
    right: 14px;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: rgba(243, 233, 241, 0.06);
    border: none;
    color: var(--color-text-secondary);
    font-size: 12px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    font-family: var(--font-family-base);
  }

  .close:hover {
    color: var(--color-text);
  }

  .close:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .check-badge {
    width: 56px;
    height: 56px;
    border-radius: var(--radius-card-xl);
    background: var(--color-lavender);
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: var(--font-weight-black);
    font-size: 26px;
    color: var(--color-on-lavender);
    box-shadow: 0 0 30px rgba(180, 154, 232, 0.45);
    flex: none;
  }

  .item-title {
    font-weight: var(--font-weight-black);
    font-size: 20px;
    color: var(--color-text);
    margin-top: 18px;
    text-align: center;
    line-height: 1.25;
  }

  .sub {
    font-weight: var(--font-weight-medium);
    font-size: 12px;
    color: rgba(243, 233, 241, 0.55);
    margin-top: 8px;
    text-align: center;
  }

  .photo-zone {
    width: 100%;
    margin-top: 20px;
  }

  .photo-add {
    width: 100%;
    height: 170px;
    border-radius: var(--radius-card);
    border: 1.5px dashed var(--color-rose-border-strong);
    background: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    cursor: pointer;
    color: var(--color-rose);
    font-family: var(--font-family-base);
  }

  .photo-add-label {
    font-weight: var(--font-weight-bold);
    font-size: 11px;
    color: var(--color-rose);
  }

  .photo-add-sub {
    font-weight: var(--font-weight-medium);
    font-size: 9.5px;
    color: var(--color-text-muted);
  }

  .photo-preview {
    position: relative;
    width: 100%;
    height: 170px;
    border-radius: var(--radius-card);
    overflow: hidden;
  }

  .photo-preview img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .photo-spinner-overlay {
    position: absolute;
    inset: 0;
    background: rgba(18, 13, 22, 0.45);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .photo-spinner {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    border: 3px solid rgba(243, 233, 241, 0.25);
    border-top-color: var(--color-rose);
    animation: spin 0.8s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .photo-remove {
    position: absolute;
    top: 8px;
    right: 8px;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: rgba(28, 20, 32, 0.75);
    border: none;
    color: var(--color-text);
    font-size: 10px;
    font-weight: var(--font-weight-semibold);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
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
    justify-content: center;
    margin-top: 8px;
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

  .date-field {
    width: 100%;
    margin-top: 12px;
    text-align: left;
  }

  .date-label {
    font-weight: var(--font-weight-bold);
    font-size: 10px;
    letter-spacing: var(--tracking-label);
    text-transform: uppercase;
    color: var(--color-text-secondary);
    margin-bottom: 7px;
  }

  .date-box {
    position: relative;
    background: var(--color-input);
    border: 1px solid var(--color-lavender-border);
    border-radius: var(--radius-input);
    padding: 12px 15px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    cursor: pointer;
  }

  .date-value {
    font-weight: var(--font-weight-bold);
    font-size: 13px;
    color: var(--color-text);
  }

  .place-field {
    width: 100%;
    margin-top: 12px;
    text-align: left;
  }

  .place-label-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .place-label-row .date-label {
    margin-bottom: 7px;
  }

  .place-input {
    width: 100%;
    box-sizing: border-box;
    background: var(--color-input);
    border: 1px solid var(--color-lavender-border);
    border-radius: var(--radius-input);
    padding: 12px 15px;
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-bold);
    font-size: 13px;
    color: var(--color-text);
  }

  .date-badge {
    font-weight: var(--font-weight-semibold);
    font-size: 9px;
    color: var(--color-lavender);
    background: rgba(180, 154, 232, 0.12);
    border-radius: var(--radius-pill);
    padding: 3px 9px;
    white-space: nowrap;
  }

  .date-input-native {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
  }

  .date-hint {
    font-weight: var(--font-weight-medium);
    font-size: 9.5px;
    color: rgba(243, 233, 241, 0.38);
    margin-top: 6px;
  }

  .error {
    width: 100%;
    font-weight: var(--font-weight-semibold);
    font-size: 11px;
    color: var(--color-error);
    text-align: center;
    margin-top: 10px;
  }

  .actions {
    width: 100%;
    display: flex;
    gap: 10px;
    margin-top: 14px;
  }

  .later-btn {
    flex: 1;
    background: rgba(243, 233, 241, 0.05);
    border: 1px solid rgba(243, 233, 241, 0.1);
    border-radius: var(--radius-input);
    padding: 13px;
    text-align: center;
    font-weight: var(--font-weight-bold);
    font-size: 12px;
    color: var(--color-text-secondary);
    cursor: pointer;
    font-family: var(--font-family-base);
  }

  .later-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .done-btn {
    flex: 1;
    background: var(--color-lavender);
    border: none;
    border-radius: var(--radius-input);
    padding: 13px;
    text-align: center;
    font-weight: var(--font-weight-black);
    font-size: 12px;
    color: var(--color-on-lavender);
    cursor: pointer;
    font-family: var(--font-family-base);
  }

  .done-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .danger-zone {
    width: 100%;
    margin-top: 22px;
    padding-top: 14px;
    border-top: 1px solid var(--color-hairline);
    display: flex;
    flex-direction: column;
    align-items: center;
  }

  .danger-zone .error {
    margin: 0 0 8px;
  }

  .remove-link {
    background: none;
    border: none;
    padding: 4px 8px;
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-semibold);
    font-size: 10.5px;
    color: var(--color-text-muted);
    cursor: pointer;
  }

  .remove-link:hover:not(:disabled),
  .remove-link:focus-visible {
    color: var(--color-error);
    text-decoration: underline;
  }

  .remove-link:disabled {
    opacity: 0.5;
    cursor: default;
  }
</style>
