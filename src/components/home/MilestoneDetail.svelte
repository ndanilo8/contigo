<script lang="ts">
  // Milestone detail modal — design_handoff_contigo/Contigo Mockups.dc.html
  // #3d "Tapped — the day, its photo, your words" (grepped verbatim: header
  // "Together · sep 18, 2023", 190px photo with a bottom gradient overlay,
  // caption paragraph, "change photo" / "edit words" pill row) for the LIT
  // view. No mockup shows the unlit/"set it" flow at all — owner feedback
  // during live testing was that unlit stations (engaged/married) had no
  // way to ever be lit from the UI, so that form below is house-style
  // copy/layout (mirrors Compose.svelte's field conventions), not ported
  // from a screen.
  //
  // Mounted by Milestones.svelte for ANY station now, lit or unlit — the
  // `{#if date}` split near the bottom of the template is what LIT vs.
  // "set it" actually renders. `date` is allowed to change *while this
  // component stays mounted*: saving the set-it form, or editing an
  // already-lit date, both PATCH and hand the fresh row back via
  // `onupdated()`, which flows straight back into this component's `date`
  // prop — that's what flips the view from "set it" to lit without a
  // remount, so anything derived from `date` has to be a $derived, not a
  // plain const computed once at the top.
  //
  // Rendered via use:portal, not inline: Home.svelte's pane sits inside
  // Shell.svelte's `.track`, which carries an inline `transform` for the
  // swipe mechanic — see src/lib/portal.ts's header comment for why a
  // naive `position: fixed` overlay here would render off-screen on every
  // pane except Home.
  import { onMount } from 'svelte';
  import { wallClock, zonedInstant } from '../../lib/dates';
  import { portal } from '../../lib/portal';
  import type { SafeCouple } from '../../lib/safe';
  import { t } from '../../lib/i18n';

  type MilestoneKind = 'together' | 'engaged' | 'married';

  interface MilestoneRow {
    kind: MilestoneKind;
    date: string | null;
    caption: string | null;
    photoUrl: string | null;
  }

  interface Props {
    kind: MilestoneKind;
    /** Title Case, e.g. "Together" — computed once by Milestones.svelte's
     *  KIND_LABEL so this file doesn't keep a second copy of that map. */
    label: string;
    /** YYYY-MM-DD, or null for an unlit station — Milestones.svelte now
     *  opens this modal for a tap on EITHER kind of station (owner
     *  feedback: unlit ones need a way to ever get lit). */
    date: string | null;
    caption: string | null;
    photoUrl: string | null;
    couple: SafeCouple;
    onclose: () => void;
    /** Fired with the server's fresh row after a successful PATCH, so the
     *  parent's list stays in sync without a second GET. */
    onupdated: (row: MilestoneRow) => void;
  }

  const { kind, label, date, caption, photoUrl, couple, onclose, onupdated }: Props = $props();

  // Mirrors src/pages/api/milestones.ts's isValidCalendarDate — a small,
  // deliberate duplicate (same reasoning as this file's date-formatting
  // helpers already not being shared across components): the server stays
  // the actual authority, this is only a same-tick UI nicety so a bad
  // paste doesn't round-trip to the server before the person sees an
  // error.
  const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
  function isValidCalendarDate(s: string): boolean {
    if (!DATE_PATTERN.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }

  // "today" in the couple's anchor tz, not the browser's local tz — the
  // `max` bound on every date input here (a milestone can't be dated into
  // the future). Computed once: this modal is short-lived (a fresh
  // instance per open — see Milestones.svelte's `{#if selected}`), so it
  // doesn't need to tick.
  const todayYmd = (() => {
    const w = wallClock(new Date(), couple.anchorTz);
    return `${w.y}-${String(w.m).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`;
  })();

  // "sep 18, 2023" (#3d's header date) — a plain calendar date has no
  // instant of its own, so this round-trips through zonedInstant/wallClock
  // at anchor-tz midnight purely to reuse the app's one dates.ts formatter
  // idiom (CountdownCards.svelte does the same for couple.nextReunion)
  // rather than hand-rolling a second YYYY-MM-DD parser here.
  function formatDate(d: string): string {
    const [y, m, dd] = d.split('-').map(Number);
    const instant = zonedInstant(y, m, dd, 0, 0, 0, couple.anchorTz);
    const w = wallClock(instant, couple.anchorTz);
    return `${t.months[w.m - 1]} ${w.d}, ${w.y}`;
  }

  const formattedDate = $derived(date ? formatDate(date) : '');

  // The `anchorTz`-side city name for the photo overlay's "HH:MM ·
  // CITY" style line (#3d) — derived from the IANA zone id itself
  // (`Europe/Berlin` -> `Berlin`) rather than looked up from `partners`:
  // `couple.anchorTz` is *defined* as the anchor partner's own zone
  // (README §Design Tokens / seed data), so the zone id's own place
  // segment already names the right city without this component needing
  // the partner list at all.
  function cityFromTz(tz: string): string {
    const place = tz.split('/').pop() ?? tz;
    return place.replace(/_/g, ' ').toUpperCase();
  }

  // #3d's photo overlay shows a specific clock time only for "together"
  // (the couple's anchor moment) — that instant lives on `couple.togetherSinceUtc`,
  // a different table/column than this row's own `milestone.date` (which
  // is date-only, see src/db/schema.ts, and has no time-of-day to show
  // for "engaged"/"married" — those keep the date-only overlay instead of
  // a fabricated time).
  const overlayLabel = $derived.by(() => {
    if (!date) return '';
    if (kind === 'together') {
      const since = new Date(couple.togetherSinceUtc);
      const w = wallClock(since, couple.anchorTz);
      const hh = String(w.hh).padStart(2, '0');
      const mm = String(w.mm).padStart(2, '0');
      return `${hh}:${mm} · ${cityFromTz(couple.anchorTz)}`;
    }
    const [y, m, dd] = date.split('-');
    return `${t.months[Number(m) - 1].toUpperCase()} ${dd}, ${y}`;
  });

  // ---- lit view: edit words ----
  let editingWords = $state(false);
  let wordsDraft = $state(caption ?? '');
  let savingWords = $state(false);
  let wordsError = $state<string | null>(null);

  function startEditingWords() {
    wordsDraft = caption ?? '';
    wordsError = null;
    editingWords = true;
  }

  function cancelEditingWords() {
    editingWords = false;
    wordsError = null;
  }

  async function saveWords() {
    savingWords = true;
    wordsError = null;
    try {
      const res = await fetch('/api/milestones', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, caption: wordsDraft.trim() }),
      });
      if (!res.ok) {
        wordsError = t.milestones.couldNotSaveTryAgain;
        return;
      }
      const updated = await res.json();
      onupdated(updated);
      editingWords = false;
    } catch {
      wordsError = t.milestones.networkErrorTryAgain;
    } finally {
      savingWords = false;
    }
  }

  // ---- lit view: edit date (engaged/married only — "together" derives
  // from couple.togetherSinceUtc and isn't editable here, see the
  // together-note in the template). ----
  let editingDate = $state(false);
  let dateEditDraft = $state(date ?? '');
  let savingDate = $state(false);
  let dateEditError = $state<string | null>(null);

  function startEditDate() {
    dateEditDraft = date ?? '';
    dateEditError = null;
    editingDate = true;
  }

  function cancelEditDate() {
    editingDate = false;
    dateEditError = null;
  }

  async function saveEditDate() {
    if (!dateEditDraft || !isValidCalendarDate(dateEditDraft)) {
      dateEditError = t.milestones.pickValidDate;
      return;
    }
    savingDate = true;
    dateEditError = null;
    try {
      const res = await fetch('/api/milestones', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, date: dateEditDraft }),
      });
      if (!res.ok) {
        dateEditError = t.milestones.couldNotSaveTryAgain;
        return;
      }
      const updated = await res.json();
      onupdated(updated);
      editingDate = false;
    } catch {
      dateEditError = t.milestones.networkErrorTryAgain;
    } finally {
      savingDate = false;
    }
  }

  // ---- lit view: change photo ----
  let uploadingPhoto = $state(false);
  let photoError = $state<string | null>(null);
  let fileInput: HTMLInputElement | undefined;

  async function onPhotoSelected(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // allow re-selecting the same file later
    if (!file) return;

    uploadingPhoto = true;
    photoError = null;
    try {
      const form = new FormData();
      form.set('photo', file);
      const uploadRes = await fetch('/api/upload', { method: 'POST', body: form });
      if (!uploadRes.ok) {
        photoError = t.milestones.photoFailedToUpload;
        return;
      }
      const { key } = await uploadRes.json();
      const patchRes = await fetch('/api/milestones', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, photoKey: key }),
      });
      if (!patchRes.ok) {
        photoError = t.milestones.couldNotSavePhoto;
        return;
      }
      const updated = await patchRes.json();
      onupdated(updated);
    } catch {
      photoError = t.milestones.networkErrorTryAgain;
    } finally {
      uploadingPhoto = false;
    }
  }

  // ---- unlit view: "set it" form ----
  let setDateDraft = $state('');
  let setWordsDraft = $state('');
  let setPhotoKey = $state<string | null>(null);
  let setPhotoPreviewUrl = $state<string | null>(null);
  let savingSet = $state(false);
  let setError = $state<string | null>(null);
  let setFileInput: HTMLInputElement | undefined;

  // Uploads immediately (to get a real R2 key + preview), but only
  // STAGES it — the milestone row isn't touched until "light it up"
  // sends one combined PATCH with date + caption + photoKey together.
  // Staging rather than an immediate per-field PATCH (unlike the lit
  // view's change-photo above) avoids ever writing a photo onto a still-
  // unlit row, which would be its own small "half-lit" state nothing else
  // in this feature expects.
  async function onSetPhotoSelected(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    uploadingPhoto = true;
    photoError = null;
    try {
      const form = new FormData();
      form.set('photo', file);
      const res = await fetch('/api/upload', { method: 'POST', body: form });
      if (!res.ok) {
        photoError = t.milestones.photoFailedToUpload;
        return;
      }
      const { key } = await res.json();
      setPhotoKey = key;
      setPhotoPreviewUrl = `/api/img/${key}`;
    } catch {
      photoError = t.milestones.networkErrorTryAgain;
    } finally {
      uploadingPhoto = false;
    }
  }

  // TODO(milestones): a photo staged here (POST /api/upload already wrote
  // it to R2) but then removed, or never saved at all because the whole
  // form was cancelled, has no reference anywhere and is never cleaned up
  // — the same known gap Compose.svelte documents for its own attachment
  // uploads. Needs a general orphan-upload sweep, not a per-caller fix.
  function clearSetPhoto() {
    setPhotoKey = null;
    setPhotoPreviewUrl = null;
  }

  function isSetFormDirty(): boolean {
    return setDateDraft !== '' || setWordsDraft.trim().length > 0 || setPhotoKey !== null;
  }

  /** Backdrop click / close button / Escape / the form's own "cancel" all
   *  funnel through here, mirroring Compose.svelte's attemptClose(): only
   *  the unlit "set it" form has anything discardable, so that's the only
   *  case that needs a confirm guard — the lit view's edit-words/edit-date
   *  sub-forms stay simple (no guard), same as before this change. */
  function handleClose() {
    if (!date && isSetFormDirty()) {
      if (!window.confirm(t.milestones.discardConfirm)) return;
    }
    onclose();
  }

  async function saveSetForm() {
    if (!setDateDraft || !isValidCalendarDate(setDateDraft)) {
      setError = t.milestones.pickADate;
      return;
    }
    savingSet = true;
    setError = null;
    try {
      const patchBody: Record<string, unknown> = { kind, date: setDateDraft };
      if (setWordsDraft.trim()) patchBody.caption = setWordsDraft.trim();
      if (setPhotoKey) patchBody.photoKey = setPhotoKey;
      const res = await fetch('/api/milestones', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patchBody),
      });
      if (!res.ok) {
        setError = t.milestones.couldNotSaveTryAgain;
        return;
      }
      const updated = await res.json();
      // No local "switch to lit view" needed: `date` is a prop, and
      // `updated.date` flowing back through the parent's `rows` is what
      // actually flips the `{#if date}` branch below — see the file
      // header comment.
      onupdated(updated);
    } catch {
      setError = t.milestones.networkErrorTryAgain;
    } finally {
      savingSet = false;
    }
  }

  onMount(() => {
    function onKeydown(e: KeyboardEvent) {
      if (e.key === 'Escape') handleClose();
    }
    document.addEventListener('keydown', onKeydown);
    return () => document.removeEventListener('keydown', onKeydown);
  });
