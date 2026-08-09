<script lang="ts">
  // Ported from design_handoff_contigo/Contigo Mockups.dc.html (#2h login,
  // #2i error state) and Contigo Prototype.dc.html (submit()/shake/screen
  // transition mechanics; #3e welcome-with-hearts). See that file's
  // `Component.submit()` for the reference login->welcome->home flow this
  // mirrors (here: login->welcome, then a hard redirect to `/`).
  //
  // i18n (Task 18): no partner is authenticated yet at /login, so there is
  // no `lang` preference to read — this always renders from the English
  // dict (README "English default"), same reasoning as Wizard.svelte. `t`
  // is imported directly rather than via setLang() since there's nothing
  // to switch away from `en`, its module-level default.
  import { t } from '../lib/i18n';

  type ErrorState = 'none' | 'wrong' | 'rate_limited' | 'network';

  let phrase = $state('');
  let loading = $state(false);
  let errorState = $state<ErrorState>('none');
  // Never rendered before the first 401 response arrives (only read while
  // errorState === 'wrong'), so the initial value is arbitrary.
  let attemptsLeftCount = $state(0);
  let retryAfterMin = $state(0);
  // Bumped on every failed attempt; keying the input row on it forces
  // Svelte to remount the element so the `shake` keyframe re-triggers on
  // consecutive errors (a repeated class name alone would not restart a
  // still-running/just-finished CSS animation) — same effect as the
  // prototype's `shake` counter driving `shakeAnim`.
  let shakeKey = $state(0);

  let screen = $state<'login' | 'welcome'>('login');
  let welcome = $state<{ name: string; gender: 'm' | 'f'; avatarUrl: string } | null>(null);

  let inputEl: HTMLInputElement | undefined;
  let redirectTimer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => {
    // Depends on both `screen` and `shakeKey`: the {#key shakeKey} block
    // below remounts a fresh <input> on every failed attempt (see the
    // comment on `shakeKey`), which drops focus — re-running this effect
    // on that remount (rather than only on the initial `screen` change) is
    // what gets focus back without relying on the (removed) `autofocus`
    // attribute, which browsers don't reliably honor on elements inserted
    // after the initial page load anyway.
    void shakeKey;
    if (screen === 'login') inputEl?.focus();
  });

  $effect(() => {
    // Cancel a pending welcome->/ redirect if the component is torn down
    // first (e.g. client-side navigation away mid-transition).
    return () => clearTimeout(redirectTimer);
  });

  function onInput() {
    // Mirrors the prototype's onPhrase handler: typing clears the error line.
    errorState = 'none';
  }

  function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    submit();
  }

  async function submit() {
    if (loading || screen !== 'login') return;
    loading = true;
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phrase }),
      });
      const data = await res.json();

      if (res.ok) {
        welcome = { name: data.name, gender: data.gender, avatarUrl: data.avatarUrl };
        screen = 'welcome';
        redirectTimer = setTimeout(() => {
          window.location.href = '/';
        }, 2300);
        return;
      }

      if (res.status === 429) {
        errorState = 'rate_limited';
        retryAfterMin = data.retryAfterMin ?? 0;
      } else {
        errorState = 'wrong';
        attemptsLeftCount = data.attemptsLeft ?? 0;
      }
      shakeKey += 1;
    } catch (err) {
      console.error('login: request failed', err);
      errorState = 'network';
    } finally {
      loading = false;
    }
  }

  const HEART_PATH =
    'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z';
  const HEART_COUNT = 3;
  const HEART_INDICES = Array.from({ length: HEART_COUNT }, (_, i) => i);
</script>

