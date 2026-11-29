
<script lang="ts">
  // Profile & preferences (Task 18, design #4b). Shows BOTH partners; only
  // the SESSION partner's own fields are ever editable here (the PATCH
  // routes below are scoped to `locals.partner.id` server-side too — see
  // src/pages/api/profile/index.ts's header comment — so there's no way
  // for this UI to even attempt editing the other partner). Couple-level
  // settings (together-since, next reunion) are editable by EITHER
  // partner, per the task brief and the "change it in profile" note on
  // src/components/home/MilestoneDetail.svelte's together station.
  //
  // No interactive mockup exists beyond the static #4b display card (every
  // row's "›" is just an affordance hint, no sub-screen shown) — the
  // inline row -> form editing below is this task's own house-style
  // choice, same idiom as MilestoneDetail's date/words editing and
  // Profile's sibling panes (Compose, AddMemory, ...). #4b is a phone
  // design; from tablet width up the same cards are laid out in two
  // columns, and at desktop width the page sits in the same centred
  // window as the app shell (styles/tokens.css `.app-window`, applied in
  // profile.astro) with its top bar where the shell's header is.
  import AvatarPicker from './setup/AvatarPicker.svelte';
  import CityPicker from './CityPicker.svelte';
  import { wallClock } from '../lib/dates';
  import { setLang, t, LANGUAGES, LANGUAGE_NAMES, type Lang } from '../lib/i18n';
  import type { SafeCouple, SafePartner } from '../lib/safe';

  interface Props {
    me: SafePartner;
    partners: SafePartner[];
    couple: SafeCouple;
  }

  let { me, partners, couple }: Props = $props();

  // i18n (Task 18): Profile is its own client:load island (not nested
  // under Shell.svelte), so it needs its own setLang() call — see
  // src/lib/i18n/index.ts's header comment on why this must happen once,
  // synchronously, before this component's template first renders.
  setLang(me.lang);

  const otherPartner = $derived(partners.find((p) => p.id !== me.id) ?? me);
  const ringClass = me.role === 'him' ? 'ring--rose' : 'ring--lavender';

  function longDate(ymd: string): string {
    const [y, m, d] = ymd.split('-').map(Number);
    return `${t.months[m - 1]} ${d}, ${y}`;
  }

  const sinceLabel = $derived.by(() => {
    const w = wallClock(new Date(couple.togetherSinceUtc), couple.anchorTz);
    return `${t.months[w.m - 1]} ${w.d}, ${w.y}`;
  });

  const togetherSinceTimeLabel = $derived.by(() => {
    const w = wallClock(new Date(couple.togetherSinceUtc), couple.anchorTz);
    return `${String(w.hh).padStart(2, '0')}:${String(w.mm).padStart(2, '0')}`;
  });

  // ---- avatar ----
  // (The hero AvatarPicker owns its own optimistic blob preview; this
  // component only needs `me` — see onAvatarKeyChange below.)

  // ---- generic single-flight edit state: only one row editable at once ----
  type EditField = 'name' | 'city' | 'birthday' | 'gender' | 'phrase' | 'togetherSince' | 'nextReunion' | null;
  let editing = $state<EditField>(null);
  let saving = $state(false);
  let saveError = $state<string | null>(null);

  function startEdit(field: EditField) {
    saveError = null;
    editing = field;
    if (field === 'name') nameDraft = me.name;
    if (field === 'city') {
      cityDraft = me.city;
      latDraft = String(me.lat);
      lngDraft = String(me.lng);
      tzDraft = me.tz;
    }
    if (field === 'birthday') birthdayDraft = me.birthday;
    if (field === 'gender') genderDraft = me.gender;
    if (field === 'togetherSince') {
      const w = wallClock(new Date(couple.togetherSinceUtc), couple.anchorTz);
      togetherDateDraft = `${w.y}-${String(w.m).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`;
      togetherTimeDraft = `${String(w.hh).padStart(2, '0')}:${String(w.mm).padStart(2, '0')}`;
    }
    if (field === 'nextReunion') nextReunionDraft = couple.nextReunion ?? '';
  }

  function cancelEdit() {
    editing = null;
    saveError = null;
  }

  async function patchProfile(body: { partner?: Record<string, unknown>; couple?: Record<string, unknown> }) {
    saving = true;
    saveError = null;
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        saveError = t.profile.saveError;
        return false;
      }
      const data = await res.json();
      me = data.me;
      couple = data.couple;
      editing = null;
      return true;
    } catch {
      saveError = t.profile.networkError;
      return false;
    } finally {
      saving = false;
    }
  }

  // ---- name ----
  let nameDraft = $state('');
  async function saveName() {
    if (!nameDraft.trim()) return;
    await patchProfile({ partner: { name: nameDraft.trim() } });
  }

  // ---- city (via CityPicker — see src/components/CityPicker.svelte's
  // module doc comment; the "location details" manual-disclosure toggle
  // now lives inside that shared component, not here) ----
  let cityDraft = $state('');
  let latDraft = $state('');
  let lngDraft = $state('');
  let tzDraft = $state('');
  async function saveCity() {
    const lat = Number(latDraft);
    const lng = Number(lngDraft);
    if (!cityDraft.trim() || !Number.isFinite(lat) || !Number.isFinite(lng) || !tzDraft.trim()) return;
    await patchProfile({ partner: { city: cityDraft.trim(), lat, lng, tz: tzDraft.trim() } });
  }

  // ---- birthday ----
  let birthdayDraft = $state('');
  async function saveBirthday() {
    if (!birthdayDraft) return;
    await patchProfile({ partner: { birthday: birthdayDraft } });
  }

  // ---- gender ("how we speak to you") ----
  let genderDraft = $state<'m' | 'f'>('m');
  async function saveGender(g: 'm' | 'f') {
    genderDraft = g;
    await patchProfile({ partner: { gender: g } });
  }

  // ---- language ----
  let langSaving = $state<Lang | null>(null);
  async function selectLanguage(lang: Lang) {
    if (lang === me.lang) return;
    langSaving = lang;
    const ok = await patchProfile({ partner: { lang } });
    // Full reload, not a local re-render: every dictionary reference in
    // the app was captured at module-init time via setLang() (see that
    // function's own comment) — the only correct way to re-render the
    // WHOLE app in the new language is a fresh page load, which re-runs
    // setLang(me.lang) from the freshly-saved value server-side.
    if (ok) window.location.reload();
    langSaving = null;
  }

  // ---- together since / next reunion (couple-level, either partner) ----
  let togetherDateDraft = $state('');
  let togetherTimeDraft = $state('');
  async function saveTogetherSince() {
    if (!togetherDateDraft || !togetherTimeDraft) return;
    await patchProfile({ couple: { togetherSince: { date: togetherDateDraft, time: togetherTimeDraft } } });
  }

  let nextReunionDraft = $state('');
  async function saveNextReunion() {
    await patchProfile({ couple: { nextReunion: nextReunionDraft || null } });
  }
  async function clearNextReunion() {
    nextReunionDraft = '';
    await patchProfile({ couple: { nextReunion: null } });
  }

  // ---- passphrase ----
  let showPhraseForm = $state(false);
  let currentPhrase = $state('');
  let newPhrase = $state('');
  let phraseSaving = $state(false);
  let phraseError = $state<string | null>(null);
  let phraseSaved = $state(false);

  async function savePassphrase() {
    phraseSaving = true;
    phraseError = null;
    phraseSaved = false;
    try {
      const res = await fetch('/api/profile/passphrase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current: currentPhrase, next: newPhrase }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const errors = t.profile.passphraseErrors as Record<string, string>;
        phraseError = (data.error && errors[data.error]) || errors.default;
        return;
      }
      phraseSaved = true;
      currentPhrase = '';
      newPhrase = '';
      showPhraseForm = false;
    } catch {
      phraseError = t.profile.networkError;
    } finally {
      phraseSaving = false;
    }
  }

  // ---- avatar upload ----
  // /api/profile/avatar persists the key AND returns the server-computed
  // avatarUrl; adopting both into `me` keeps every other avatar surface
  // on this page (topbar img) in sync without a reload. Reassignment, not
  // mutation: `me` arrives from the Astro island as a plain object, and
  // reassignment is this file's established reactive pattern (see
  // patchProfile's `me = data.me`).
  function onAvatarKeyChange(key: string | null, _previewUrl: string | null, avatarUrl?: string | null) {
    if (key && avatarUrl) me = { ...me, avatarKey: key, avatarUrl };
  }

  // ---- sign out ----
  let signingOut = $state(false);
  async function signOut() {
    signingOut = true;
    try {
      await fetch('/api/logout', { method: 'POST' });
    } catch {
      // Best-effort — redirecting to /login either way is still correct:
      // a stale/failed logout call just means the cookie/session outlives
      // this tab slightly longer, not a stuck UI.
    }
    window.location.href = '/login';
  }