</script>

<div class="backdrop" role="presentation" onclick={handleClose} use:portal>
  <div class="modal" role="dialog" aria-modal="true" aria-label={t.milestones.modalAriaLabel({ label })} onclick={(e) => e.stopPropagation()}>
    <div class="head">
      <span class="title">
        {label}
        {#if date && !editingDate}
          <span class="title-date">· {formattedDate}</span>
          {#if kind !== 'together'}
            <button type="button" class="edit-date-btn" onclick={startEditDate} aria-label={t.milestones.editDateAria}>✎</button>
          {/if}
        {/if}
      </span>
      <button type="button" class="close" onclick={handleClose} aria-label={t.milestones.closeAria}>✕</button>
    </div>

    {#if editingDate}
      <div class="date-edit">
        <input type="date" class="date-edit-input" bind:value={dateEditDraft} max={todayYmd} />
        {#if dateEditError}<div class="error">{dateEditError}</div>{/if}
        <div class="date-edit-actions">
          <button type="button" class="btn btn--ghost" onclick={cancelEditDate} disabled={savingDate}>{t.milestones.cancel}</button>
          <button type="button" class="btn btn--rose" onclick={saveEditDate} disabled={savingDate}>{savingDate ? t.milestones.saving : t.milestones.save}</button>
        </div>
      </div>
    {/if}

    {#if kind === 'together' && date}
      <p class="together-note">{t.milestones.togetherNote}</p>
    {/if}

    {#if date}
      <div class="photo">
        {#if photoUrl}
          <img src={photoUrl} alt={label} />
        {:else}
          <div class="photo-placeholder" aria-hidden="true"></div>
        {/if}
        <div class="photo-overlay">{overlayLabel}</div>
      </div>

      {#if editingWords}
        <div class="words-edit">
          <textarea class="words-input" bind:value={wordsDraft} rows="4" placeholder={t.milestones.wordsPlaceholder}
          ></textarea>
          {#if wordsError}<div class="error">{wordsError}</div>{/if}
          <div class="words-actions">
            <button type="button" class="btn btn--ghost" onclick={cancelEditingWords} disabled={savingWords}>{t.milestones.cancel}</button>
            <button type="button" class="btn btn--rose" onclick={saveWords} disabled={savingWords}>{savingWords ? t.milestones.saving : t.milestones.save}</button>
          </div>
        </div>
      {:else}
        <p class="words-text">{caption || t.milestones.noWordsYet}</p>

        <div class="actions">
          <button type="button" class="btn btn--change-photo" onclick={() => fileInput?.click()} disabled={uploadingPhoto}>
            {uploadingPhoto ? t.milestones.uploading : t.milestones.changePhoto}
          </button>
          <button type="button" class="btn btn--edit-words" onclick={startEditingWords}>{t.milestones.editWords}</button>
        </div>
        {#if photoError}<div class="error">{photoError}</div>{/if}
      {/if}

      <input
        bind:this={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        class="visually-hidden"
        aria-label={t.milestones.changePhoto}
        onchange={onPhotoSelected}
      />
    {:else}
      <div class="set-form">
        <p class="set-heading">{t.milestones.whenDidItHappen}</p>

        <div class="field">
          <label class="field-label" for="milestone-set-date">{t.milestones.dateFieldLabel}</label>
          <input id="milestone-set-date" class="date-input" type="date" bind:value={setDateDraft} max={todayYmd} />
        </div>

        <div class="field">
          <label class="field-label" for="milestone-set-words">{t.milestones.wordsFieldLabelOptional}</label>
          <textarea
            id="milestone-set-words"
            class="words-input"
            bind:value={setWordsDraft}
            rows="4"
            placeholder={t.milestones.wordsPlaceholder}
          ></textarea>
        </div>

        <div class="field">
          <span class="field-label" id="milestone-set-photo-label">{t.milestones.photoFieldLabelOptional}</span>
          {#if setPhotoPreviewUrl}
            <div class="set-photo-preview">
              <img src={setPhotoPreviewUrl} alt="" />
              <button type="button" class="remove-photo" onclick={clearSetPhoto} aria-label={t.milestones.removePhotoAria}>✕</button>
            </div>
          {:else}
            <button
              type="button"
              class="btn btn--change-photo"
              aria-labelledby="milestone-set-photo-label"
              onclick={() => setFileInput?.click()}
              disabled={uploadingPhoto}
            >
              {uploadingPhoto ? t.milestones.uploading : t.milestones.addPhoto}
            </button>
          {/if}
        </div>

        {#if photoError}<div class="error">{photoError}</div>{/if}
        {#if setError}<div class="error">{setError}</div>{/if}

        <div class="set-actions">
          <button type="button" class="btn btn--ghost" onclick={handleClose} disabled={savingSet}>{t.milestones.cancel}</button>
          <button type="button" class="btn btn--rose btn--wide" onclick={saveSetForm} disabled={savingSet || !setDateDraft}>
            {savingSet ? t.milestones.lightingItUp : t.milestones.lightItUp}
          </button>
        </div>
      </div>

      <input
        bind:this={setFileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        class="visually-hidden"
        aria-label={t.milestones.addPhoto}
        onchange={onSetPhotoSelected}
      />
    {/if}
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgba(18, 13, 22, 0.6);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    box-sizing: border-box;
    z-index: 40;
  }

  .modal {
    width: 100%;
    max-width: 360px;
    max-height: 92dvh;
    overflow-y: auto;
    background: var(--color-bg);
    border: 1px solid var(--color-lavender-border-strong);
    border-radius: var(--radius-card-xl);
    padding: 20px;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 13px;
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .title {
    font-weight: var(--font-weight-black);
    font-size: var(--font-size-body-lg);
    color: var(--color-text);
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .title-date {
    font-weight: var(--font-weight-semibold);
    font-size: 12px;
    color: var(--color-text-secondary);
  }

  .edit-date-btn {
    width: 18px;
    height: 18px;
    flex: none;
    border-radius: 50%;
    background: rgba(243, 233, 241, 0.06);
    border: none;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 9px;
    color: var(--color-text-secondary);
    cursor: pointer;
    font-family: var(--font-family-base);
    padding: 0;
  }

  .close {
    width: 26px;
    height: 26px;
    flex: none;
    border-radius: 50%;
    background: rgba(243, 233, 241, 0.06);
    border: none;
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: var(--font-weight-semibold);
    font-size: 12px;
    color: var(--color-text-secondary);
    cursor: pointer;
    font-family: var(--font-family-base);
  }

  .together-note {
    font-weight: var(--font-weight-medium);
    font-size: 11px;
    color: var(--color-text-secondary);
    margin: -6px 0 0;
  }

  .date-edit {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .date-edit-input {
    width: 100%;
    box-sizing: border-box;
    background: var(--color-input);
    border: 1px solid var(--color-hairline);
    border-radius: var(--radius-input);
    padding: 10px 12px;
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-bold);
    font-size: 13px;
    color: var(--color-text);
  }

  .date-edit-actions {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
  }

  .photo {
    position: relative;
    height: 190px;
    border-radius: var(--radius-card-sm);
    overflow: hidden;
    flex: none;
  }

  .photo img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .photo-placeholder {
    width: 100%;
    height: 100%;
    background: repeating-linear-gradient(45deg, #2b1f31 0 10px, #332538 10px 20px);
  }

  .photo-overlay {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    padding: 26px 12px 9px;
    background: linear-gradient(180deg, transparent, rgba(20, 12, 26, 0.85));
    font-weight: var(--font-weight-bold);
    font-size: 10px;
    letter-spacing: 0.06em;
    color: var(--color-text);
  }

  .words-text {
    font-weight: var(--font-weight-regular);
    font-size: var(--font-size-body-sm);
    line-height: 1.7;
    color: rgba(243, 233, 241, 0.8);
    margin: 0;
  }

  .words-edit {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .words-input {
    width: 100%;
    box-sizing: border-box;
    background: var(--color-input);
    border: 1px solid var(--color-hairline);
    border-radius: var(--radius-input);
    padding: 10px 12px;
    font-family: var(--font-family-base);
    font-size: var(--font-size-body-sm);
    color: var(--color-text);
    resize: vertical;
  }

  .words-actions {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
  }

  .actions {
    display: flex;
    gap: 8px;
  }

  .btn {
    flex: 1;
    border-radius: var(--radius-card-sm);
    padding: 10px;
    text-align: center;
    font-weight: var(--font-weight-bold);
    font-size: var(--font-size-label-lg);
    font-family: var(--font-family-base);
    border: none;
    cursor: pointer;
  }

  .btn:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .btn--change-photo {
    background: rgba(243, 233, 241, 0.05);
    border: 1px solid var(--color-hairline);
    color: var(--color-text-secondary);
  }

  .btn--edit-words {
    background: rgba(233, 143, 177, 0.1);
    border: 1px solid var(--color-rose-border);
    color: var(--color-rose);
  }

  .btn--ghost {
    flex: none;
    background: none;
    border: 1px solid var(--color-hairline);
    color: var(--color-text-secondary);
    padding: 8px 14px;
  }

  .btn--rose {
    flex: none;
    background: var(--color-rose);
    color: var(--color-on-rose);
    padding: 8px 14px;
    letter-spacing: var(--tracking-button-sm);
    text-transform: uppercase;
  }

  .btn--wide {
    flex: 1;
  }

  .error {
    font-weight: var(--font-weight-semibold);
    font-size: 11px;
    color: var(--color-error);
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }

  .set-form {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .set-heading {
    font-weight: var(--font-weight-bold);
    font-size: 14px;
    color: var(--color-text);
    margin: 0;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .field-label {
    font-weight: var(--font-weight-bold);
    font-size: 10px;
    letter-spacing: var(--tracking-label);
    text-transform: uppercase;
    color: var(--color-text-secondary);
  }

  .date-input {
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

  .set-photo-preview {
    position: relative;
    width: 100%;
    height: 120px;
    border-radius: var(--radius-card-sm);
    overflow: hidden;
  }

  .set-photo-preview img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .remove-photo {
    position: absolute;
    top: 8px;
    right: 8px;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: rgba(28, 20, 32, 0.75);
    border: none;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    color: var(--color-text);
    cursor: pointer;
  }

  .set-actions {
    display: flex;
    gap: 8px;
  }
</style>
