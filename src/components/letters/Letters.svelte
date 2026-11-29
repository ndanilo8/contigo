<script lang="ts">
  // Letters pane (design #5c list, #8b empty state). Fetches
  // GET /api/letters on mount and after compose/open; the sealed/unsealed
  // split and both sort orders are entirely server-side (src/lib/letters.ts
  // listLetters()) — this component only renders what it's given.
  //
  // "sealed means sealed": tapping a sealed row shakes it and shows the
  // caption below the sealed group (ported from Contigo Prototype.dc.html's
  // `shakeSealed`/"sealed means sealed — tap one and it just shakes its
  // head" — a static caption here rather than a toast, matching the
  // prototype's always-visible line under the sealed list).
  import { onMount } from 'svelte';
  import LetterCard from './LetterCard.svelte';
  import Compose from './Compose.svelte';
  import SealAnimation from './SealAnimation.svelte';
  import Reschedule from './Reschedule.svelte';
  import { daysLeft, type SealedLetter, type SerializedLetter, type UnsealedLetter } from '../../lib/letters';
  import { nextAnnualOccurrence, isSameDate } from '../../lib/dates';
  import type { SafeCouple, SafePartner } from '../../lib/safe';
  import { t } from '../../lib/i18n';

  interface Props {
    couple: SafeCouple;
    partners: SafePartner[];
    me: SafePartner;
    composeOpen: boolean;
    onComposeOpenChange: (open: boolean) => void;
    /** Lets Shell derive the tab-bar badge without a second fetch. */
    onLettersChange?: (letters: SerializedLetter[]) => void;
  }

  const { couple, partners, me, composeOpen, onComposeOpenChange, onLettersChange }: Props = $props();

  const otherPartner = $derived(partners.find((p) => p.id !== me.id) ?? me);

  let letters = $state<SerializedLetter[] | null>(null); // null = still loading
  let loadError = $state(false);
  let now = $state(new Date());
  let expandedId = $state<number | null>(null);
  let shakingId = $state<number | null>(null);
  let unsealingId = $state<number | null>(null);
  /** Id of the letter whose open-fetch just failed, so its row can show an
   *  inline retry hint instead of silently going nowhere. */
  let openErrorId = $state<number | null>(null);
  /** The sealed letter (one of the logged-in partner's own) whose opening
   *  date is being changed — see Reschedule.svelte. */
  let rescheduling = $state<SealedLetter | null>(null);

  async function refresh() {
    loadError = false;
    try {
      const res = await fetch('/api/letters');
      if (!res.ok) throw new Error(`GET /api/letters -> ${res.status}`);
      letters = await res.json();
      now = new Date();
      onLettersChange?.(letters ?? []);
    } catch (err) {
      console.error('Letters: failed to load', err);
      loadError = true;
    }
  }

  onMount(refresh);

  const sealedLetters = $derived((letters ?? []).filter((l) => l.sealed));
  // Task 19 (Birthday mode, README §Interactions): "the unlocked birthday
  // letter surfaces first". Generalized to any letter whose opensAt lands
  // on today's calendar date in the couple's anchor tz, not just a
  // birthday-titled one — a letter opening today is the one most worth
  // seeing first regardless of why it was timed that way, and this needs
  // no knowledge of which partner's birthday it is. A stable sort (spec
  // guarantee since ES2019) on a boolean key keeps every other row in the
  // server's own order (most-recently-unlocked-first, listLetters()) —
  // this only ever pulls "opens today" rows to the front of that order,
  // it doesn't re-sort anything else.
  const unsealedLetters = $derived(
    (letters ?? [])
      .filter((l) => !l.sealed)
      .slice()
      .sort((a, b) => Number(isSameDate(new Date(b.opensAt), now, couple.anchorTz)) - Number(isSameDate(new Date(a.opensAt), now, couple.anchorTz))),
  );

  // "her birthday is in N days" for the empty state (#8b) — the next
  // occurrence of the OTHER partner's birthday; the sentence's gender
  // agreement (i18n, Task 18) lives in t.letters.emptySub itself, keyed
  // off otherPartner.gender directly (not a fixed "her": whoever is logged
  // in, this is about their partner, who might be either role).
  const daysToOtherBirthday = $derived(daysLeft(nextAnnualOccurrence(otherPartner.birthday, now, couple.anchorTz).toISOString(), now));

  function tapSealed(id: number) {
    shakingId = id;
    setTimeout(() => {
      if (shakingId === id) shakingId = null;
    }, 400); // --motion-shake-duration
  }

  async function tapUnsealed(l: SerializedLetter) {
    if (l.sealed) return;
    if (expandedId === l.id) {
      expandedId = null;
      return;
    }
    openErrorId = null;
    if (l.openedAt === null) {
      // First read: play the unseal ceremony (#10b) while the server marks
      // openedAt (GET /api/letters/:id — see src/lib/letters.ts openLetter()).
      unsealingId = l.id;
      try {
        const res = await fetch(`/api/letters/${l.id}`);
        if (!res.ok) throw new Error(`GET /api/letters/${l.id} -> ${res.status}`);
        const full: UnsealedLetter = await res.json();
        letters = (letters ?? []).map((x) => (x.id === l.id ? full : x));
        // Refreshed data may have just cleared the last unread letter —
        // let Shell recompute the tab-bar badge from it.
        onLettersChange?.(letters ?? []);
      } catch (err) {
        // Don't play-and-lose: cancel the ceremony immediately rather than
        // riding out its full 1.6s only to reveal nothing, and surface the
        // failure inline so the user knows to retry instead of assuming
        // the tap did nothing.
        console.error('Letters: failed to open letter', l.id, err);
        unsealingId = null;
        openErrorId = l.id;
      }
    } else {
      expandedId = l.id;
    }
  }

  function onUnsealAnimDone(id: number) {
    unsealingId = null;
    expandedId = id;
  }

  function unsealingSubtitle(l: SerializedLetter | undefined): string {
    if (!l) return '';
    const days = Math.round((now.getTime() - new Date(l.sealedAt).getTime()) / 86_400_000);
    return days === 0 ? t.letters.sealedToday : t.letters.sealedDaysAgo({ n: days });
  }

  /** "it's time — open your/her/his letter" for the SENDER of the
   *  unsealing letter — "your" when the logged-in partner wrote it, else
   *  gendered off the sender's own `gender` field (not a fixed "her": the
   *  sender might be either partner). */
  function unsealingTitle(l: SerializedLetter): string {
    const isMe = l.fromPartner === me.id;
    const sender = partners.find((p) => p.id === l.fromPartner);
    return t.letters.itsTimeOpen({ gender: sender?.gender ?? 'm', isMe });
  }

  const unsealingLetter = $derived((letters ?? []).find((l) => l.id === unsealingId));
