<script lang="ts">
  // First-run setup wizard (Task 19, reveal-critical half). The ONLY way
  // real data enters a deployed Contigo instance — there is no production
  // seeding (src/db/seed-dev.ts is dev-only). The OWNER runs this once, on
  // his own device, and fills in BOTH partners himself: mockup #2j frames
  // step 2 as "sobre ti" (about you) and #8e frames step 3 as "about
  // {name}" (about them), but structurally both steps just collect one
  // partner's full record — there's no second person filling their own
  // half. Role is assigned by POSITION, not chosen: whoever is entered in
  // step 2 becomes partner 'him', step 3 becomes partner 'her' (matching
  // src/db/seed-dev.ts's convention and the /avatars/placeholder-*.svg
  // fallback filenames) — "exactly one him + one her" holds structurally,
  // it's never a field the client can get wrong. Each step still has its
  // own independent `gender` (m/f) toggle — see the "how we speak to
  // him/her" rows below — because gender drives pronoun copy elsewhere
  // (e.g. Login.svelte's "bienvenido"/"bienvenida") and is NOT assumed
  // from the him/her slot.
  //
  // All step state lives here (not in child components) so back/forward
  // navigation between steps never loses data — see the four `$state`
  // groups below. Ported from design_handoff_contigo/Contigo Mockups.dc.html
  // #8d (step 1), #2j (step 2), #8e (step 3), #2k (done). Copy is ported
  // per-screen verbatim, INCLUDING each screen's own language choice (8d/8e
  // mostly English, 2j mostly Spanish, 2k fully Spanish) — the mockups
  // themselves are inconsistent here; Task 18 (i18n) is what normalizes
  // this later, not this task.
  //
  // Fields added beyond the mockups (schema needs them; the mockups only
  // show a city name, not the lat/lng/tz the app actually computes with):
  // per-partner latitude/longitude/timezone (steps 2/3, via CityPicker —
  // see below), a per-partner gender toggle on step 2 (step 3's is in the
  // mockup; step 2's is not, added for symmetry since the schema requires
  // gender on both partners), and an optional "next reunion" date on step
  // 1 (mockup #8d doesn't surface it, but the schema's `couple.nextReunion`
  // needs to come from somewhere, and this is the only screen that's
  // couple-level rather than per-partner). Anchor timezone (step 1) stays
  // a plain IANA-timezone text input per its own task's instructions —
  // it's a single couple-level "where did it happen" moment, not a
  // per-partner "where do you live now" that benefits from a city picker.
  //
  // Steps 2/3's city/lat/lng/tz cluster now goes through
  // src/components/CityPicker.svelte (owner ask: a bare city name doesn't say
  // which country it is in, and typing coordinates and a handwritten
  // timezone is weird UX) — a shared search-and-select
  // component (also used by Profile.svelte's location editor) that fills
  // all three underlying values from one Open-Meteo geocoding lookup,
  // with a muted "edit manually" disclosure as the fallback for whatever
  // the geocoder doesn't cover. him.city/lat/lng/tz and her.city/lat/lng/tz
  // stay exactly the plain strings they always were — CityPicker just
  // replaces how they get filled in, not their shape, so validateStep2/3
  // below are unchanged.
  import { formatThousands, zonedInstant } from '../../lib/dates';
  import AvatarPicker from './AvatarPicker.svelte';
  import CityPicker from '../CityPicker.svelte';
  // i18n (Task 18): no partner/session exists yet at /setup, so there is no
  // `lang` preference to read — this always renders from the English dict
  // (README "English default"), same reasoning as Login.svelte. This also
  // normalizes the mockups' own inconsistent per-step language (steps 1/3
  // English, steps 2/4 Spanish — see the file's original header comment)
  // into one consistent English wizard, which is what Task 18 promised to
  // fix here.
  import { t } from '../../lib/i18n';

  type Gender = 'm' | 'f';
  type Step = 1 | 2 | 3 | 4;

  interface PartnerForm {
    name: string;
    birthday: string; // YYYY-MM-DD, <input type=date>
    city: string;
    lat: string; // kept as text while editing; parsed to number on submit
    lng: string;
    tz: string;
    gender: Gender;
    passphrase: string;
    avatarKey: string | null;
    avatarPreview: string | null;
  }

  function freshPartner(gender: Gender, tzDefault: string): PartnerForm {
    return {
      name: '',
      birthday: '',
      city: '',
      lat: '',
      lng: '',
      tz: tzDefault,
      gender,
      passphrase: '',
      avatarKey: null,
      avatarPreview: null,
    };
  }

  let step = $state<Step>(1);

  // Focus management on step change, following Login.svelte's precedent
  // (its `$effect` refocuses the phrase input on every screen/shake
  // change): each step's title is a real `<h2 tabindex="-1">` — see the
  // markup below — and this single binding tracks whichever one is
  // currently mounted (only one ever is, since the four `<h2>`s live in
  // mutually exclusive `{#if step === N}` branches). Moving focus there on
  // every step change means screen readers announce the new step's
  // heading instead of silently leaving focus on a now-gone "continue"
  // button, and keyboard users land back at the top of the new step
  // instead of wherever the DOM happened to reuse.
  let stepHeadingEl = $state<HTMLElement | undefined>();
  $effect(() => {
    void step;
    stepHeadingEl?.focus();
  });

  // ---- step 1 (#8d): the anchor moment ----
  let togetherDate = $state('');
  let togetherTime = $state('');
  let anchorTz = $state('Europe/Berlin'); // matches couple.anchorTz's schema default
  let nextReunion = $state(''); // optional; '' -> null on submit

  // ---- step 2 (#2j): "sobre ti" -> becomes partner role 'him' ----
  const him = $state(freshPartner('m', 'Europe/Lisbon'));
  let himPassphraseConfirm = $state('');

  // ---- step 3 (#8e): "about {name}" -> becomes partner role 'her' ----
  const her = $state(freshPartner('f', 'Europe/Berlin'));

  let showHimPhrase = $state(false);
  let showHerPhrase = $state(false);

  let fieldErrors = $state<Record<string, string>>({});
  let submitError = $state('');
  let submitting = $state(false);

  // `same_passphrase` needs the OTHER partner's name interpolated in, which
  // a static lookup table can't do — handled as a special case via
  // t.wizard.samePassphrase() rather than a `{other}` placeholder left
  // unsubstituted in t.wizard.fieldErrors (that shipped literally as
  // "{other}" in the rendered copy — fixed here). Both the client
  // (validateStep3) and server (src/pages/api/setup/index.ts) always
  // attach this code to 'partners.her.passphrase' — the check only runs
  // once both phrases are known, which is step 3 — but this reads `field`
  // rather than hardcoding that, so it stays correct if that ever changes.
  function errorFor(field: string): string | null {
    const code = fieldErrors[field];
    if (!code) return null;
    if (code === 'same_passphrase') {
      const otherName = field === 'partners.her.passphrase' ? him.name : her.name;
      return t.wizard.samePassphrase({ otherName });
    }
    return (t.wizard.fieldErrors as Record<string, string>)[code] ?? code;
  }

  // Stable DOM id for a field's error message, shared between the input's
  // `aria-describedby` and the error `<div>`'s own `id` — the association
  // that lets a screen reader announce the error when the invalid input is
  // focused. `.` isn't a legal bare id character in practice (fine in the
  // HTML5 id grammar, but asking for trouble with CSS/JS selectors), hence
  // the swap to `-`.
  function errorId(field: string): string {
    return `${field.replace(/\./g, '-')}-error`;
  }

  // ---- client-side mirrors of the server's validation (src/pages/api/setup/index.ts) ----
  // Best-effort UX only — the server re-validates everything authoritatively
  // and is the actual source of truth (a client could always bypass this).
  function isValidDate(s: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }

  function isValidTz(tz: string): boolean {
    if (!tz) return false;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }

  function validateStep1(): boolean {
    const errors: Record<string, string> = {};
    if (!isValidDate(togetherDate)) errors['togetherSince.date'] = 'invalid_date';
    if (!/^\d{2}:\d{2}$/.test(togetherTime)) errors['togetherSince.time'] = 'invalid_time';
    if (!isValidTz(anchorTz)) errors.anchorTz = 'invalid_tz';
    if (nextReunion && !isValidDate(nextReunion)) errors.nextReunion = 'invalid_date';

    if (!errors['togetherSince.date'] && !errors['togetherSince.time'] && !errors.anchorTz) {
      const [y, m, d] = togetherDate.split('-').map(Number);
      const [hh, mm] = togetherTime.split(':').map(Number);
      const instant = zonedInstant(y, m, d, hh, mm, 0, anchorTz);
      if (instant.getTime() >= Date.now()) errors['togetherSince.date'] = 'not_past';
    }

    fieldErrors = errors;
    return Object.keys(errors).length === 0;
  }

  function validatePartnerFields(p: PartnerForm, prefix: string, errors: Record<string, string>) {
    if (!p.name.trim()) errors[`${prefix}.name`] = 'required';
    if (!isValidDate(p.birthday)) errors[`${prefix}.birthday`] = 'invalid_date';
    if (!p.city.trim()) errors[`${prefix}.city`] = 'required';
    const lat = Number(p.lat);
    if (p.lat === '' || !Number.isFinite(lat) || lat < -90 || lat > 90) errors[`${prefix}.lat`] = 'invalid_range';
    const lng = Number(p.lng);
    if (p.lng === '' || !Number.isFinite(lng) || lng < -180 || lng > 180) errors[`${prefix}.lng`] = 'invalid_range';
    if (!isValidTz(p.tz)) errors[`${prefix}.tz`] = 'invalid_tz';
    if (p.passphrase.length < 4) errors[`${prefix}.passphrase`] = 'too_short';
  }

  function validateStep2(): boolean {
    const errors: Record<string, string> = {};
    validatePartnerFields(him, 'partners.him', errors);
    if (himPassphraseConfirm !== him.passphrase) errors['partners.him.passphraseConfirm'] = 'mismatch';
    fieldErrors = errors;
    return Object.keys(errors).length === 0;
  }

  function validateStep3(): boolean {
    const errors: Record<string, string> = {};
    validatePartnerFields(her, 'partners.her', errors);
    // Identical passphrases would make POST /api/login's verifyPassphrase()
    // (src/lib/auth.ts) unable to tell the partners apart — it matches
    // whichever hash verifies first, so a shared phrase means one partner
    // could never reliably log in as themselves. Caught client-side too so
    // this doesn't surface as a confusing 400 after the whole form is filled.
    if (her.passphrase && him.passphrase && her.passphrase === him.passphrase) {
      errors['partners.her.passphrase'] = 'same_passphrase';
    }
    fieldErrors = errors;
    return Object.keys(errors).length === 0;
  }

  function next() {
    submitError = '';
    if (step === 1 && validateStep1()) step = 2;
    else if (step === 2 && validateStep2()) step = 3;
  }

  function back() {
    submitError = '';
    fieldErrors = {};
    if (step > 1) step = ((step as number) - 1) as Step;
  }

  async function finish() {
    submitError = '';
    if (!validateStep3()) return;

    submitting = true;
    try {
      const res = await fetch('/api/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          togetherSince: { date: togetherDate, time: togetherTime },
          anchorTz,
          nextReunion: nextReunion || null,
          partners: {
            him: {
              name: him.name.trim(),
              birthday: him.birthday,
              city: him.city.trim(),
              lat: Number(him.lat),
              lng: Number(him.lng),
              tz: him.tz,
              gender: him.gender,
              passphrase: him.passphrase,
              avatarKey: him.avatarKey,
            },
            her: {
              name: her.name.trim(),
              birthday: her.birthday,
              city: her.city.trim(),
              lat: Number(her.lat),
              lng: Number(her.lng),
              tz: her.tz,
              gender: her.gender,
              passphrase: her.passphrase,
              avatarKey: her.avatarKey,
            },
          },
        }),
      });

      if (res.status === 201) {
        step = 4;
        return;
      }

      if (res.status === 409) {
        // Someone else finished setup already (or a duplicate submit) —
        // there's nothing left for this wizard to do; the app is set up,
        // so just go where it now belongs.
        window.location.href = '/';
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (res.status === 400 && data.fields) {
        fieldErrors = data.fields;
        submitError = t.wizard.validationFailed;
      } else {
        submitError = t.wizard.couldNotSaveSetup;
      }
    } catch (err) {
      console.error('Wizard: setup submit failed', err);
      submitError = t.wizard.cantReachApp;
    } finally {
      submitting = false;
    }
  }

  function goToLogin() {
    window.location.href = '/login';
  }

  // ---- step indicator (mockups #8d/#2j/#8e: 3 segments, "completed" at
  // .35 opacity rose, "current" solid rose, "upcoming" a faint hairline) ----
  function segmentClass(i: number): 'done' | 'current' | 'upcoming' {
    if (i < step) return 'done';
    if (i === step) return 'current';
    return 'upcoming';
  }

  // ---- helper text on step 1: tz abbreviation for the chosen anchor tz ----
  const anchorTzAbbrev = $derived.by(() => {
    if (!isValidTz(anchorTz)) return '';
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: anchorTz, timeZoneName: 'short' }).formatToParts(
        new Date(),
      );
      return parts.find((p) => p.type === 'timeZoneName')?.value ?? anchorTz;
    } catch {
      return anchorTz;
    }
  });

  const formattedTogetherSince = $derived.by(() => {
    if (!isValidDate(togetherDate)) return '';
    const [y, m, d] = togetherDate.split('-').map(Number);
    return `${t.months[m - 1]} ${d}, ${y}`;
  });

  // ---- done screen (#2k) derived copy ----
  function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const R = 6371;
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  const distanceKm = $derived.by(() => {
    const lat1 = Number(him.lat);
    const lng1 = Number(him.lng);
    const lat2 = Number(her.lat);
    const lng2 = Number(her.lng);
    if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return null;
    return Math.round(haversineKm(lat1, lng1, lat2, lng2));
  });

  const formattedTogetherSinceEu = $derived.by(() => {
    if (!isValidDate(togetherDate)) return '';
    const [y, m, d] = togetherDate.split('-');
    return `${d}.${m}.${y}`;
  });
