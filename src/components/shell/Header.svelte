<script lang="ts">
  // Mobile: design_handoff_contigo/Contigo Mockups.dc.html #3a header row
  // (logo + "profile" label + ring-avatar). The avatar wraps in a link to
  // /profile — profile is reached via the header avatar, never a sixth tab
  // (README screen table). Desktop: #2b header row (CONTIGO wordmark,
  // centered text nav, "juntos · N días" chip + avatar).
  //
  // The header avatar shows the LOGGED-IN user (`me`), ringed rose for role
  // 'him' / lavender for role 'her' — matches the prototype's home header,
  // which rings the him-role avatar rose.
  //
  // Desktop nav copy: 2b's mockup text is Spanish ("inicio recuerdos cartas
  // lista canciones"); English is the default locale until Task 18, so the
  // labels here are the prototype's English tab names instead.
  import { totals } from '../../lib/dates';
  import type { SafeCouple, SafePartner, TabId } from '../../lib/safe';
  import { t } from '../../lib/i18n';
  // Task 19 — birthday/anniversary celebration mode (design #8c +
  // owner-designed anniversary equivalent). All the "is today the day"
  // derivation lives inside Celebration.svelte itself (src/lib/dates.ts
  // helpers) — this file just hands it the full partner roster (it needs
  // BOTH partners' birthdays, not just `me`) and renders one instance per
  // breakpoint, same shape as the header--mobile/header--desktop pair
  // below.
  import Celebration from '../home/Celebration.svelte';

  interface Props {
    me: SafePartner;
    couple: SafeCouple;
    /** Full roster (both partners) — Shell already has this; Header did
     *  not need it before Celebration required the OTHER partner's
     *  birthday/tz too (a birthday can be either partner's). */
    partners: SafePartner[];
    active: TabId;
    onselect: (tab: TabId) => void;
  }

  const { me, couple, partners, active, onselect }: Props = $props();

  const NAV_ITEMS: { id: TabId; label: string }[] = [
    { id: 'home', label: t.nav.home },
    { id: 'memories', label: t.nav.memories },
    { id: 'letters', label: t.nav.letters },
    { id: 'bucket', label: t.nav.bucket },
    { id: 'songs', label: t.nav.songs },
  ];

  // Computed once at mount, not ticking — this header is nav chrome, not
  // the live dashboard counter (Task 9's Home pane owns per-second ticking).
  const togetherDays = totals(new Date(couple.togetherSinceUtc), new Date()).days;

  const ringClass = me.role === 'him' ? 'ring--rose' : 'ring--lavender';
</script>

<header class="header header--mobile">
  <img src="/logo.svg" alt={t.brand.name} class="logo" />
  <a href="/profile" class="profile-link">
    <span class="profile-label">{t.header.profileLabel}</span>
    <img src={me.avatarUrl} alt={me.name} class="avatar avatar--sm {ringClass}" />
  </a>
</header>
<Celebration {partners} {couple} variant="mobile" />

