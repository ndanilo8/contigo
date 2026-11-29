<script lang="ts">
  // A single letter row (design #5c). Sealed rows show the SVG countdown
  // ring (ring geometry ported verbatim from #5c: r=19 in a 44x44 viewBox,
  // stroke-dasharray progress = elapsed/(opensAt-sealedAt) of the
  // circumference) + days-left; unsealed rows are the flat "OPENED" style
  // (lavender-tinted background/icon regardless of who sent it — #5c's own
  // choice, opened is opened) and expand inline on tap (Contigo
  // Prototype.dc.html's `toggleLetter`).
  //
  // Ring/row stroke color: the mockups' three sealed sample cards color the
  // ring rose for "from {her}" and lavender for "from you" (#5c, grepped
  // verbatim) — i.e. rose marks a letter FROM your partner, lavender marks
  // one you wrote yourself, not a fixed per-role color. Mirrored here via
  // `letter.fromPartner === me.id`.
  //
  // A sealed letter YOU wrote shows its opening date as a small button
  // (pencil chip) that opens Reschedule.svelte — the only thing about a
  // sealed letter anyone can change, and only its author (server-enforced:
  // src/lib/letters.ts rescheduleLetter()). The rest of the row still just
  // shakes: the date can move, the letter stays shut.
  import type { SealedLetter, SerializedLetter } from '../../lib/letters';
  import type { SafePartner } from '../../lib/safe';
  import { wallClock } from '../../lib/dates';
  import { t } from '../../lib/i18n';

  interface Props {
    letter: SerializedLetter;
    me: SafePartner;
    partners: SafePartner[];
    /** For dateLabel()'s calendar-date display — a raw UTC-component read
     *  of an anchor-tz midnight instant can land on the wrong calendar day
     *  for a UTC+ anchor tz (Europe/Berlin), so this always goes through
     *  wallClock() instead. */
    anchorTz: string;
    now: Date;
    expanded: boolean;
    shaking: boolean;
    unsealing: boolean;
    onTapSealed: () => void;
    onTapUnsealed: () => void;
    /** Tapped the date chip on a sealed letter the logged-in partner wrote. */
    onReschedule?: () => void;
  }

  const { letter, me, partners, anchorTz, now, expanded, shaking, unsealing, onTapSealed, onTapUnsealed, onReschedule }: Props =
    $props();

  const fromMe = $derived(letter.fromPartner === me.id);
  const fromName = $derived(fromMe ? t.letters.you : (partners.find((p) => p.id === letter.fromPartner)?.name ?? '—'));
  const ringVar = $derived(fromMe ? 'var(--color-lavender)' : 'var(--color-rose)');

  // Ring geometry (design #5c): r=19 in viewBox 0 0 44 44; the mockup's
  // literal dasharray values (e.g. "84 120") are its own rounding of the
  // true circumference 2*pi*19 ~= 119.4 — computed exactly here instead of
  // hardcoding "120".
  const R = 19;
  const CIRC = 2 * Math.PI * R;

  function dateLabel(iso: string): string {
    const w = wallClock(new Date(iso), anchorTz);
    return `${t.months[w.m - 1]} ${w.d}`;
  }

  /** A one-line, quoted preview of an unsealed letter's body (design #5c:
   *  opened rows show `"Mi amor — if you're reading this…"` in place of
   *  "from X" — safe to show since the body is already unsealed at this
   *  point). Truncates on a word boundary where possible so it doesn't cut
   *  mid-word. */
  function bodySnippet(text: string): string {
    const trimmed = text.trim().replace(/\s+/g, ' ');
    const MAX = 42;
    if (trimmed.length <= MAX) return trimmed;
    const cut = trimmed.slice(0, MAX);
    const lastSpace = cut.lastIndexOf(' ');
    return `${(lastSpace > 20 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
  }

  const progress = $derived.by(() => {
    if (letter.sealed) {
      const l = letter as SealedLetter;
      const total = new Date(l.opensAt).getTime() - new Date(l.sealedAt).getTime();
      if (total <= 0) return 1;
      const elapsed = now.getTime() - new Date(l.sealedAt).getTime();
      return Math.min(1, Math.max(0, elapsed / total));
    }
    return 1;
  });
</script>

{#if letter.sealed}
  <div class="row row--sealed" class:row--shaking={shaking}>
    <button
      type="button"
      class="row-main"
      onclick={onTapSealed}
      aria-label={t.letters.sealedAriaLabel({ title: letter.title, daysLeft: letter.daysLeft, opensOn: dateLabel(letter.opensAt) })}
    >
      <span class="ring" style="width:40px;height:40px">
        <svg width="40" height="40" viewBox="0 0 44 44">
          <circle cx="22" cy="22" r={R} fill="none" stroke="rgba(243,233,241,.09)" stroke-width="3" />
          <circle
            cx="22"
            cy="22"
            r={R}
            fill="none"
            stroke={ringVar}
            stroke-width="3"
            stroke-linecap="round"
            stroke-dasharray="{progress * CIRC} {CIRC}"
            transform="rotate(-90 22 22)"
          />
        </svg>
        <!-- The ring's "Nd" is already restated in the button's own
             aria-label (with full "N days left" wording), so this stays
             aria-hidden rather than doubling up for screen readers. -->
        <span class="ring-label nums" style="color:{ringVar}" aria-hidden="true">{letter.daysLeft}d</span>
      </span>
      <span class="body">
        <span class="title">{letter.title}</span>
        <span class="sub"
          >{t.letters.fromLabel({ name: fromName })}{#if letter.photoCount > 0}{' · '}{t.letters.photoCount({ n: letter.photoCount })}{/if}</span
        >
      </span>
      {#if !(fromMe && onReschedule)}
        <span class="date nums">{dateLabel(letter.opensAt)}</span>
      {/if}
    </button>
    {#if fromMe && onReschedule}
      <button
        type="button"
        class="date date--edit nums"
        onclick={onReschedule}
        aria-label={t.letters.reschedule.changeAria({ date: dateLabel(letter.opensAt) })}
      >
        {dateLabel(letter.opensAt)}
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      </button>
    {/if}
  </div>
{:else if unsealing}
  <div class="row row--unsealing" aria-live="polite">
    <span class="unseal-icon">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--color-lavender)" stroke-width="2">
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="m3 7 9 6 9-6" />
      </svg>
    </span>
    <span class="body">
      <span class="title">{t.letters.openingNow}</span>
    </span>
  </div>
{:else}
  <button type="button" class="row row--opened" onclick={onTapUnsealed} aria-expanded={expanded}>
    <span class="opened-icon">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--color-lavender)" stroke-width="2">
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="m3 7 9 6 9-6" />
      </svg>
    </span>
    <span class="body">
      <span class="title">{letter.title}</span>
      <span class="sub sub--italic">"{bodySnippet(letter.body)}"</span>
    </span>
    <span class="date nums">{dateLabel(letter.opensAt)}</span>
  </button>
  {#if expanded}
    <div class="detail">
      <p class="detail-body">{letter.body}</p>
      {#if letter.photos.length > 0}
        <div class="photos">
          {#each letter.photos as p (p.key)}
            <img src="/api/img/{p.thumbKey}" alt="" class="photo" />
          {/each}
        </div>
      {/if}
    </div>
  {/if}
{/if}

<style>
  .row {
    display: flex;
    align-items: center;
    gap: 13px;
    border-radius: var(--radius-card-md);
    padding: 13px 15px;
    box-sizing: border-box;
    width: 100%;
    text-align: left;
    background: none;
    border: none;
    font-family: var(--font-family-base);
    cursor: pointer;
  }

  .row--sealed,
  .row--unsealing {
    background: var(--color-card);
    border: 1px solid var(--color-rose-border);
  }

  .row--shaking {
    animation: shake var(--motion-shake-duration) ease;
  }

  /* The sealed row is a plain box holding two buttons side by side (the
     row itself, and — on your own letters — the date chip), since a
     button can't contain another button. `.row-main` carries what the
     whole row used to: the tap-to-shake target and its layout. */
  .row-main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 13px;
    background: none;
    border: none;
    padding: 0;
    text-align: left;
    font-family: var(--font-family-base);
    cursor: pointer;
  }

  .row--opened {
    background: rgba(180, 154, 232, 0.06);
    border: 1px solid var(--color-lavender-border);
  }

  .ring {
    position: relative;
    flex: none;
    display: block;
  }

  .ring svg circle:last-child {
    transition: stroke-dasharray 0.3s ease;
  }

  .ring-label {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: var(--font-weight-black);
    font-size: 8.5px;
  }

  .opened-icon,
  .unseal-icon {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: rgba(180, 154, 232, 0.12);
    border: 1px solid var(--color-lavender-border-strong);
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .body {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .title {
    font-weight: var(--font-weight-black);
    font-size: 13.5px;
    color: var(--color-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .sub {
    font-weight: var(--font-weight-semibold);
    font-size: 10px;
    color: var(--color-text-secondary);
    margin-top: 2px;
  }

  .sub--italic {
    font-style: italic;
  }

  .date {
    font-weight: var(--font-weight-bold);
    font-size: 10px;
    color: var(--color-text-muted);
    flex: none;
  }

  .date--edit {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: rgba(243, 233, 241, 0.05);
    border: 1px solid var(--color-hairline);
    border-radius: var(--radius-pill);
    padding: 6px 10px;
    color: var(--color-text-secondary);
    font-family: var(--font-family-base);
    cursor: pointer;
  }

  .date--edit:hover {
    color: var(--color-text);
    border-color: var(--color-lavender-border-strong);
  }

  .detail {
    padding: 12px 15px 2px 17px;
    margin: -4px 0 0;
    border-left: 2px solid var(--color-lavender-border-strong);
    margin-left: 15px;
  }

  .detail-body {
    font-weight: var(--font-weight-regular);
    font-size: 12.5px;
    line-height: 1.7;
    color: rgba(243, 233, 241, 0.82);
    margin: 0;
    white-space: pre-wrap;
  }

  .photos {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    margin-top: 10px;
  }

  .photo {
    width: 74px;
    height: 60px;
    border-radius: 10px;
    object-fit: cover;
  }
</style>