</script>

<div class="letters">
  <div class="title-row">
    <div class="title">{t.letters.title}</div>
    <!-- The FAB (Shell.svelte) is the primary "compose" entry point on
         mobile but is hidden on desktop (>=1200px, no FAB there per #2b) —
         this link (styled after #5e's "+ new") keeps compose reachable
         there. Harmless to also show on mobile alongside the FAB. -->
    <button type="button" class="new-link" onclick={() => onComposeOpenChange(true)}>{t.letters.newLink}</button>
  </div>

  {#if loadError}
    <div class="load-error">
      <div class="load-error-text">{t.letters.loadError}</div>
      <button type="button" class="retry-btn" onclick={refresh}>{t.letters.retry}</button>
    </div>
  {:else if letters === null}
    <!-- loading: no flash of the empty state -->
  {:else if letters.length === 0}
    <div class="empty">
      <div class="eyebrow">{t.letters.emptyEyebrow}</div>
      <svg width="86" height="62" viewBox="0 0 86 62" class="empty-icon">
        <rect x="3" y="6" width="80" height="52" rx="8" fill="#2b1f31" stroke="rgba(233,143,177,.5)" stroke-width="1.5" />
        <path
          d="M6 12l37 26 37-26"
          fill="none"
          stroke="rgba(233,143,177,.55)"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
        <circle cx="43" cy="35" r="10" fill="#1c1420" stroke="rgba(233,143,177,.6)" stroke-width="1.5" />
        <path
          d="M43 40c-3.4-2.6-5.5-4.5-5.5-6.6 0-1.5 1.1-2.6 2.5-2.6.9 0 1.7.4 2.2 1.1a2.9 2.9 0 0 1 2.2-1.1c1.4 0 2.5 1.1 2.5 2.6 0 2.1-2.1 4-5.9 6.6z"
          fill="rgba(233,143,177,.8)"
        />
      </svg>
      <div class="empty-title">{t.letters.emptyTitle}</div>
      <div class="empty-sub">
        {t.letters.emptySub({ gender: otherPartner.gender, days: daysToOtherBirthday })}
      </div>
      <button type="button" class="empty-cta" onclick={() => onComposeOpenChange(true)}>{t.letters.emptyCta}</button>
    </div>
  {:else}
    {#if sealedLetters.length > 0}
      <div class="section-label">{t.letters.sealedSectionLabel({ n: sealedLetters.length })}</div>
      {#each sealedLetters as l (l.id)}
        <LetterCard
          letter={l}
          {me}
          {partners}
          anchorTz={couple.anchorTz}
          {now}
          expanded={false}
          shaking={shakingId === l.id}
          unsealing={false}
          onTapSealed={() => tapSealed(l.id)}
          onTapUnsealed={() => {}}
          onReschedule={() => (rescheduling = l)}
        />
      {/each}
      <div class="sealed-caption">{t.letters.sealedCaption}</div>
    {/if}

    {#if unsealedLetters.length > 0}
      <div class="section-label">{t.letters.openedSectionLabel({ n: unsealedLetters.length })}</div>
      {#each unsealedLetters as l (l.id)}
        <LetterCard
          letter={l}
          {me}
          {partners}
          anchorTz={couple.anchorTz}
          {now}
          expanded={expandedId === l.id}
          shaking={false}
          unsealing={unsealingId === l.id}
          onTapSealed={() => {}}
          onTapUnsealed={() => tapUnsealed(l)}
        />
        {#if openErrorId === l.id}
          <div class="row-error">{t.letters.rowError}</div>
        {/if}
      {/each}
    {/if}
  {/if}
</div>

{#if unsealingLetter}
  <SealAnimation
    variant="unseal"
    title={unsealingTitle(unsealingLetter)}
    subtitle={unsealingSubtitle(unsealingLetter)}
    ondone={() => onUnsealAnimDone(unsealingLetter!.id)}
  />
{/if}

{#if rescheduling}
  <Reschedule
    letter={rescheduling}
    anchorTz={couple.anchorTz}
    onclose={() => (rescheduling = null)}
    onsaved={() => {
      rescheduling = null;
      // Refetch rather than patch in place: the new date can change the
      // row's position (sealed rows sort soonest-first, server-side) and
      // its days-left, both of which listLetters() owns.
      refresh();
    }}
  />
{/if}

{#if composeOpen}
  <Compose
    {me}
    {partners}
    {couple}
    onclose={() => onComposeOpenChange(false)}
    onsealed={() => {
      onComposeOpenChange(false);
      refresh();
    }}
  />
{/if}

<style>
  .letters {
    display: flex;
    flex-direction: column;
    gap: 11px;
  }

  .title-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-bottom: 4px;
  }

  .title {
    font-weight: var(--font-weight-black);
    font-size: 19px;
    color: var(--color-text);
  }

  .new-link {
    background: none;
    border: none;
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-bold);
    font-size: 10.5px;
    color: var(--color-rose);
    cursor: pointer;
    padding: 0;
  }

  .section-label {
    font-weight: var(--font-weight-bold);
    font-size: 9.5px;
    letter-spacing: var(--tracking-label);
    color: var(--color-text-muted);
  }

  .section-label:not(:first-child) {
    margin-top: 6px;
  }

  .sealed-caption {
    font-weight: var(--font-weight-medium);
    font-size: 9.5px;
    color: var(--color-text-muted);
    text-align: center;
    font-style: italic;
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

  .empty-highlight {
    color: var(--color-rose);
    font-weight: var(--font-weight-bold);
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

  .row-error {
    font-weight: var(--font-weight-semibold);
    font-size: 10.5px;
    color: var(--color-error);
    padding: 0 4px;
    margin-top: -4px;
  }

  /* Desktop content cap (design #5e's own 1200px frame; see tokens.css
     --content-max-width and Shell.svelte's `.pane`) — without this the
     letters list stretched edge-to-edge on wide monitors instead of
     staying capped like the rest of the desktop chrome. */
  @media (min-width: 1200px) {
    .letters {
      max-width: calc(var(--content-max-width) - 64px);
      margin: 0 auto;
    }
  }
</style>