<header class="header header--desktop">
  <div class="wordmark">{t.brand.name}</div>
  <nav class="desktop-nav" aria-label={t.header.sectionsAriaLabel}>
    {#each NAV_ITEMS as item (item.id)}
      <button
        type="button"
        class="nav-link"
        class:nav-link--active={active === item.id}
        aria-current={active === item.id ? 'true' : undefined}
        onclick={() => onselect(item.id)}
      >
        {item.label}
      </button>
    {/each}
  </nav>
  <div class="right">
    <span class="together-chip">
      <span class="pulse-dot"></span>
      {t.header.togetherChip({ days: togetherDays })}
    </span>
    <a href="/profile">
      <img src={me.avatarUrl} alt={me.name} class="avatar avatar--md {ringClass}" />
    </a>
  </div>
</header>
<Celebration {partners} {couple} variant="desktop" />

<style>
  .header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    box-sizing: border-box;
    font-family: var(--font-family-base);
  }

  /* ---- mobile · #3a ---- */
  .header--mobile {
    padding: 18px 20px 8px;
    position: relative;
    z-index: 2;
  }

  .logo {
    width: 34px;
    height: 34px;
    border-radius: 9px;
    object-fit: cover;
  }

  .profile-link {
    display: flex;
    align-items: center;
    gap: 8px;
    text-decoration: none;
    cursor: pointer;
  }

  .profile-link:hover {
    opacity: 0.85;
  }

  .profile-label {
    font-weight: var(--font-weight-bold);
    font-size: 10.5px;
    color: var(--color-text-secondary);
  }

  .avatar {
    border-radius: 50%;
    object-fit: cover;
    box-sizing: border-box;
  }

  .avatar--sm {
    width: 30px;
    height: 30px;
    border: 2px solid transparent;
  }

  .avatar--md {
    width: 32px;
    height: 32px;
    border: 2px solid transparent;
  }

  .ring--rose {
    border-color: var(--color-rose);
    box-shadow: 0 0 8px rgba(233, 143, 177, 0.35);
  }

  .ring--lavender {
    border-color: var(--color-lavender);
    /* No mockup shows the lavender ring on the header avatar (the reference
       shots are all the 'him' role); mirrors the rose glow's alpha for
       visual parity. */
    box-shadow: 0 0 8px rgba(180, 154, 232, 0.35);
  }

  /* ---- desktop · #2b ---- */
  .header--desktop {
    display: none;
    /* Caps at the shared desktop content width (tokens.css
       --content-max-width) and centers, same as Home/Memories/Letters/
       Bucket/Songs's desktop content below — otherwise this bar stretched
       to the full viewport on wide monitors while the panes it navigates
       stayed capped, drifting the nav out of alignment with the content
       beneath it. */
    /* `.header--desktop` is a direct flex item of Shell's `.shell`
       (a column flex container), so its cross axis is width. A flex
       item's default `align-items: stretch` only stretches it to the
       container's full width when the item's own cross-size computes to
       `auto` AND neither cross-axis margin is auto — `margin: 0 auto`
       below sets both, which (per spec) opts this item OUT of stretch and
       back to shrink-to-fit sizing, so `max-width` alone never gets a
       wide-enough box to clamp. Setting `width: 100%` first makes the
       cross-size definite (fill the row) so `max-width` has something to
       clamp and `margin: auto` has room to center within. */
    width: 100%;
    max-width: var(--content-max-width);
    margin: 0 auto;
    box-sizing: border-box;
    padding: 24px 32px 0;
  }

  .wordmark {
    font-weight: var(--font-weight-black);
    font-size: 17px;
    letter-spacing: 0.22em;
    color: var(--color-text);
  }

  .desktop-nav {
    display: flex;
    gap: 26px;
  }

  .nav-link {
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-bold);
    font-size: 12.5px;
    /* Literal from #2b — doesn't match --color-text-secondary (#a08ba3). */
    color: rgba(243, 233, 241, 0.5);
    /* #2b's nav labels are lowercase ("inicio recuerdos cartas..."); the
       shared i18n nav.* dict (Task 18) is Title Case (TabBar.svelte's own
       #3a mockup source uses Title Case) — CSS transform keeps one dict
       entry serving both breakpoints instead of a second, case-only copy. */
    text-transform: lowercase;
  }

  .nav-link--active {
    color: var(--color-rose);
  }

  .right {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .together-chip {
    display: flex;
    align-items: center;
    gap: 7px;
    font-weight: var(--font-weight-bold);
    font-size: 11px;
    color: var(--color-lavender);
  }

  .pulse-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--color-lavender);
    box-shadow: 0 0 7px var(--color-lavender);
    animation: glowpulse 2.6s ease-in-out infinite;
  }

  /* Ported verbatim from both design files' own <style> blocks; not yet
     part of tokens.css's shared keyframe set (only used here so far). */
  @keyframes glowpulse {
    0%,
    100% {
      opacity: 1;
    }
    50% {
      opacity: 0.35;
    }
  }

  @media (min-width: 1200px) {
    .header--mobile {
      display: none;
    }
    .header--desktop {
      display: flex;
    }
  }
</style>