</script>

{#snippet fieldError(field: string)}
  {@const msg = errorFor(field)}
  {#if msg}
    <div class="field-error" id={errorId(field)}>{msg}</div>
  {/if}
{/snippet}

<div class="wizard-card">
  {#if step === 1}
    <div class="header-row">
      <span class="brand">{t.brand.name}</span>
      <span class="step-label">{t.wizard.step1OfLabel({ n: 1 })}</span>
    </div>
    <div class="progress">
      {#each [1, 2, 3] as i (i)}
        <span class="segment segment--{segmentClass(i)}"></span>
      {/each}
    </div>
    <div class="title-block">
      <h2 class="title" tabindex="-1" bind:this={stepHeadingEl}>{t.wizard.step1Title}</h2>
      <div class="subtitle">{t.wizard.step1Sub}</div>
    </div>

    <div class="field-group">
      <label class="field-label" for="together-date">{t.wizard.togetherSinceLabel}</label>
      <div class="row-inputs">
        <input
          id="together-date"
          type="date"
          class="date-input"
          bind:value={togetherDate}
          aria-invalid={!!errorFor('togetherSince.date')}
          aria-describedby={errorFor('togetherSince.date') ? errorId('togetherSince.date') : undefined}
        />
        <input
          type="time"
          class="time-input"
          bind:value={togetherTime}
          aria-label={t.wizard.togetherSinceTimeAria}
          aria-invalid={!!errorFor('togetherSince.time')}
          aria-describedby={errorFor('togetherSince.time') ? errorId('togetherSince.time') : undefined}
        />
      </div>
      {@render fieldError('togetherSince.date')}
      {@render fieldError('togetherSince.time')}
    </div>

    <div class="field-group">
      <label class="field-label" for="anchor-tz">{t.wizard.whereWasItLabel}</label>
      <input
        id="anchor-tz"
        type="text"
        class="text-input"
        placeholder={t.wizard.anchorTzPlaceholder}
        bind:value={anchorTz}
        aria-invalid={!!errorFor('anchorTz')}
        aria-describedby={errorFor('anchorTz') ? errorId('anchorTz') : undefined}
      />
      {@render fieldError('anchorTz')}
      {#if formattedTogetherSince && togetherTime && anchorTzAbbrev}
        <div class="helper-caption">
          {t.wizard.togetherSinceSummary({ date: formattedTogetherSince, time: togetherTime, tzAbbrev: anchorTzAbbrev })}
        </div>
      {/if}
    </div>

    <div class="field-group">
      <label class="field-label" for="next-reunion">{t.wizard.nextReunionLabel} <span class="optional">{t.wizard.optional}</span></label>
      <input
        id="next-reunion"
        type="date"
        class="date-input"
        bind:value={nextReunion}
        aria-invalid={!!errorFor('nextReunion')}
        aria-describedby={errorFor('nextReunion') ? errorId('nextReunion') : undefined}
      />
      {@render fieldError('nextReunion')}
    </div>

    <button type="button" class="primary-btn" onclick={next}>{t.wizard.continue}</button>
  {:else if step === 2}
    <div class="header-row">
      <span class="brand">{t.brand.name}</span>
      <span class="step-label">{t.wizard.step1OfLabel({ n: 2 })}</span>
    </div>
    <div class="progress">
      {#each [1, 2, 3] as i (i)}
        <span class="segment segment--{segmentClass(i)}"></span>
      {/each}
    </div>

    <div class="header-with-avatar">
      <AvatarPicker
        accent="rose"
        alt={him.name || 'you'}
        ariaInvalid={!!errorFor('partners.him.avatarKey')}
        ariaDescribedBy={errorFor('partners.him.avatarKey') ? errorId('partners.him.avatarKey') : undefined}
        onKeyChange={(key, preview) => {
          him.avatarKey = key;
          him.avatarPreview = preview;
        }}
      />
      <div>
        <h2 class="title" tabindex="-1" bind:this={stepHeadingEl}>{t.wizard.step2Title}</h2>
        <div class="subtitle">{t.wizard.step2Sub}</div>
      </div>
    </div>
    {@render fieldError('partners.him.avatarKey')}

    <div class="field-group">
      <label class="field-label" for="him-name">{t.wizard.nameLabel}</label>
      <input
        id="him-name"
        type="text"
        class="text-input text-input--bold"
        bind:value={him.name}
        aria-invalid={!!errorFor('partners.him.name')}
        aria-describedby={errorFor('partners.him.name') ? errorId('partners.him.name') : undefined}
      />
      {@render fieldError('partners.him.name')}
    </div>

    <div class="field-group">
      <label class="field-label" for="him-birthday">{t.wizard.birthdayLabel}</label>
      <input
        id="him-birthday"
        type="date"
        class="date-input"
        bind:value={him.birthday}
        aria-invalid={!!errorFor('partners.him.birthday')}
        aria-describedby={errorFor('partners.him.birthday') ? errorId('partners.him.birthday') : undefined}
      />
      {@render fieldError('partners.him.birthday')}
    </div>

    <!-- City search picker (owner ask: no more hand-typed lat/lng/tz) —
         fills him.city/lat/lng/tz together on selection; "edit manually"
         disclosure still exposes the same three raw fields as a fallback.
         See src/components/CityPicker.svelte's module doc comment. -->
    <CityPicker
      id="him-city"
      label={t.wizard.currentCityLabel}
      placeholder={t.wizard.cityPlaceholderHim}
      tzPlaceholder={t.wizard.tzPlaceholderHim}
      bind:city={him.city}
      bind:lat={him.lat}
      bind:lng={him.lng}
      bind:tz={him.tz}
      cityAriaInvalid={!!errorFor('partners.him.city')}
      cityAriaDescribedBy={errorFor('partners.him.city') ? errorId('partners.him.city') : undefined}
    />
    {@render fieldError('partners.him.city')}
    {@render fieldError('partners.him.lat')}
    {@render fieldError('partners.him.lng')}
    {@render fieldError('partners.him.tz')}
    <div class="helper-caption">
      {t.wizard.cityHint}
    </div>

    <!-- Beyond the mockup: step 2 has no gender toggle in #2j, added for
         symmetry with step 3's (schema needs gender on both partners). -->
    <div class="field-group">
      <span class="field-label" id="him-gender-label">{t.wizard.howWeSpeakToHim}</span>
      <div class="gender-toggle" role="group" aria-labelledby="him-gender-label">
        <button
          type="button"
          class="gender-btn"
          class:gender-btn--active={him.gender === 'm'}
          aria-pressed={him.gender === 'm'}
          onclick={() => (him.gender = 'm')}>{t.wizard.genderHe}</button
        >
        <button
          type="button"
          class="gender-btn"
          class:gender-btn--active={him.gender === 'f'}
          aria-pressed={him.gender === 'f'}
          onclick={() => (him.gender = 'f')}>{t.wizard.genderShe}</button
        >
      </div>
    </div>

    <div class="field-group">
      <label class="field-label" for="him-phrase">{t.wizard.yourPhraseLabel}</label>
      <div class="phrase-row">
        <input
          id="him-phrase"
          type={showHimPhrase ? 'text' : 'password'}
          class="text-input text-input--phrase"
          bind:value={him.passphrase}
          autocomplete="new-password"
          aria-invalid={!!errorFor('partners.him.passphrase')}
          aria-describedby={errorFor('partners.him.passphrase') ? errorId('partners.him.passphrase') : undefined}
        />
        <button
          type="button"
          class="show-toggle"
          onclick={() => (showHimPhrase = !showHimPhrase)}
          aria-label={showHimPhrase ? t.wizard.hidePhraseAria : t.wizard.showPhraseAria}>{showHimPhrase ? t.wizard.hide : t.wizard.show}</button
        >
      </div>
      {@render fieldError('partners.him.passphrase')}
      <input
        id="him-phrase-confirm"
        type={showHimPhrase ? 'text' : 'password'}
        class="text-input text-input--phrase"
        style="margin-top:8px"
        bind:value={himPassphraseConfirm}
        aria-label={t.wizard.confirmPhraseAria}
        autocomplete="new-password"
        aria-invalid={!!errorFor('partners.him.passphraseConfirm')}
        aria-describedby={errorFor('partners.him.passphraseConfirm')
          ? errorId('partners.him.passphraseConfirm')
          : undefined}
      />
      {@render fieldError('partners.him.passphraseConfirm')}
      <div class="helper-caption">{t.wizard.phraseHint}</div>
    </div>

    <div class="button-row">
      <button type="button" class="back-btn" onclick={back}>{t.wizard.back}</button>
      <button type="button" class="primary-btn" onclick={next}>{t.wizard.continue}</button>
    </div>
  {:else if step === 3}
    <div class="header-row">
      <span class="brand">{t.brand.name}</span>
      <span class="step-label">{t.wizard.step3Title({ n: 3 })}</span>
    </div>
    <div class="progress">
      {#each [1, 2, 3] as i (i)}
        <span class="segment segment--{segmentClass(i)}"></span>
      {/each}
    </div>

    <div class="header-with-avatar">
      <AvatarPicker
        accent="lavender"
        alt={her.name || 'them'}
        ariaInvalid={!!errorFor('partners.her.avatarKey')}
        ariaDescribedBy={errorFor('partners.her.avatarKey') ? errorId('partners.her.avatarKey') : undefined}
        onKeyChange={(key, preview) => {
          her.avatarKey = key;
          her.avatarPreview = preview;
        }}
      />
      <div>
        <h2 class="title" tabindex="-1" bind:this={stepHeadingEl}>{t.wizard.aboutHer({ name: her.name })}</h2>
        <div class="subtitle">{t.wizard.herHalfOfEverything}</div>
      </div>
    </div>
    {@render fieldError('partners.her.avatarKey')}

    <div class="field-group">
      <label class="field-label" for="her-name">{t.wizard.nameLabel}</label>
      <input
        id="her-name"
        type="text"
        class="text-input text-input--bold"
        bind:value={her.name}
        aria-invalid={!!errorFor('partners.her.name')}
        aria-describedby={errorFor('partners.her.name') ? errorId('partners.her.name') : undefined}
      />
      {@render fieldError('partners.her.name')}
    </div>

    <div class="field-group">
      <label class="field-label" for="her-birthday">{t.wizard.birthdayLabel}</label>
      <input
        id="her-birthday"
        type="date"
        class="date-input"
        bind:value={her.birthday}
        aria-invalid={!!errorFor('partners.her.birthday')}
        aria-describedby={errorFor('partners.her.birthday') ? errorId('partners.her.birthday') : undefined}
      />
      {@render fieldError('partners.her.birthday')}
    </div>

    <!-- City search picker (owner ask: no more hand-typed lat/lng/tz) —
         fills her.city/lat/lng/tz together on selection; "edit manually"
         disclosure still exposes the same three raw fields as a fallback.
         See src/components/CityPicker.svelte's module doc comment. -->
    <CityPicker
      id="her-city"
      label={t.wizard.currentCityLabel}
      placeholder={t.wizard.cityPlaceholderHer}
      tzPlaceholder={t.wizard.tzPlaceholderHer}
      bind:city={her.city}
      bind:lat={her.lat}
      bind:lng={her.lng}
      bind:tz={her.tz}
      cityAriaInvalid={!!errorFor('partners.her.city')}
      cityAriaDescribedBy={errorFor('partners.her.city') ? errorId('partners.her.city') : undefined}
    />
    {@render fieldError('partners.her.city')}
    {@render fieldError('partners.her.lat')}
    {@render fieldError('partners.her.lng')}
    {@render fieldError('partners.her.tz')}

    <div class="field-group">
      <span class="field-label" id="her-gender-label">{t.wizard.howWeSpeakToHer}</span>
      <div class="gender-toggle" role="group" aria-labelledby="her-gender-label">
        <button
          type="button"
          class="gender-btn"
          class:gender-btn--active={her.gender === 'm'}
          aria-pressed={her.gender === 'm'}
          onclick={() => (her.gender = 'm')}>{t.wizard.genderHe}</button
        >
        <button
          type="button"
          class="gender-btn"
          class:gender-btn--active={her.gender === 'f'}
          aria-pressed={her.gender === 'f'}
          onclick={() => (her.gender = 'f')}>{t.wizard.genderShe}</button
        >
      </div>
    </div>

    <div class="field-group">
      <label class="field-label" for="her-phrase">{t.wizard.herPhraseLabel}</label>
      <div class="phrase-row">
        <input
          id="her-phrase"
          type={showHerPhrase ? 'text' : 'password'}
          class="text-input text-input--phrase"
          bind:value={her.passphrase}
          autocomplete="new-password"
          aria-invalid={!!errorFor('partners.her.passphrase')}
          aria-describedby={errorFor('partners.her.passphrase') ? errorId('partners.her.passphrase') : undefined}
        />
        <button
          type="button"
          class="show-toggle"
          onclick={() => (showHerPhrase = !showHerPhrase)}
          aria-label={showHerPhrase ? t.wizard.hidePhraseAria : t.wizard.showPhraseAria}>{showHerPhrase ? t.wizard.hide : t.wizard.show}</button
        >
      </div>
      {@render fieldError('partners.her.passphrase')}
    </div>

    <div class="surprise-callout">
      <div class="surprise-title">{t.wizard.surprisePrompt}</div>
      <div class="surprise-body">
        {t.wizard.surpriseBody}
      </div>
    </div>

    {#if submitError}<div class="field-error submit-error" role="alert">{submitError}</div>{/if}

    <div class="button-row">
      <button type="button" class="back-btn" onclick={back} disabled={submitting}>{t.wizard.back}</button>
      <button type="button" class="primary-btn" onclick={finish} disabled={submitting}>
        {submitting ? t.wizard.saving : t.wizard.finish}
      </button>
    </div>
  {:else if step === 4}
    <div class="done-screen">
      <div class="avatar-pair">
        {#if him.avatarPreview}
          <img src={him.avatarPreview} alt={him.name} class="done-avatar done-avatar--rose" />
        {:else}
          <div class="done-avatar done-avatar--rose done-avatar--fallback">{him.name.charAt(0)}</div>
        {/if}
        <span class="dashed-link" aria-hidden="true"></span>
        {#if her.avatarPreview}
          <img src={her.avatarPreview} alt={her.name} class="done-avatar done-avatar--lavender" />
        {:else}
          <div class="done-avatar done-avatar--lavender done-avatar--fallback">{her.name.charAt(0)}</div>
        {/if}
      </div>
      <h2 class="done-title" tabindex="-1" bind:this={stepHeadingEl}>{t.wizard.doneTitle}</h2>
      <div class="done-subtitle">
        {t.wizard.doneCitiesDistance({ cityA: him.city, cityB: her.city, km: distanceKm !== null ? formatThousands(distanceKm) : null })}<br
        />{t.wizard.doneSince({ date: formattedTogetherSinceEu })}
      </div>
      <div class="done-summary">
        <div class="done-row"><span>{t.wizard.anchorTzLabel}</span><span class="done-value">{anchorTz}</span></div>
        <div class="done-row"><span>{him.name}</span><span class="done-value done-value--lavender">{him.city} ✓</span></div>
        <div class="done-row"><span>{her.name}</span><span class="done-value done-value--lavender">{her.city} ✓</span></div>
      </div>
      <!-- Copy kept verbatim from mockup #2k ("ABRIR DASHBOARD →"), but it
           navigates to /login, not directly to the dashboard: there is no
           session yet (setup never logs anyone in — POST /api/setup only
           writes rows) and src/middleware.ts would redirect an
           unauthenticated '/' request straight to /login anyway. Going
           there directly just skips that extra round trip. -->
      <button type="button" class="primary-btn primary-btn--lavender" onclick={goToLogin}>{t.wizard.openDashboard}</button>
    </div>
  {/if}
</div>

<style>
  .wizard-card {
    width: 390px;
    max-width: 100%;
    box-sizing: border-box;
    background: var(--color-bg);
    border: 1px solid var(--color-rose-border-subtle);
    border-radius: 22px;
    padding: 28px 26px 34px;
    display: flex;
    flex-direction: column;
    gap: 18px;
    font-family: var(--font-family-base);
    animation: fadeup var(--motion-fadeup-duration-sm) ease;
  }

  .header-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .brand {
    font-weight: var(--font-weight-black);
    font-size: 13px;
    letter-spacing: 0.2em;
    color: var(--color-text);
  }

  .step-label {
    font-weight: var(--font-weight-bold);
    font-size: 10.5px;
    color: var(--color-text-secondary);
  }

  .progress {
    display: flex;
    gap: 5px;
  }

  .segment {
    flex: 1;
    height: 3px;
    border-radius: 2px;
    background: var(--color-hairline);
  }

  .segment--current {
    background: var(--color-rose);
  }

  .segment--done {
    background: rgba(233, 143, 177, 0.35);
  }

  .title-block {
    margin-top: 8px;
  }

  .title {
    /* Now an <h2> (a11y fix: real heading + focus target on step change —
       see stepHeadingEl in <script>) — reset the UA default block margin
       so it stays visually identical to the plain <div> this replaced.
       Focus outline is deliberately left at the browser default (not
       suppressed): this element is focused programmatically specifically
       so sighted keyboard users can see where focus landed too. */
    margin: 0;
    font-weight: var(--font-weight-black);
    font-size: var(--font-size-title-lg);
    color: var(--color-text);
  }

  .subtitle {
    font-weight: var(--font-weight-medium);
    font-size: var(--font-size-body-sm);
    color: var(--color-text);
    opacity: 0.5;
    margin-top: 5px;
  }

  .header-with-avatar {
    display: flex;
    align-items: center;
    gap: 16px;
    margin-top: 8px;
  }

  .field-group {
    display: flex;
    flex-direction: column;
  }

  .field-label {
    font-weight: var(--font-weight-bold);
    font-size: var(--font-size-label);
    letter-spacing: var(--tracking-label);
    text-transform: uppercase;
    color: var(--color-text-secondary);
    margin-bottom: 7px;
  }

  .optional {
    text-transform: none;
    letter-spacing: normal;
    opacity: 0.7;
  }

  .row-inputs {
    display: flex;
    gap: 8px;
  }

  .text-input,
  .date-input,
  .time-input {
    width: 100%;
    box-sizing: border-box;
    background: var(--color-input);
    border: 1px solid rgba(243, 233, 241, 0.13);
    border-radius: var(--radius-input);
    padding: 13px 15px;
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-bold);
    font-size: 14px;
    color: var(--color-text);
  }

  .time-input {
    /* Wide enough for a 12-hour "05:21 PM" render — Chromium's native
       time control shows AM/PM per the OS locale regardless of this
       app's own always-24h formatting elsewhere (src/lib/dates.ts), and a
       narrower box clips the AM/PM suffix. */
    max-width: 140px;
  }

  .text-input--bold {
    font-weight: var(--font-weight-bold);
  }

  .text-input--phrase {
    letter-spacing: 0.2em;
  }

  .phrase-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .show-toggle {
    background: none;
    border: none;
    color: var(--color-text-secondary);
    font-size: 10.5px;
    font-weight: var(--font-weight-bold);
    cursor: pointer;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    flex: none;
  }

  .helper-caption {
    font-weight: var(--font-weight-medium);
    font-size: 10.5px;
    line-height: 1.6;
    color: rgba(243, 233, 241, 0.42);
    margin-top: 8px;
  }

  .field-error {
    font-weight: var(--font-weight-semibold);
    font-size: 11px;
    color: var(--color-error);
    margin-top: 6px;
  }

  .submit-error {
    text-align: center;
  }

  .gender-toggle {
    display: flex;
    gap: 10px;
  }

  .gender-btn {
    flex: 1;
    background: var(--color-input);
    border: 1px solid rgba(243, 233, 241, 0.1);
    border-radius: var(--radius-input);
    padding: 11px;
    text-align: center;
    font-weight: var(--font-weight-black);
    font-size: 13px;
    color: rgba(243, 233, 241, 0.55);
    cursor: pointer;
  }

  .gender-btn--active {
    background: rgba(233, 143, 177, 0.12);
    border: 1.5px solid var(--color-rose-border-strong);
    color: var(--color-text);
  }

  .surprise-callout {
    background: linear-gradient(135deg, rgba(233, 143, 177, 0.12), rgba(180, 154, 232, 0.08));
    border: 1px solid var(--color-rose-border);
    border-radius: 13px;
    padding: 13px 15px;
  }

  .surprise-title {
    font-weight: var(--font-weight-black);
    font-size: 10px;
    letter-spacing: 0.12em;
    color: var(--color-rose);
    margin-bottom: 4px;
  }

  .surprise-body {
    font-weight: var(--font-weight-medium);
    font-size: 11.5px;
    line-height: 1.6;
    color: rgba(243, 233, 241, 0.65);
  }

  .button-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .back-btn {
    background: none;
    border: none;
    color: var(--color-text-secondary);
    font-weight: var(--font-weight-bold);
    font-size: 12px;
    cursor: pointer;
    padding: 14px 4px;
  }

  .back-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .primary-btn {
    flex: 1;
    background: var(--color-rose);
    color: var(--color-on-rose);
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-black);
    font-size: 13.5px;
    letter-spacing: var(--tracking-button-lg);
    border: none;
    border-radius: var(--radius-input);
    padding: 14px;
    text-align: center;
    cursor: pointer;
    width: 100%;
  }

  .primary-btn:disabled {
    opacity: 0.7;
    cursor: default;
  }

  .primary-btn--lavender {
    background: var(--color-lavender);
    color: var(--color-on-lavender);
    margin-top: 24px;
  }

  /* ---- done screen (#2k) ---- */
  .done-screen {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
  }

  .avatar-pair {
    display: flex;
    align-items: center;
  }

  .done-avatar {
    width: 58px;
    height: 58px;
    border-radius: 50%;
    object-fit: cover;
    position: relative;
    z-index: 1;
  }

  .done-avatar--fallback {
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: var(--font-weight-black);
    font-size: 20px;
    color: var(--color-text);
    background: var(--color-card);
  }

  .done-avatar--rose {
    border: 2px solid var(--color-rose);
  }

  .done-avatar--lavender {
    border: 2px solid var(--color-lavender);
  }

  .dashed-link {
    width: 52px;
    height: 2px;
    background: repeating-linear-gradient(90deg, var(--color-lavender) 0 5px, transparent 5px 10px);
  }

  .done-title {
    /* Also an <h2> now (see .title's comment above) — explicit margin on
       every side so the UA default doesn't add unwanted margin-bottom. */
    margin: 26px 0 0;
    font-weight: var(--font-weight-black);
    font-size: var(--font-size-title-lg);
    color: var(--color-text);
  }

  .done-subtitle {
    font-weight: var(--font-weight-medium);
    font-size: var(--font-size-body-sm);
    color: rgba(243, 233, 241, 0.55);
    margin-top: 8px;
  }

  .done-summary {
    width: 100%;
    display: flex;
    flex-direction: column;
    margin-top: 26px;
    border-top: 1px dashed var(--color-hairline);
    padding-top: 14px;
  }

  .done-row {
    display: flex;
    justify-content: space-between;
    padding: 7px 2px;
    font-weight: var(--font-weight-semibold);
    font-size: 11.5px;
  }

  .done-row span:first-child {
    color: var(--color-text-secondary);
  }

  .done-value {
    color: var(--color-text);
  }

  .done-value--lavender {
    color: var(--color-lavender);
  }
</style>