</script>

<div class="profile">
  <div class="topbar">
    <div class="topbar-left">
      <a href="/" class="back-btn" aria-label={t.profile.back}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="m15 18-6-6 6-6" />
        </svg>
        <span class="back-label">{t.profile.back}</span>
      </a>
      <img src="/logo.svg" alt={t.brand.name} class="logo" />
      <span class="wordmark" aria-hidden="true">{t.brand.name}</span>
    </div>
    <a href="/" class="avatar-link" aria-label={t.profile.back}>
      <img src={me.avatarUrl} alt={me.name} class="avatar avatar--sm {ringClass}" />
    </a>
  </div>

  <div class="content">
  <div class="col">
  <div class="hero card">
    <div class="hero-avatar-wrap">
      <AvatarPicker
        accent={me.role === 'him' ? 'rose' : 'lavender'}
        alt={me.name}
        endpoint="/api/profile/avatar"
        onKeyChange={onAvatarKeyChange}
        initialUrl={me.avatarKey ? me.avatarUrl : null}
      />
    </div>
    <div class="hero-body">
      <div class="hero-name">{me.name}</div>
      <div class="hero-sub">{t.profile.withSince({ name: otherPartner.name, date: sinceLabel })}</div>
    </div>
  </div>

  <div class="card">
    <div class="card-label">{t.profile.aboutYou}</div>

    <div class="row">
      <span class="row-label">{t.profile.birthday}</span>
      {#if editing === 'birthday'}
        <div class="row-edit">
          <input type="date" bind:value={birthdayDraft} class="row-input" />
          <button type="button" class="row-save" onclick={saveBirthday} disabled={saving}>{saving ? t.profile.saving : t.profile.save}</button>
          <button type="button" class="row-cancel" onclick={cancelEdit}>{t.profile.cancel}</button>
        </div>
      {:else}
        <button type="button" class="row-value row-value--btn nums" onclick={() => startEdit('birthday')}>
          {longDate(me.birthday)} <span class="chev">›</span>
        </button>
      {/if}
    </div>

    <div class="row">
      <span class="row-label">{t.profile.currentCity}</span>
      {#if editing === 'city'}
        <div class="row-edit row-edit--wide">
          <CityPicker
            id="profile-city"
            label={t.profile.currentCity}
            hideLabel
            placeholder={t.profile.cityLabel}
            bind:city={cityDraft}
            bind:lat={latDraft}
            bind:lng={lngDraft}
            bind:tz={tzDraft}
          />
          <div class="row-edit-actions">
            <button type="button" class="row-save" onclick={saveCity} disabled={saving}>{saving ? t.profile.saving : t.profile.save}</button>
            <button type="button" class="row-cancel" onclick={cancelEdit}>{t.profile.cancel}</button>
          </div>
        </div>
      {:else}
        <button type="button" class="row-value row-value--btn" onclick={() => startEdit('city')}>
          {me.city} <span class="chev">›</span>
        </button>
      {/if}
    </div>

    <div class="row">
      <span class="row-label">{t.profile.howWeSpeak}</span>
      {#if editing === 'gender'}
        <div class="row-edit">
          <div class="gender-toggle">
            <button type="button" class="gender-btn" class:gender-btn--active={me.gender === 'm'} onclick={() => saveGender('m')} disabled={saving}>{t.profile.genderHe}</button>
            <button type="button" class="gender-btn" class:gender-btn--active={me.gender === 'f'} onclick={() => saveGender('f')} disabled={saving}>{t.profile.genderShe}</button>
          </div>
          <button type="button" class="row-cancel" onclick={cancelEdit}>{t.profile.cancel}</button>
        </div>
      {:else}
        <button type="button" class="row-value row-value--btn" onclick={() => startEdit('gender')}>
          {me.gender === 'm' ? t.profile.genderHe : t.profile.genderShe} <span class="chev">›</span>
        </button>
      {/if}
    </div>

    <div class="row row--last">
      <span class="row-label">{t.profile.yourPhrase}</span>
      <button type="button" class="row-value row-value--btn nums" onclick={() => (showPhraseForm = !showPhraseForm)}>
        •••••••• <span class="row-change">{t.profile.change}</span>
      </button>
    </div>
    {#if showPhraseForm}
      <div class="phrase-form">
        <div class="phrase-title">{t.profile.passphraseChangeTitle}</div>
        <input type="password" bind:value={currentPhrase} class="row-input" placeholder={t.profile.currentPhraseLabel} autocomplete="current-password" />
        <input type="password" bind:value={newPhrase} class="row-input" placeholder={t.profile.newPhraseLabel} autocomplete="new-password" />
        {#if phraseError}<div class="error">{phraseError}</div>{/if}
        {#if phraseSaved}<div class="success">{t.profile.phraseSaved}</div>{/if}
        <div class="row-edit-actions">
          <button type="button" class="row-save" onclick={savePassphrase} disabled={phraseSaving || currentPhrase.length === 0 || newPhrase.length < 4}>
            {phraseSaving ? t.profile.saving : t.profile.save}
          </button>
          <button type="button" class="row-cancel" onclick={() => (showPhraseForm = false)}>{t.profile.cancel}</button>
        </div>
      </div>
    {/if}
  </div>

  </div>

  <div class="col">
  <div class="card">
    <div class="card-label">{t.profile.preferences}</div>
    <div class="row row--last">
      <span class="row-label">{t.profile.language}</span>
      <div class="lang-options">
        {#each LANGUAGES as lang (lang)}
          <button
            type="button"
            class="lang-pill"
            class:lang-pill--active={me.lang === lang}
            onclick={() => selectLanguage(lang)}
            disabled={langSaving !== null}
          >
            {LANGUAGE_NAMES[lang]}{#if langSaving === lang}…{/if}
          </button>
        {/each}
      </div>
    </div>
  </div>

  <div class="card">
    <div class="card-label">{t.profile.us}</div>

    <div class="row">
      <span class="row-label">{t.profile.togetherSince}</span>
      {#if editing === 'togetherSince'}
        <div class="row-edit">
          <input type="date" bind:value={togetherDateDraft} class="row-input" />
          <input type="time" bind:value={togetherTimeDraft} class="row-input" />
          <button type="button" class="row-save" onclick={saveTogetherSince} disabled={saving}>{saving ? t.profile.saving : t.profile.save}</button>
          <button type="button" class="row-cancel" onclick={cancelEdit}>{t.profile.cancel}</button>
        </div>
      {:else}
        <button type="button" class="row-value row-value--btn nums" onclick={() => startEdit('togetherSince')}>
          {sinceLabel} · {togetherSinceTimeLabel} <span class="chev">›</span>
        </button>
      {/if}
    </div>

    <div class="row">
      <span class="row-label">{t.profile.nextReunion}</span>
      {#if editing === 'nextReunion'}
        <div class="row-edit">
          <input type="date" bind:value={nextReunionDraft} class="row-input" />
          <button type="button" class="row-save" onclick={saveNextReunion} disabled={saving}>{saving ? t.profile.saving : t.profile.save}</button>
          {#if couple.nextReunion}
            <button type="button" class="row-cancel" onclick={clearNextReunion} disabled={saving}>{t.profile.clearReunion}</button>
          {/if}
          <button type="button" class="row-cancel" onclick={cancelEdit}>{t.profile.cancel}</button>
        </div>
      {:else}
        <button type="button" class="row-value row-value--btn nums" onclick={() => startEdit('nextReunion')}>
          {couple.nextReunion ? longDate(couple.nextReunion) : t.profile.unset} <span class="row-change">{t.profile.edit}</span>
        </button>
      {/if}
    </div>

    <div class="row row--last">
      <span class="row-label">{t.profile.anchorTimezone}</span>
      <span class="row-value">{couple.anchorTz}</span>
    </div>
  </div>

  </div>

  <div class="foot">
  {#if saveError}<div class="error error--center">{saveError}</div>{/if}

  <button type="button" class="sign-out" onclick={signOut} disabled={signingOut}>
    {signingOut ? t.profile.signingOut : t.profile.signOut}
  </button>
  </div>
  </div>
</div>

<style>
  .profile {
    width: 390px;
    max-width: 100%;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 4px 16px 16px;
    font-family: var(--font-family-base);
  }

  /* Phone: these three wrappers dissolve, so every card is a direct item
     of `.profile`'s single flex column exactly as #4b stacks them. They
     only become boxes in the two-column layout below. */
  .content,
  .col,
  .foot {
    display: contents;
  }

  .wordmark {
    display: none;
  }

  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 4px 8px;
  }

  .topbar-left {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .back-btn {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--color-text-secondary);
    text-decoration: none;
    cursor: pointer;
  }

  .back-btn:hover {
    opacity: 0.85;
  }

  .back-label {
    font-weight: var(--font-weight-bold);
    font-size: 10.5px;
  }

  .avatar-link {
    display: flex;
    text-decoration: none;
  }

  .avatar-link:hover {
    opacity: 0.85;
  }

  .logo {
    width: 34px;
    height: 34px;
    border-radius: 9px;
    object-fit: cover;
  }

  .avatar {
    border-radius: 50%;
    object-fit: cover;
    box-sizing: border-box;
  }

  .avatar--sm {
    width: 32px;
    height: 32px;
    border: 2px solid transparent;
  }

  .ring--rose {
    border-color: var(--color-rose);
    box-shadow: 0 0 10px rgba(233, 143, 177, 0.4);
  }

  .ring--lavender {
    border-color: var(--color-lavender);
    box-shadow: 0 0 10px rgba(180, 154, 232, 0.4);
  }

  .card {
    background: var(--color-card);
    border: 1px solid var(--color-hairline);
    border-radius: var(--radius-card-lg);
    box-sizing: border-box;
  }

  .hero {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 14px 16px;
  }

  .hero-body {
    flex: 1;
    min-width: 0;
  }

  .hero-name {
    font-weight: var(--font-weight-black);
    font-size: 17px;
    color: var(--color-text);
  }

  .hero-sub {
    font-weight: var(--font-weight-semibold);
    font-size: 10.5px;
    color: var(--color-text-secondary);
    margin-top: 2px;
  }

  .card-label {
    padding: 10px 16px 2px;
    font-weight: var(--font-weight-bold);
    font-size: 9.5px;
    letter-spacing: 0.14em;
    color: var(--color-text-muted);
  }

  .row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    padding: 12px 16px;
    border-bottom: 1px solid var(--color-hairline);
    flex-wrap: wrap;
  }

  .row--last {
    border-bottom: none;
  }

  .row-label {
    font-weight: var(--font-weight-semibold);
    font-size: 12.5px;
    color: var(--color-text-secondary);
    flex: none;
  }

  .row-value {
    font-weight: var(--font-weight-bold);
    font-size: 12.5px;
    color: var(--color-text);
  }

  .row-value--btn {
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    font-family: var(--font-family-base);
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .chev {
    color: var(--color-text-muted);
  }

  .row-change {
    color: var(--color-rose);
    letter-spacing: 0;
  }

  .row-edit {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    width: 100%;
  }

  .row-edit--wide {
    flex-direction: column;
    align-items: stretch;
  }

  .row-edit-actions {
    display: flex;
    gap: 6px;
  }

  .row-input {
    background: var(--color-input);
    border: 1px solid var(--color-hairline);
    border-radius: var(--radius-input);
    padding: 8px 10px;
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-semibold);
    font-size: 12px;
    color: var(--color-text);
    box-sizing: border-box;
    width: 100%;
  }

  .row-save,
  .row-cancel {
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-bold);
    font-size: 11px;
    border-radius: var(--radius-pill);
    padding: 6px 12px;
    cursor: pointer;
    border: none;
  }

  .row-save {
    background: var(--color-rose);
    color: var(--color-on-rose);
  }

  .row-save:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .row-cancel {
    background: rgba(243, 233, 241, 0.06);
    color: var(--color-text-secondary);
  }

  .gender-toggle {
    display: flex;
    gap: 8px;
  }

  .gender-btn {
    background: var(--color-input);
    border: 1px solid var(--color-hairline);
    border-radius: var(--radius-input);
    padding: 8px 12px;
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-bold);
    font-size: 12px;
    color: var(--color-text-secondary);
    cursor: pointer;
  }

  .gender-btn--active {
    background: rgba(233, 143, 177, 0.12);
    border-color: var(--color-rose-border-strong);
    color: var(--color-text);
  }

  .phrase-form {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 0 16px 14px;
  }

  .phrase-title {
    font-weight: var(--font-weight-bold);
    font-size: 11px;
    color: var(--color-text-secondary);
  }

  .lang-options {
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
  }

  .lang-pill {
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: var(--color-input);
    border: 1px solid var(--color-hairline);
    border-radius: var(--radius-input);
    padding: 10px 14px;
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-semibold);
    font-size: 13px;
    color: rgba(243, 233, 241, 0.6);
    cursor: pointer;
    text-align: left;
  }

  .lang-pill--active {
    background: rgba(233, 143, 177, 0.12);
    border-color: var(--color-rose-border-strong);
    color: var(--color-text);
    font-weight: var(--font-weight-bold);
  }

  .lang-pill:disabled {
    opacity: 0.7;
    cursor: default;
  }

  .error {
    font-weight: var(--font-weight-semibold);
    font-size: 11px;
    color: var(--color-error);
  }

  .error--center {
    text-align: center;
  }

  .success {
    font-weight: var(--font-weight-semibold);
    font-size: 11px;
    color: var(--color-lavender);
  }

  .sign-out {
    background: none;
    border: none;
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-bold);
    font-size: 12px;
    color: var(--color-error);
    text-align: center;
    padding: 6px 0 2px;
    cursor: pointer;
  }

  .sign-out:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .hero-avatar-wrap :global(.avatar-picker) {
    gap: 0;
  }

  /* ---- tablet and up: two columns of cards, centred in the page ---- */
  @media (min-width: 768px) {
    .profile {
      width: 100%;
      min-height: 100%;
      padding: 0;
      gap: 0;
    }

    .topbar {
      padding: 18px 20px 0;
    }

    .content {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 16px;
      align-items: start;
      width: 100%;
      max-width: 840px;
      box-sizing: border-box;
      padding: 24px 32px 28px;
      /* Auto margins in a flex column: centred on both axes while there is
         room, and pinned to the top (never clipped) once there isn't. */
      margin: auto;
    }

    .col {
      display: flex;
      flex-direction: column;
      gap: 16px;
      min-width: 0;
    }

    .foot {
      grid-column: 1 / -1;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
    }
  }

  /* ---- desktop: inside the app window, top bar aligned with the shell's
     header (Header.svelte `.header--desktop`: 24px/32px, wordmark left,
     32px avatar right) so entering/leaving the profile doesn't move the
     chrome ---- */
  @media (min-width: 1200px) {
    .profile {
      height: 100%;
      min-height: 0;
      overflow-y: auto;
    }

    .topbar {
      padding: 24px 32px 0;
    }

    .logo {
      display: none;
    }

    .wordmark {
      display: inline;
      font-weight: var(--font-weight-black);
      font-size: 17px;
      letter-spacing: 0.22em;
      color: var(--color-text);
      margin-left: 8px;
    }
  }
</style>
