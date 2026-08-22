<script lang="ts">
  // Task 19 — birthday/anniversary celebration mode. Rendered twice by
  // Header.svelte (once per breakpoint, `variant` picks which — same
  // dual-render/CSS-toggle shape Header.svelte already uses for its own
  // header--mobile/header--desktop pair) directly below that breakpoint's
  // header bar, so the confetti/hero reads as an extension of "the home
  // header" (README §Interactions "Birthday mode") without restructuring
  // the bar itself.
  //
  // Derived, not stored — recomputed from `partners`/`couple` at
  // component init, at day granularity (see src/lib/dates.ts's
  // isMonthDayToday/findBirthdayCelebrant/anniversaryYearsToday header
  // comment: "Birthday / anniversary celebration mode"). `now` is read
  // once here rather than ticked, same trade-off Header.svelte's own
  // `togetherDays` above already makes: this is decorative, day-scale
  // chrome, not the live 1Hz dashboard counter, so a stale mode after a
  // midnight rollover (self-heals on the next page load/navigation) isn't
  // worth a second ticking timer.
  //
  // Precedence when BOTH land on the same calendar day (a partner's
  // birthday falling on the couple's anniversary date — rare, but
  // possible): anniversary wins. It's the rarer of the two collisions and
  // it's about both partners, where a birthday banner is about only one —
  // an owner call, since neither the mockup (#8c only covers birthday) nor
  // the README says which should win.
  import {
    findBirthdayCelebrant,
    isMonthDayToday,
    anniversaryYearsToday,
    ageOnBirthday,
    now as nowFn,
  } from '../../lib/dates';
  import type { SafeCouple, SafePartner } from '../../lib/safe';
  import { t } from '../../lib/i18n';

  interface Props {
    partners: SafePartner[];
    couple: SafeCouple;
    variant: 'mobile' | 'desktop';
  }

  const { partners, couple, variant }: Props = $props();

  const now = nowFn();

  const isAnniversary = isMonthDayToday(couple.anniversary, couple.anchorTz, now);
  const celebrant = isAnniversary ? null : findBirthdayCelebrant(partners, now);

  const anniversaryYears = isAnniversary
    ? anniversaryYearsToday(couple.togetherSinceUtc, couple.anchorTz, now)
    : 0;
  const celebrantAge = celebrant ? ageOnBirthday(celebrant.birthday, celebrant.tz, now) : 0;
  const celebrantRing = celebrant?.role === 'him' ? 'ring--rose' : 'ring--lavender';

  // Anniversary mode's overlapping avatars need BOTH partners regardless
  // of which one is logged in (`me`, which this component never receives)
  // — `partners` (Shell's full roster) already has both.
  const him = partners.find((p) => p.role === 'him');
  const her = partners.find((p) => p.role === 'her');
</script>

