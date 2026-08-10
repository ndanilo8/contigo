<script lang="ts">
  // Shared "+" avatar circle used by both partner steps (mockups #2j/#8e).
  // Uploads immediately on file selection (POST /api/setup/avatar) and
  // reports the resulting R2 key up to the parent via `onKeyChange`.
  //
  // Preview note: the img proxy (GET /api/img/{key}) is session-guarded,
  // and during setup there is no session yet — worse, src/middleware.ts's
  // pre-setup branch redirects *any* non-/setup, non-/api/setup path
  // (including /api/img/...) to /setup while the partner table is still
  // empty, so fetching the freshly uploaded key back through the proxy
  // can't work here at all. Instead this shows a local
  // `URL.createObjectURL(file)` preview, which needs no round trip and is
  // exactly the bytes the user just picked anyway.
  //
  // Skippable by design (Task 19 §API): if the upload fails — most likely
  // `storage_unavailable` when R2 isn't configured in dev — the picker
  // shows an inline error + retry, but never blocks the wizard from
  // advancing. `onKeyChange(null)` is simply never called, so the parent's
  // avatarKey stays null and the partner falls back to their role-based
  // default image (/avatars/placeholder-him.svg or placeholder-her.svg — see avatarUrlFor() in
  // src/lib/safe.ts).
  import { t } from '../../lib/i18n';

  interface Props {
    accent: 'rose' | 'lavender';
    alt: string;
    // Passes the local blob preview URL back up alongside the key so the
    // done screen (mockup #2k, which shows both avatars) can render the
    // same preview without re-fetching anything through the (here,
    // unreachable) img proxy — see the module doc comment above.
    // The third argument is the server-computed avatarUrl when the
    // endpoint returns one (/api/profile/avatar does; /api/setup/avatar
    // returns only {key}, so it's null there). Optional so the Wizard's
    // existing 2-param callbacks stay valid — Profile.svelte uses it to
    // keep `me.avatarUrl` (topbar avatar) in sync without a reload.
    onKeyChange: (key: string | null, previewUrl: string | null, avatarUrl?: string | null) => void;
    // a11y: the parent (Wizard.svelte) owns field-error state (it's the
    // one that knows about a server-side `partners.{him,her}.avatarKey`
    // validation error) and passes the association down, same pattern as
    // every plain <input> in Wizard.svelte — applied here to the actual
    // form control (the hidden file input), not the decorative button.
    ariaInvalid?: boolean;
    ariaDescribedBy?: string;
    // Task 18 (profile & preferences): Profile.svelte reuses this same
    // picker post-setup, where POST /api/setup/avatar 409s
    // (already_setup — see that route's self-guard). Defaults to the
    // setup-wizard route so every existing call site is unaffected;
    // Profile.svelte passes '/api/profile/avatar' (session-guarded)
    // instead.
    endpoint?: string;
    // The avatar the server ALREADY has (Profile.svelte passes
    // `me.avatarUrl` when an avatarKey exists). Display-only fallback:
    // it feeds `displayUrl` below but never `previewUrl`, so it can
    // never reach the blob-revoke lifecycle (revoking a non-blob
    // /api/img/ URL would violate this component's core invariant that
    // previewUrl only ever holds blobs it created itself). /setup never
    // passes it — the img proxy is unreachable pre-setup anyway.
    initialUrl?: string | null;
  }
  const {
    accent,
    alt,
    onKeyChange,
    ariaInvalid = false,
    ariaDescribedBy,
    endpoint = '/api/setup/avatar',
    initialUrl = null,
  }: Props = $props();

  let previewUrl = $state<string | null>(null);

  // What the circle shows: a fresh local pick wins, else the avatar the
  // server already has, else the empty "+" state.
  const displayUrl = $derived(previewUrl ?? initialUrl);
  let status = $state<'idle' | 'uploading' | 'error'>('idle');
  let errorMsg = $state('');
  let pendingFile: File | null = null;
  let inputEl: HTMLInputElement | undefined;

  // The URL last reported to the parent via `onKeyChange` — i.e. what the
  // parent's avatarKey/avatarPreview actually point to right now, as
  // opposed to `previewUrl`, which optimistically shows whatever was most
  // recently picked (even before/if its upload succeeds). Kept separate so
  // a replacement upload's *own* blob can be revoked at the right time —
  // see the fix note on `upload()` below.
  let committedUrl: string | null = null;

  function pick() {
    inputEl?.click();
  }

  function onFileSelected(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    // Revoke the OUTGOING preview here only if it was never actually
    // committed to the parent (still uploading, or its own upload already
    // failed) — nothing references that blob anymore, so keeping it around
    // would just leak it on every failed-then-repicked attempt. A
    // `previewUrl` that DOES equal `committedUrl` is still the parent's
    // live reference (used on the done screen right now) and must NOT be
    // revoked here — that one is only revoked once a replacement upload
    // actually succeeds (see upload() below), the same "not revoked until
    // provably unreferenced" rule, just applied to the other case.
    if (previewUrl && previewUrl !== committedUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    previewUrl = URL.createObjectURL(file);
    pendingFile = file;
    void upload(file);
  }

  async function upload(file: File) {
    status = 'uploading';
    errorMsg = '';
    try {
      const form = new FormData();
      form.set('photo', file);
      const res = await fetch(endpoint, { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) {
        const errors = t.avatarPicker.errors as Record<string, string>;
        errorMsg = errors[data.error] ?? t.avatarPicker.errors.default;
        status = 'error';
        // `committedUrl` (what the parent still references) is left
        // untouched and unrevoked — see the comment in onFileSelected.
        return;
      }
      // Success: safe to revoke whatever the parent previously pointed to
      // now, since onKeyChange is about to move it onto `previewUrl`
      // instead — nothing will reference the old blob afterwards.
      const previouslyCommitted = committedUrl;
      committedUrl = previewUrl;
      onKeyChange(data.key as string, previewUrl, (data.avatarUrl as string | undefined) ?? null);
      if (previouslyCommitted) URL.revokeObjectURL(previouslyCommitted);
      status = 'idle';
    } catch (err) {
      console.error('AvatarPicker: upload failed', err);
      errorMsg = t.avatarPicker.cantReachApp;
      status = 'error';
    }
  }

  function retry() {
    if (pendingFile) void upload(pendingFile);
  }

  // Deliberately NOT revoked on component destroy: this picker's step
  // (#2j for 'him', #8e for 'her') unmounts as soon as the wizard advances
  // past it, but src/components/setup/Wizard.svelte's done screen (#2k)
  // keeps displaying this exact blob URL — it's handed up via
  // `onKeyChange`'s second argument and lives in the parent's state, so
  // this component no longer owns its lifetime once that fires. A
  // successful replacement upload (in upload() above) does revoke the URL
  // it's superseding, once the parent has moved on to the new one; the
  // very last URL a picker ever commits is intentionally leaked for the
  // rest of the page's lifetime (at most two small blob URLs for a
  // one-time wizard flow), cleaned up by the browser on navigation
  // regardless.
</script>

<div class="avatar-picker">
  <button
    type="button"
    class="circle"
    class:circle--rose={accent === 'rose'}
    class:circle--lavender={accent === 'lavender'}
    onclick={pick}
    aria-label={displayUrl ? t.avatarPicker.changePhotoAria({ name: alt }) : t.avatarPicker.addPhotoAria({ name: alt })}
    disabled={status === 'uploading'}
  >
    {#if displayUrl}
      <img src={displayUrl} alt="" class="preview" />
    {:else if status === 'uploading'}
      <span class="spinner" aria-hidden="true"></span>
    {:else}
      <span class="plus" aria-hidden="true">+</span>
    {/if}
  </button>
  <input
    bind:this={inputEl}
    type="file"
    accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
    class="visually-hidden"
    aria-label={t.avatarPicker.photoAria({ name: alt })}
    aria-invalid={ariaInvalid}
    aria-describedby={ariaDescribedBy}
    onchange={onFileSelected}
  />
  {#if status === 'error'}
    <div class="error-row" role="alert">
      <span>{errorMsg}</span>
      <button type="button" class="retry" onclick={retry}>{t.avatarPicker.retry}</button>
    </div>
  {/if}
</div>

<style>
  .avatar-picker {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .circle {
    width: 64px;
    height: 64px;
    border-radius: 50%;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    border: 1.5px dashed;
    padding: 0;
    cursor: pointer;
    overflow: hidden;
  }

  .circle:disabled {
    cursor: default;
  }

  .circle--rose {
    border-color: var(--color-rose-border-strong);
  }

  .circle--lavender {
    border-color: var(--color-lavender-border-strong);
  }

  .plus {
    font-weight: var(--font-weight-regular);
    font-size: 24px;
  }

  .circle--rose .plus {
    color: var(--color-rose);
  }

  .circle--lavender .plus {
    color: var(--color-lavender);
  }

  .preview {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .spinner {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    border: 2px solid rgba(243, 233, 241, 0.25);
    border-top-color: var(--color-rose);
    animation: spin 0.8s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }

  .error-row {
    font-size: 10.5px;
    font-weight: var(--font-weight-medium);
    color: var(--color-error);
    display: flex;
    gap: 8px;
    align-items: center;
    max-width: 140px;
  }

  .retry {
    background: none;
    border: none;
    padding: 0;
    color: var(--color-text);
    text-decoration: underline;
    font-size: 10.5px;
    font-weight: var(--font-weight-bold);
    cursor: pointer;
  }
</style>
