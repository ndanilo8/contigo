<script lang="ts">
  // New letter compose sheet (design #5d). Fields top-to-bottom match the
  // mockup: title, words, photo attachments, "opens on" shortcuts, seal
  // button. Opens-on shortcuts compute an explicit ISO instant CLIENT-side
  // (README task brief: "shortcuts computed CLIENT-side; send explicit
  // ISO") via src/lib/dates.ts's zonedInstant/wallClock — the server only
  // ever sees a plain `opens_at` ISO string, never a symbolic "her
  // birthday" it would have to resolve itself.
  import { onMount } from 'svelte';
  import { wallClock, zonedInstant, nextAnnualOccurrence } from '../../lib/dates';
  import { daysLeft } from '../../lib/letters';
  import { portal } from '../../lib/portal';
  import SealAnimation from './SealAnimation.svelte';
  import type { SafeCouple, SafePartner } from '../../lib/safe';
  import { t } from '../../lib/i18n';

  interface Props {
    me: SafePartner;
    partners: SafePartner[];
    couple: SafeCouple;
    onclose: () => void;
    /** Fired once the seal animation finishes — the parent refetches the
     *  list and closes the sheet. */
    onsealed: () => void;
  }

  const { me, partners, couple, onclose, onsealed }: Props = $props();

  const otherPartner = $derived(partners.find((p) => p.id !== me.id) ?? me);

  function ymdInstant(ymd: string, tz: string): Date {
    const [y, m, d] = ymd.split('-').map(Number);
    return zonedInstant(y, m, d, 0, 0, 0, tz);
  }

  // Anchor-tz calendar-date label, NOT raw UTC components: a midnight
  // instant in a UTC+ tz like Europe/Berlin reads as the previous calendar
  // day under getUTCMonth()/getUTCDate() (found live during Playwright
  // verification: "tomorrow, anchor-tz midnight" displayed as "today").
  function dateLabel(d: Date): string {
    const w = wallClock(d, couple.anchorTz);
    return `${t.months[w.m - 1]} ${w.d}`;
  }

  const now = new Date();
  const birthdayInstant = $derived(nextAnnualOccurrence(otherPartner.birthday, now, couple.anchorTz));
  const reunionInstant = $derived.by(() => {
    if (!couple.nextReunion) return null;
    const instant = ymdInstant(couple.nextReunion, couple.anchorTz);
    return instant.getTime() > now.getTime() ? instant : null;
  });

  // Earliest selectable date for the native <input type="date"> picker — a
  // client-side nicety only (the server, via src/lib/letters.ts
  // createLetter(), is the actual authority on "must be strictly future").
  const minPickDate = $derived.by(() => {
    const w = wallClock(now, couple.anchorTz);
    const todayMidnight = zonedInstant(w.y, w.m, w.d, 0, 0, 0, couple.anchorTz);
    const tomorrow = wallClock(new Date(todayMidnight.getTime() + 86_400_000), couple.anchorTz);
    return `${tomorrow.y}-${String(tomorrow.m).padStart(2, '0')}-${String(tomorrow.d).padStart(2, '0')}`;
  });

  type Shortcut = 'birthday' | 'reunion' | 'pick';
  let shortcut = $state<Shortcut>('birthday');
  let pickedDate = $state(''); // <input type="date"> value, YYYY-MM-DD

  const opensAt = $derived.by((): Date | null => {
    if (shortcut === 'birthday') return birthdayInstant;
    if (shortcut === 'reunion') return reunionInstant;
    if (!pickedDate) return null;
    return ymdInstant(pickedDate, couple.anchorTz);
  });

  let title = $state('');
  let body = $state('');
  let photos = $state<{ key: string; thumbKey: string }[]>([]);
  let uploading = $state(false);
  let submitting = $state(false);
  let error = $state<string | null>(null);
  let fileInput: HTMLInputElement | undefined;
  let titleInputEl: HTMLInputElement | undefined;

  let sealed = $state<{ title: string; opensAtLabel: string } | null>(null);

  // TODO(letters): a photo uploaded here (POST /api/upload) is written to R2
  // immediately, but if the user removes it before sealing, or abandons the
  // sheet entirely (cancel/Escape/backdrop), that object is never deleted —
  // there's no reference to it anywhere once it's not in `photos`. Needs a
  // cleanup pass (e.g. an orphan sweep keyed off objects with no matching
  // `letter.photos` entry) once a task owns storage housekeeping generally;
  // out of scope for this component alone.
  async function onFilesSelected(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = ''; // allow re-selecting the same file later
    if (files.length === 0) return;

    uploading = true;
    error = null;
    try {
      for (const file of files) {
        const form = new FormData();
        form.set('photo', file);
        try {
          const res = await fetch('/api/upload', { method: 'POST', body: form });
          if (!res.ok) {
            error = t.letters.compose.photoUploadFailed;
            continue;
          }
          const { key, thumbKey } = await res.json();
          photos = [...photos, { key, thumbKey }];
        } catch (err) {
          // Network failure (offline, connection dropped mid-upload, ...) —
          // caught per-file so one bad upload doesn't abort the rest of a
          // multi-select, and so this never surfaces as an unhandled
          // promise rejection.
          console.error('Compose: photo upload failed', err);
          error = t.letters.compose.photoUploadFailedNetwork;
        }
      }
    } finally {
      uploading = false;
    }
  }

  function removePhoto(key: string) {
    photos = photos.filter((p) => p.key !== key);
  }

  /** Dismisses the sheet, but guards against silently discarding real
   *  content: if the user has typed a title or words, confirm first. Shared
   *  by the backdrop click, the cancel button, and Escape so all three
   *  dismiss paths agree. */
  function attemptClose() {
    // Once the POST succeeded (or is in flight) the letter is no longer
    // discardable — Escape/backdrop during the ~1.6s seal ceremony must not
    // pop a misleading "discard?" confirm or skip the onsealed() refresh.
    if (sealed || submitting) return;
    if (title.trim().length > 0 || body.trim().length > 0) {
      if (!window.confirm(t.letters.compose.discardConfirm)) return;
    }
    onclose();
  }

  onMount(() => {
    // Initial focus on the title field — the first thing a screen reader
    // user or keyboard user should land on when the sheet opens.
    titleInputEl?.focus();

    function onKeydown(e: KeyboardEvent) {
      if (e.key === 'Escape') attemptClose();
    }
    document.addEventListener('keydown', onKeydown);
    return () => document.removeEventListener('keydown', onKeydown);
  });

  // Server validation codes (src/lib/letters.ts ValidationError /
  // src/pages/api/letters/index.ts) mapped to copy a person can act on,
  // instead of the raw machine code — see t.letters.compose.errors.
  const canSubmit = $derived(title.trim().length > 0 && body.trim().length > 0 && opensAt !== null && !submitting && !uploading);

  async function submit() {
    if (!canSubmit || !opensAt) return;
    submitting = true;
    error = null;
    try {
      const res = await fetch('/api/letters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title.trim(), body: body.trim(), opens_at: opensAt.toISOString(), photos }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const code: string | undefined = data.error;
        const errors = t.letters.compose.errors;
        error = (code && (errors as Record<string, string>)[code]) || errors.default;
        submitting = false;
        return;
      }
      // Show the seal ceremony (#10a) before handing back to the list.
      sealed = { title: title.trim(), opensAtLabel: dateLabel(opensAt) };
    } catch {
      error = t.common.networkError;
      submitting = false;
    }
  }

  function onSealAnimDone() {
    submitting = false;
    sealed = null;
    onsealed();
  }