{#snippet confettiField()}
  <!-- Ported verbatim from design_handoff_contigo/Contigo Mockups.dc.html
       #8c: same 7 spans' positions/sizes/colors/animation timings, and the
       same top tint gradient. `confettifall` is the shared keyframe
       already in src/styles/tokens.css. -->
  <div class="tint" aria-hidden="true"></div>
  <span class="confetti confetti--1" aria-hidden="true"></span>
  <span class="confetti confetti--2" aria-hidden="true"></span>
  <span class="confetti confetti--3" aria-hidden="true"></span>
  <span class="confetti confetti--4" aria-hidden="true"></span>
  <span class="confetti confetti--5" aria-hidden="true"></span>
  <span class="confetti confetti--6" aria-hidden="true"></span>
  <span class="confetti confetti--7" aria-hidden="true"></span>
{/snippet}

{#if isAnniversary}
  <div class="celebration celebration--{variant}">
    {@render confettiField()}
    <div class="content">
      <div class="avatars">
        {#if him}
          <img src={him.avatarUrl} alt={him.name} class="avatar avatar--him ring--rose" />
        {/if}
        {#if her}
          <img src={her.avatarUrl} alt={her.name} class="avatar avatar--her ring--lavender" />
        {/if}
      </div>
      <div class="title">{t.celebration.anniversaryTitle({ years: anniversaryYears })}</div>
    </div>
    <div class="footer">{t.celebration.footerNote}</div>
  </div>
{:else if celebrant}
  <div class="celebration celebration--{variant}">
    {@render confettiField()}
    <div class="content">
      <span class="celebrant-photo">
        <img src={celebrant.avatarUrl} alt={celebrant.name} class="avatar avatar--celebrant {celebrantRing}" />
        <span class="cake" aria-hidden="true">🎂</span>
      </span>
      <div class="title">{t.celebration.birthdayTitle({ name: celebrant.name })}</div>
      <div class="subtitle">{t.celebration.birthdaySubtitle({ age: celebrantAge })}</div>
    </div>
    <div class="footer">{t.celebration.footerNote}</div>
  </div>
{/if}

<style>
  .celebration {
    position: relative;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 8px 20px 12px;
    box-sizing: border-box;
    font-family: var(--font-family-base);
  }

  .celebration--desktop {
    display: none;
  }

  .tint {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 150px;
    background: radial-gradient(ellipse at 50% -30%, rgba(233, 143, 177, 0.28), transparent 70%);
    pointer-events: none;
  }

  /* #8c's 7 confetti spans, positions/sizes/colors/timings verbatim. */
  .confetti {
    position: absolute;
    top: 0;
    animation-name: confettifall;
    animation-timing-function: linear;
    animation-iteration-count: infinite;
    pointer-events: none;
  }

  .confetti--1 {
    left: 36px;
    width: 7px;
    height: 7px;
    border-radius: 2px;
    background: var(--color-rose);
    animation-duration: 3.1s;
  }

  .confetti--2 {
    right: 52px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--color-lavender);
    animation-duration: 3.6s;
    animation-delay: 0.7s;
  }

  .confetti--3 {
    right: 120px;
    width: 5px;
    height: 9px;
    border-radius: 2px;
    background: #f3d06e;
    animation-duration: 2.8s;
    animation-delay: 1.3s;
  }

  .confetti--4 {
    left: 100px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #f3d06e;
    animation-duration: 3.4s;
    animation-delay: 1.9s;
  }

  .confetti--5 {
    left: 190px;
    width: 5px;
    height: 8px;
    border-radius: 2px;
    background: var(--color-rose);
    animation-duration: 3s;
    animation-delay: 0.4s;
  }

  .confetti--6 {
    left: 250px;
    width: 6px;
    height: 6px;
    border-radius: 2px;
    background: var(--color-lavender);
    animation-duration: 3.3s;
    animation-delay: 2.4s;
  }

  .confetti--7 {
    right: 24px;
    width: 5px;
    height: 8px;
    border-radius: 2px;
    background: var(--color-rose);
    animation-duration: 2.9s;
    animation-delay: 1.6s;
  }

  .content {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding-top: 6px;
  }

  .avatar {
    border-radius: 50%;
    object-fit: cover;
    box-sizing: border-box;
  }

  .ring--rose {
    border-color: var(--color-rose);
    box-shadow: 0 0 20px rgba(233, 143, 177, 0.45);
  }

  .ring--lavender {
    border-color: var(--color-lavender);
    box-shadow: 0 0 20px rgba(180, 154, 232, 0.45);
  }

  /* ---- birthday mode: #8c's celebrant photo ---- */
  .celebrant-photo {
    position: relative;
    width: 78px;
    height: 78px;
    flex: none;
  }

  .avatar--celebrant {
    width: 100%;
    height: 100%;
    border: 2.5px solid transparent;
  }

  .cake {
    position: absolute;
    top: -12px;
    left: 50%;
    transform: translateX(-50%) rotate(-6deg);
    font-size: 18px;
  }

  /* ---- anniversary mode: twin overlapping avatars (owner design, echoes
     the logo's twin-hearts overlap) — him behind, her in front, ~30%
     overlap. Neither role's precedence here is design-mandated (no
     mockup); "her ring in front" was simply what read best against #8c's
     chrome when tried both ways. ---- */
  .avatars {
    display: flex;
    align-items: center;
  }

  .avatar--him {
    width: 64px;
    height: 64px;
    border: 2.5px solid transparent;
    z-index: 1;
  }

  .avatar--her {
    width: 64px;
    height: 64px;
    border: 2.5px solid transparent;
    z-index: 2;
    margin-left: -19px; /* ~30% of 64px */
  }

  .title {
    font-weight: var(--font-weight-black);
    font-size: 19px;
    color: var(--color-text);
    margin-top: 12px;
    text-align: center;
  }

  .subtitle {
    font-weight: var(--font-weight-medium);
    font-size: 12px;
    color: rgba(243, 233, 241, 0.55);
    margin-top: 4px;
    text-align: center;
  }

  .footer {
    position: relative;
    font-weight: var(--font-weight-medium);
    font-size: 10px;
    color: var(--color-text-muted);
    text-align: center;
    margin-top: 10px;
  }

  @media (min-width: 1200px) {
    .celebration--mobile {
      display: none;
    }
    .celebration--desktop {
      display: flex;
      padding: 10px 32px 16px;
    }
  }
</style>
