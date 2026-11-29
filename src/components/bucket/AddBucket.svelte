<script lang="ts">
  // Add-a-dream sheet, opened via the FAB or Bucket.svelte's "+ add a
  // dream" desktop pill (#9a's own literal copy). No dedicated add-flow
  // mockup exists for the bucket list (#6d is songs' add sheet, #5d is
  // letters' compose) — structure/portal/backdrop/Escape/confirm-guard
  // copied from src/components/songs/AddSong.svelte, with a group choice
  // (next-reunion / someday) standing in for that sheet's url field, since
  // #6a's own two non-done groups are exactly the two legal values
  // POST /api/bucket accepts.
  import { onMount } from 'svelte';
  import { portal } from '../../lib/portal';
  import type { BucketItem } from './Bucket.svelte';
  import { t } from '../../lib/i18n';

  interface Props {
    onclose: () => void;
    onadded: (item: BucketItem) => void;
  }

  const { onclose, onadded }: Props = $props();

  let title = $state('');
  let grp = $state<'next-reunion' | 'someday'>('next-reunion');
  let titleInput: HTMLInputElement | undefined;
  let submitting = $state(false);
  let submitError = $state<string | null>(null);

  const canSubmit = $derived(title.trim().length > 0 && !submitting);

  function attemptClose() {
    if (submitting) return;
    if (title.trim() && !window.confirm(t.addBucket.discardConfirm)) return;
    onclose();
  }

  async function submit() {
    if (!canSubmit) return;
    submitting = true;
    submitError = null;
    try {
      const res = await fetch('/api/bucket', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title.trim(), grp }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const errors = t.addBucket.submitErrors as Record<string, string>;
        submitError = (data.error && errors[data.error]) || errors.default;
        submitting = false;
        return;
      }
      const created: BucketItem = await res.json();
      onadded(created);
    } catch {
      submitError = t.addBucket.networkError;
      submitting = false;
    }
  }

  onMount(() => {
    titleInput?.focus();

    function onKeydown(e: KeyboardEvent) {
      if (e.key === 'Escape') attemptClose();
    }
    document.addEventListener('keydown', onKeydown);
    return () => document.removeEventListener('keydown', onKeydown);
  });
</script>

<div class="sheet-backdrop" role="presentation" onclick={attemptClose} use:portal>
  <div class="sheet" role="dialog" aria-modal="true" aria-label={t.addBucket.addAria} onclick={(e) => e.stopPropagation()}>
    <div class="head">
      <span class="head-title">{t.addBucket.title}</span>
      <button type="button" class="cancel" onclick={attemptClose}>{t.addBucket.cancel}</button>
    </div>

    <div class="field">
      <label class="label" for="bucket-title">{t.addBucket.whatsTheDreamLabel}</label>
      <input
        id="bucket-title"
        class="input"
        type="text"
        bind:value={title}
        bind:this={titleInput}
        placeholder={t.addBucket.dreamPlaceholder}
        maxlength="140"
      />
    </div>

    <div class="field">
      <span class="label">{t.addBucket.whenLabel}</span>
      <div class="grp-choice" role="radiogroup" aria-label={t.addBucket.whenAria}>
        <button
          type="button"
          class="grp-pill"
          class:grp-pill--active={grp === 'next-reunion'}
          role="radio"
          aria-checked={grp === 'next-reunion'}
          onclick={() => (grp = 'next-reunion')}
        >
          {t.addBucket.nextReunionOption}
        </button>
        <button
          type="button"
          class="grp-pill"
          class:grp-pill--active={grp === 'someday'}
          role="radio"
          aria-checked={grp === 'someday'}
          onclick={() => (grp = 'someday')}
        >
          {t.addBucket.somedayOption}
        </button>
      </div>
    </div>

    {#if submitError}
      <div class="error">{submitError}</div>
    {/if}

    <button type="button" class="save-btn" disabled={!canSubmit} onclick={submit}>
      {submitting ? t.addBucket.submitting : t.addBucket.submit}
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

  .grp-choice {
    display: flex;
    gap: 8px;
  }

  .grp-pill {
    flex: 1;
    background: var(--color-input);
    border: 1px solid var(--color-hairline);
    border-radius: var(--radius-pill);
    padding: 10px 14px;
    text-align: center;
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-bold);
    font-size: 11.5px;
    color: var(--color-text-secondary);
    cursor: pointer;
  }

  .grp-pill--active {
    background: rgba(233, 143, 177, 0.1);
    border-color: var(--color-rose-border-strong);
    color: var(--color-rose);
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