</script>

<div class="sheet-backdrop" role="presentation" onclick={attemptClose} use:portal>
  <div class="sheet" role="dialog" aria-modal="true" aria-label={t.letters.compose.title} onclick={(e) => e.stopPropagation()}>
    <div class="head">
      <span class="head-title">{t.letters.compose.title}</span>
      <button type="button" class="cancel" onclick={attemptClose}>{t.letters.compose.cancel}</button>
    </div>

    <div class="field">
      <label class="label" for="letter-title">{t.letters.compose.titleFieldLabel}</label>
      <input
        id="letter-title"
        class="input"
        type="text"
        bind:value={title}
        bind:this={titleInputEl}
        placeholder={t.letters.compose.titlePlaceholder}
        maxlength="80"
      />
    </div>

    <div class="field">
      <label class="label" for="letter-body">{t.letters.compose.wordsFieldLabel}</label>
      <textarea id="letter-body" class="input textarea" bind:value={body} placeholder={t.letters.compose.wordsPlaceholder} rows="5"
      ></textarea>
    </div>

    <div class="attach-row">
      {#each photos as p (p.key)}
        <div class="thumb">
          <img src="/api/img/{p.thumbKey}" alt="" />
          <button type="button" class="remove" onclick={() => removePhoto(p.key)} aria-label={t.letters.compose.removePhotoAria}>✕</button>
        </div>
      {/each}
      <button type="button" class="attach-add" onclick={() => fileInput?.click()} disabled={uploading}>
        <span class="plus">{uploading ? '…' : '+'}</span>
        <span class="attach-label">{t.letters.compose.attachPhotoLabel}</span>
      </button>
      <input
        bind:this={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        multiple
        aria-label={t.letters.compose.attachPhotoAria}
        class="visually-hidden"
        onchange={onFilesSelected}
      />
    </div>

    <div class="field">
      <div class="label" id="opens-on-label">{t.letters.compose.opensOnLabel}</div>
      <div class="shortcuts" role="group" aria-labelledby="opens-on-label">
        <button
          type="button"
          class="shortcut"
          class:shortcut--active={shortcut === 'birthday'}
          onclick={() => (shortcut = 'birthday')}
        >
          {t.letters.compose.birthdayShortcut({ gender: otherPartner.gender })}<br /><span class="shortcut-date"
            >{dateLabel(birthdayInstant)}</span
          >
        </button>
        <button
          type="button"
          class="shortcut"
          class:shortcut--active={shortcut === 'reunion'}
          disabled={!reunionInstant}
          onclick={() => (shortcut = 'reunion')}
        >
          {t.letters.compose.reunionShortcut}<br /><span class="shortcut-date">{reunionInstant ? dateLabel(reunionInstant) : '—'}</span>
        </button>
        <button
          type="button"
          class="shortcut"
          class:shortcut--active={shortcut === 'pick'}
          onclick={() => (shortcut = 'pick')}
        >
          {t.letters.compose.pickDateShortcut}<br />
          {#if shortcut === 'pick'}
            <input
              type="date"
              class="date-input"
              bind:value={pickedDate}
              min={minPickDate}
              aria-label={t.letters.compose.pickADateAria}
              onclick={(e) => e.stopPropagation()}
            />
          {:else}
            <span class="shortcut-date">…</span>
          {/if}
        </button>
      </div>
    </div>

    {#if error}
      <div class="error">{error}</div>
    {/if}

    <button type="button" class="seal-btn" disabled={!canSubmit} onclick={submit}>
      {t.letters.compose.sealBtn({ until: opensAt ? dateLabel(opensAt) : null })}
    </button>
    <div class="hint">{t.letters.compose.sealHint}</div>
  </div>
</div>

{#if sealed}
  <SealAnimation
    variant="seal"
    title={t.letters.compose.sealedTitle({ date: sealed.opensAtLabel })}
    subtitle={opensAt ? t.letters.compose.opensInDays({ n: daysLeft(opensAt.toISOString(), new Date()) }) : ''}
    ondone={onSealAnimDone}
  />
{/if}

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
    line-height: 1.7;
    resize: vertical;
    min-height: 110px;
  }

  .attach-row {
    display: flex;
    gap: 9px;
    flex-wrap: wrap;
  }

  .thumb {
    position: relative;
    width: 74px;
    height: 60px;
    border-radius: 10px;
    overflow: hidden;
    flex: none;
  }

  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .remove {
    position: absolute;
    top: 3px;
    right: 3px;
    width: 16px;
    height: 16px;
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
    width: 74px;
    height: 60px;
    border-radius: 10px;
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

  .attach-add:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .plus {
    font-weight: var(--font-weight-regular);
    font-size: 17px;
    color: var(--color-rose);
    line-height: 1;
  }

  .attach-label {
    font-weight: var(--font-weight-bold);
    font-size: 8px;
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

  .shortcuts {
    display: flex;
    gap: 8px;
  }

  .shortcut {
    flex: 1;
    background: var(--color-input);
    border: 1px solid var(--color-hairline);
    border-radius: 11px;
    padding: 10px 6px;
    text-align: center;
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-bold);
    font-size: 11px;
    color: rgba(243, 233, 241, 0.55);
    cursor: pointer;
  }

  .shortcut:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .shortcut--active {
    background: rgba(233, 143, 177, 0.12);
    border: 1.5px solid var(--color-rose-border-strong);
    color: var(--color-text);
  }

  .shortcut-date {
    font-weight: var(--font-weight-semibold);
    font-size: 9px;
    color: var(--color-text-muted);
  }

  .shortcut--active .shortcut-date {
    color: var(--color-rose);
  }

  .date-input {
    margin-top: 4px;
    font-family: var(--font-family-base);
    font-size: 10px;
    background: var(--color-dropdown);
    color: var(--color-text);
    border: 1px solid var(--color-hairline);
    border-radius: 6px;
    padding: 3px 4px;
    width: 100%;
    box-sizing: border-box;
  }

  .error {
    font-weight: var(--font-weight-semibold);
    font-size: 11px;
    color: var(--color-error);
    text-align: center;
  }

  .seal-btn {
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

  .seal-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .hint {
    font-weight: var(--font-weight-medium);
    font-size: 10.5px;
    color: rgba(243, 233, 241, 0.38);
    text-align: center;
  }
</style>
