<script lang="ts">
  // Change a sealed letter's opening date. Opened from the date chip on a
  // sealed row the logged-in partner wrote (LetterCard.svelte); the server
  // (src/lib/letters.ts rescheduleLetter()) is the authority on who may do
  // this and to which dates — this sheet only collects the new day.
  //
  // No mockup covers this (the handoff has compose and unseal only), so it
  // reuses Compose.svelte's sheet/field/button recipe and its date math: a
  // picked YYYY-MM-DD means midnight of that day in the couple's anchor
  // tz, sent as an explicit ISO instant.
  import { onMount } from 'svelte';
  import { wallClock, zonedInstant } from '../../lib/dates';
  import { portal } from '../../lib/portal';
  import type { SealedLetter } from '../../lib/letters';
  import { t } from '../../lib/i18n';

  interface Props {
    letter: SealedLetter;
    anchorTz: string;
    onclose: () => void;
    /** Fired after the server accepted the new date. */
    onsaved: () => void;
  }

  const { letter, anchorTz, onclose, onsaved }: Props = $props();

  function ymd(d: Date): string {
    const w = wallClock(d, anchorTz);
    return `${w.y}-${String(w.m).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`;
  }

  function dateLabel(d: Date): string {
    const w = wallClock(d, anchorTz);
    return `${t.months[w.m - 1]} ${w.d}, ${w.y}`;
  }

  const currentYmd = ymd(new Date(letter.opensAt));
  // Earliest pickable day: tomorrow in the anchor tz (today's midnight has
  // already passed, and the server requires a strictly future instant).
  // Noon + 24h, then back to a calendar date, so a DST-shortened or
  // -lengthened day can't skip or repeat one.
  const now = new Date();
  const today = wallClock(now, anchorTz);
  const minDate = ymd(new Date(zonedInstant(today.y, today.m, today.d, 12, 0, 0, anchorTz).getTime() + 86_400_000));

  let picked = $state(currentYmd);
  let saving = $state(false);
  let error = $state<string | null>(null);
  let dateInputEl: HTMLInputElement | undefined;

  const canSave = $derived(!!picked && picked !== currentYmd && picked >= minDate && !saving);

  async function save() {
    if (!canSave) return;
    saving = true;
    error = null;
    const [y, m, d] = picked.split('-').map(Number);
    try {
      const res = await fetch(`/api/letters/${letter.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ opens_at: zonedInstant(y, m, d, 0, 0, 0, anchorTz).toISOString() }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const errors = t.letters.reschedule.errors as Record<string, string>;
        error = (data.error && errors[data.error]) || errors.default;
        saving = false;
        return;
      }
      onsaved();
    } catch {
      error = t.common.networkError;
      saving = false;
    }
  }

  function attemptClose() {
    if (saving) return;
    onclose();
  }

  onMount(() => {
    dateInputEl?.focus();

    function onKeydown(e: KeyboardEvent) {
      if (e.key === 'Escape') attemptClose();
    }
    document.addEventListener('keydown', onKeydown);
    return () => document.removeEventListener('keydown', onKeydown);
  });
</script>

<div class="sheet-backdrop" role="presentation" onclick={attemptClose} use:portal>
  <div class="sheet" role="dialog" aria-modal="true" aria-label={t.letters.reschedule.title} onclick={(e) => e.stopPropagation()}>
    <div class="head">
      <span class="head-title">{t.letters.reschedule.title}</span>
      <button type="button" class="cancel" onclick={attemptClose} disabled={saving}>{t.letters.reschedule.cancel}</button>
    </div>

    <div class="letter">
      <div class="letter-title">{letter.title}</div>
      <div class="letter-sub nums">{t.letters.reschedule.currentlyOpens({ date: dateLabel(new Date(letter.opensAt)) })}</div>
    </div>

    <div class="field">
      <label class="label" for="letter-new-date">{t.letters.reschedule.newDateLabel}</label>
      <input id="letter-new-date" class="input nums" type="date" bind:value={picked} bind:this={dateInputEl} min={minDate} />
    </div>

    {#if error}
      <div class="error" role="alert">{error}</div>
    {/if}

    <button type="button" class="save-btn" disabled={!canSave} onclick={save}>
      {saving ? t.letters.reschedule.saving : t.letters.reschedule.save}
    </button>
    <div class="hint">{t.letters.reschedule.hint}</div>
  </div>
</div>

<style>
  /* Sheet, head, label, input and primary-button rules mirror
     Compose.svelte's (same sheet family); lavender instead of rose marks
     this as an edit of a letter you wrote, the same colour its ring uses
     in the list. */
  .sheet-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(18, 13, 22, 0.6);
    display: flex;
    align-items: flex-end;
    justify-content: center;
    z-index: 40;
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
    .sheet-backdrop {
      align-items: center;
    }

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

  .letter {
    background: var(--color-card);
    border: 1px solid var(--color-lavender-border);
    border-radius: var(--radius-card);
    padding: 12px 15px;
  }

  .letter-title {
    font-weight: var(--font-weight-black);
    font-size: 13.5px;
    color: var(--color-text);
  }

  .letter-sub {
    font-weight: var(--font-weight-semibold);
    font-size: 10.5px;
    color: var(--color-text-secondary);
    margin-top: 3px;
  }

  .label {
    display: block;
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
    color-scheme: dark;
  }

  .error {
    font-weight: var(--font-weight-semibold);
    font-size: 11px;
    color: var(--color-error);
    text-align: center;
  }

  .save-btn {
    background: var(--color-lavender);
    color: var(--color-on-lavender);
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

  .hint {
    font-weight: var(--font-weight-medium);
    font-size: 10.5px;
    color: var(--color-text-muted);
    text-align: center;
  }
</style>