{#if screen === 'login'}
  <div class="card login-card">
    <img src="/logo.svg" alt={t.brand.name} class="logo" />
    <div class="title">{t.brand.name}</div>
    <div class="subtitle">{t.login.subtitle}</div>

    <form class="login-form" onsubmit={handleSubmit}>
      {#key shakeKey}
        <div class="input-row" class:input-row--error={errorState !== 'none'}>
          <input
            bind:this={inputEl}
            type="password"
            name="phrase"
            autocomplete="current-password"
            aria-label={t.login.phraseAriaLabel}
            placeholder={t.login.phrasePlaceholder}
            class="phrase-input"
            bind:value={phrase}
            disabled={loading}
            oninput={onInput}
          />
        </div>
      {/key}

      <!-- i18n: whole parameterized messages (Task 18) — not a template to translate piecewise. -->
      {#if errorState === 'wrong'}
        <div class="error-line" role="alert">{t.login.errorWrong({ attemptsLeft: attemptsLeftCount })}</div>
      {:else if errorState === 'rate_limited'}
        <div class="error-line" role="alert">{t.login.errorRateLimited({ minutes: retryAfterMin })}</div>
      {:else if errorState === 'network'}
        <div class="error-line" role="alert">{t.login.errorNetwork}</div>
      {/if}

      <button type="submit" class="submit-btn" disabled={loading}> {t.login.submit} </button>
    </form>

    <div class="helper-text">{t.login.helperLine1}<br />{t.login.helperLine2}</div>
  </div>
{:else if welcome}
  <div class="card welcome-card">
    <img src={welcome.avatarUrl} alt={welcome.name} class="welcome-avatar" />
    <div class="welcome-title">
      <!-- i18n: gendered greeting — "bienvenido"/"bienvenida" is design copy that
           is never translated (see README), but Task 18 still needs this whole
           interpolated line as one message, not word-by-word. -->
      {t.login.welcomeGreeting({ name: welcome.name, gender: welcome.gender })}
    </div>
    <div class="welcome-subtitle">{t.login.welcomeSubtitle}</div>
    <div class="hearts">
      {#each HEART_INDICES as i (i)}
        <svg class="heart" style="animation-delay: calc(var(--motion-heartfill-stagger) * {i})" viewBox="0 0 24 24"
          ><path d={HEART_PATH} /></svg
        >
      {/each}
    </div>
  </div>
{/if}

<style>
  /* ---- shared card shell — mockup #2h/#3e, prototype device-frame ---- */
  .card {
    width: 390px;
    max-width: 100%;
    box-sizing: border-box;
    background: var(--color-bg);
    border: 1px solid var(--color-rose-border-subtle);
    /* No token matches this "screen card at desktop width" radius; taken
       from the prototype's outer device-frame container (the closest
       source establishing this container's real radius, since no desktop
       mockup exists for /login). */
    border-radius: 22px;
    display: flex;
    flex-direction: column;
    align-items: center;
    /* no token matches this exact duration (tokens have 0.3s/0.5s) */
    animation: fadeup 0.4s ease;
    font-family: var(--font-family-base);
  }

  .login-card {
    padding: 86px 32px 56px;
  }

  .welcome-card {
    padding: 150px 32px;
  }

  .login-form {
    /* Transparent wrapper: the <form> exists purely for real submit
       semantics (Enter-to-submit, password-manager save) — display:contents
       makes its children flex items of .card directly, so it changes zero
       layout versus the pre-<form> markup. */
    display: contents;
  }

  .logo {
    width: 84px;
    height: 84px;
    border-radius: 20px; /* no exact token; mockup/prototype literal */
    object-fit: cover;
  }

  .title {
    font-weight: var(--font-weight-black);
    font-size: 20px; /* no token matches this exact size (title-lg is 22px) */
    letter-spacing: 0.24em; /* no token matches this exact tracking */
    color: var(--color-text);
    margin-top: 20px;
  }

  .subtitle {
    font-weight: var(--font-weight-medium);
    font-size: 13px; /* no token matches this exact size (body-sm is 12.5px) */
    color: var(--color-text);
    opacity: 0.5;
    margin: 10px 0 36px;
  }

  .input-row {
    width: 100%;
    box-sizing: border-box;
    background: var(--color-card);
    border: 1.5px solid rgba(243, 233, 241, 0.14);
    border-radius: var(--radius-card-sm);
    padding: 15px 18px;
  }

  .input-row--error {
    /* rgba(214,106,120,.65) === var(--color-error) at 65% alpha */
    border-color: rgba(214, 106, 120, 0.65);
    box-shadow: 0 0 0 3px rgba(214, 106, 120, 0.1);
    animation: shake var(--motion-shake-duration) ease;
  }

  .phrase-input {
    width: 100%;
    border: none;
    outline: none;
    background: transparent;
    /* Form controls don't inherit font-family from the page by default
       (browser UA stylesheets), so this needs to stay explicit even
       though .card sets it for everything else. */
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-semibold);
    font-size: var(--font-size-body-lg);
    color: var(--color-text);
    letter-spacing: 0.18em;
  }

  .phrase-input::placeholder {
    color: var(--color-text-muted);
    letter-spacing: normal;
  }

  .error-line {
    width: 100%;
    font-weight: var(--font-weight-semibold);
    font-size: 11.5px;
    color: var(--color-error);
    margin-top: 10px;
  }

  .submit-btn {
    width: 100%;
    margin-top: 14px;
    background: var(--color-rose);
    color: var(--color-on-rose);
    /* Same as .phrase-input: form controls need this set explicitly. */
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-black);
    font-size: 13.5px;
    letter-spacing: 0.1em; /* no token matches this exact tracking */
    border: none;
    border-radius: var(--radius-card-sm);
    padding: 14px;
    text-align: center;
    cursor: pointer;
  }

  .submit-btn:disabled {
    opacity: 0.7;
    cursor: default;
  }

  .submit-btn:hover:not(:disabled) {
    filter: brightness(1.08);
  }

  .submit-btn:active:not(:disabled) {
    transform: scale(0.98);
  }

  .helper-text {
    font-weight: var(--font-weight-medium);
    font-size: 10.5px;
    color: var(--color-text-muted);
    margin-top: 30px;
    text-align: center;
    line-height: 1.8;
  }

  .welcome-avatar {
    width: 78px;
    height: 78px;
    border-radius: 50%;
    object-fit: cover;
    border: 2px solid var(--color-lavender);
    box-shadow: 0 0 28px rgba(180, 154, 232, 0.45);
  }

  .welcome-title {
    font-weight: var(--font-weight-black);
    font-size: 20px; /* no token matches this exact size (title-lg is 22px) */
    color: var(--color-text);
    margin-top: 22px;
  }

  .welcome-subtitle {
    font-weight: var(--font-weight-medium);
    font-size: var(--font-size-body-sm);
    color: var(--color-text);
    opacity: 0.55;
    margin-top: 6px;
  }

  .hearts {
    display: flex;
    gap: 12px;
    margin-top: 28px;
  }

  .heart {
    width: 22px;
    height: 22px;
    fill: var(--color-rose);
    animation: heartfill var(--motion-heartfill-duration) ease-in-out infinite;
  }
</style>
