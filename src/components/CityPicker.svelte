<script lang="ts">
  // Shared city-search picker (owner ask: a bare city name doesn't say
  // which country it is in, and typing coordinates and a handwritten
  // timezone is weird UX) — replaces the setup wizard's and
  // Profile's raw lat/lng + hand-typed IANA timezone inputs with a
  // "type a city, pick from a dropdown" flow. Used by both
  // src/components/setup/Wizard.svelte (steps 2/3, pre-auth) and
  // src/components/Profile.svelte (location editor, session-guarded) —
  // both hit the same GET /api/setup/citysearch endpoint, which is
  // reachable in both contexts (see that route's own header comment for
  // why /api/setup/* is the right mount point).
  //
  // Owns FOUR bindable values — city, lat, lng, tz — as a single unit:
  // picking a dropdown result fills all four at once (that's the whole
  // point: no more hand-typed coordinates/timezone), and the small muted
  // "edit manually" disclosure reveals plain inputs bound to the exact
  // same four values as a fallback for whatever the geocoder doesn't
  // cover (a village too small to be indexed, a deliberately fictional
  // "city", ...). Parents (Wizard/Profile) keep their own `city`/`lat`/
  // `lng`/`tz` form state exactly as before — this component just
  // replaces the four separate inputs they used to render for it, via
  // Svelte 5 `$bindable()` two-way props rather than an event-only API,
  // so existing client-side validation (isValidTz/Number.isFinite range
  // checks in both callers) keeps reading the same plain strings it
  // always did.
  //
  // A11y: implements the WAI-ARIA "combobox with listbox popup" pattern —
  // role="combobox" on the text input, aria-expanded/aria-controls/
  // aria-activedescendant tracking the popup, role="listbox"/"option" on
  // the results. Arrow keys move the active option, Enter selects it,
  // Escape closes the popup without clearing the input (all handled on
  // the input itself, never relying on native <select>/<datalist>
  // behavior). Selecting via mouse uses `onmousedown` + `preventDefault()`
  // on each option (not `onclick`) so the input never blurs before the
  // click is handled — the standard trick that avoids a focus-out/click
  // race condition without a setTimeout.
  import { t } from '../lib/i18n';
  import type { CityResult } from '../lib/citysearch';

  export interface CityPickerSelection {
    name: string;
    country: string | null;
    lat: number;
    lng: number;
    tz: string;
  }

  interface Props {
    /** Base id for this instance's DOM ids (input, listbox, options,
     *  manual-disclosure fields all derive from it) — pass something
     *  unique per field, e.g. "him-city"/"her-city"/"profile-city". */
    id: string;
    /** Field label, e.g. t.wizard.currentCityLabel. Always programmatically
     *  associated with the input (`<label for>` + the listbox's
     *  aria-label); visually rendered unless `hideLabel` is set. */
    label: string;
    /** Visually hides the `<label>` (screen-reader-only) for callers that
     *  already show the same text themselves right next to this component
     *  — e.g. Profile.svelte's row layout, which has its own
     *  `t.profile.currentCity` row-label beside the edit form. The label
     *  stays in the DOM and keeps its `for`/id association either way, so
     *  aria-activedescendant/combobox semantics are unaffected. */
    hideLabel?: boolean;
    /** Search-box placeholder; falls back to a generic default
     *  (t.cityPicker.placeholder) if the caller doesn't have a more
     *  specific one. */
    placeholder?: string;
    /** The manual-disclosure timezone input's placeholder — callers reuse
     *  their own existing tz example string (e.g.
     *  t.wizard.tzPlaceholderHim) rather than this component owning a
     *  new one. */
    tzPlaceholder?: string;
    /** The city display value — both the search query while typing AND,
     *  after a selection, the "City, Country" string shown in the input.
     *  Two-way bound so the parent's existing form state is the source of
     *  truth. */
    city?: string;
    /** Two-way bound; kept as text (not number) while editing, same as
     *  both callers' existing PartnerForm/cityDraft shape — parsed to a
     *  number by the caller at submit time. */
    lat?: string;
    lng?: string;
    tz?: string;
    /** Fires once per selection, in addition to (not instead of) updating
     *  city/lat/lng/tz directly — callers that need a side effect beyond
     *  the bound values changing (there are none today, but this is the
     *  documented emit contract) can hook in here. */
    onselect?: (city: CityPickerSelection) => void;
    cityAriaInvalid?: boolean;
    cityAriaDescribedBy?: string;
  }

  let {
    id,
    label,
    hideLabel = false,
    placeholder,
    tzPlaceholder,
    city = $bindable(''),
    lat = $bindable(''),
    lng = $bindable(''),
    tz = $bindable(''),
    onselect,
    cityAriaInvalid = false,
    cityAriaDescribedBy,
  }: Props = $props();

  const listboxId = `${id}-listbox`;
  const latId = `${id}-lat`;
  const lngId = `${id}-lng`;
  const tzId = `${id}-tz`;
  function optionId(i: number): string {
    return `${id}-option-${i}`;
  }

  let inputEl = $state<HTMLInputElement | undefined>();
  let results = $state<CityResult[]>([]);
  let loading = $state(false);
  let open = $state(false);
  let highlightedIndex = $state(-1);
  let lastQuery = $state('');
  let showManual = $state(false);

  const trimmedCity = $derived(city.trim());
  const hasNoResultsMessage = $derived(!loading && results.length === 0 && lastQuery.length >= 2);
  const dropdownVisible = $derived(open && (results.length > 0 || hasNoResultsMessage));

  let debounceHandle: ReturnType<typeof setTimeout> | undefined;
  let requestSeq = 0;

  const DEBOUNCE_MS = 300;
  const MIN_QUERY_LENGTH = 2;

  async function performSearch(query: string) {
    const seq = ++requestSeq;
    loading = true;
    lastQuery = query;
    try {
      const res = await fetch(`/api/setup/citysearch?q=${encodeURIComponent(query)}`);
      if (seq !== requestSeq) return; // a newer keystroke already superseded this request
      if (!res.ok) {
        results = [];
        return;
      }
      const data: unknown = await res.json();
      const raw = (data as { results?: unknown }).results;
      results = Array.isArray(raw) ? (raw as CityResult[]) : [];
    } catch {
      if (seq === requestSeq) results = [];
    } finally {
      if (seq === requestSeq) {
        loading = false;
        open = true;
        highlightedIndex = -1;
      }
    }
  }

  function handleInput() {
    if (debounceHandle) clearTimeout(debounceHandle);
    const query = city.trim();
    if (query.length < MIN_QUERY_LENGTH) {
      results = [];
      lastQuery = query;
      open = false;
      highlightedIndex = -1;
      return;
    }
    debounceHandle = setTimeout(() => {
      void performSearch(query);
    }, DEBOUNCE_MS);
  }

  function formatRow(r: CityResult): string {
    return [r.name, r.admin1, r.country].filter((part): part is string => !!part).join(', ');
  }

  function formatChosen(r: CityResult): string {
    return [r.name, r.country].filter((part): part is string => !!part).join(', ');
  }

  function selectResult(r: CityResult) {
    city = formatChosen(r);
    lat = String(r.lat);
    lng = String(r.lng);
    tz = r.tz;
    results = [];
    open = false;
    highlightedIndex = -1;
    onselect?.({ name: r.name, country: r.country, lat: r.lat, lng: r.lng, tz: r.tz });
    inputEl?.focus();
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      if (results.length === 0) return;
      e.preventDefault();
      open = true;
      highlightedIndex = highlightedIndex < results.length - 1 ? highlightedIndex + 1 : 0;
    } else if (e.key === 'ArrowUp') {
      if (results.length === 0) return;
      e.preventDefault();
      open = true;
      highlightedIndex = highlightedIndex > 0 ? highlightedIndex - 1 : results.length - 1;
    } else if (e.key === 'Enter') {
      if (open && highlightedIndex >= 0 && results[highlightedIndex]) {
        e.preventDefault();
        selectResult(results[highlightedIndex]);
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        open = false;
        highlightedIndex = -1;
      }
    }
  }

  function onFocus() {
    if (results.length > 0) open = true;
  }

  function onBlur() {
    open = false;
    highlightedIndex = -1;
  }
</script>

<div class="field-group">
  <label class="field-label" class:visually-hidden={hideLabel} for={id}>{label}</label>
  <div class="combobox-wrap">
    <input
      bind:this={inputEl}
      {id}
      type="text"
      class="text-input"
      role="combobox"
      autocomplete="off"
      placeholder={placeholder ?? t.cityPicker.placeholder}
      bind:value={city}
      oninput={handleInput}
      onkeydown={onKeydown}
      onfocus={onFocus}
      onblur={onBlur}
      aria-invalid={cityAriaInvalid}
      aria-describedby={cityAriaDescribedBy}
      aria-autocomplete="list"
      aria-expanded={dropdownVisible}
      aria-controls={listboxId}
      aria-activedescendant={highlightedIndex >= 0 && results.length > 0 ? optionId(highlightedIndex) : undefined}
    />
    <ul id={listboxId} role="listbox" class="dropdown" class:dropdown--open={dropdownVisible} aria-label={label}>
      {#if results.length > 0}
        {#each results as r, i (i)}
          <li
            id={optionId(i)}
            role="option"
            aria-selected={i === highlightedIndex}
            class="option"
            class:option--highlighted={i === highlightedIndex}
            onmousedown={(e) => {
              e.preventDefault();
              selectResult(r);
            }}
          >
            {formatRow(r)}
          </li>
        {/each}
      {:else if hasNoResultsMessage}
        <li class="option option--empty" aria-disabled="true">{t.cityPicker.noResults}</li>
      {/if}
    </ul>
  </div>

  <button type="button" class="manual-toggle" aria-expanded={showManual} onclick={() => (showManual = !showManual)}>
    {t.cityPicker.editManually} {showManual ? '▲' : '▼'}
  </button>

  {#if showManual}
    <div class="manual-fields">
      <div class="grid-2">
        <div class="manual-field">
          <label class="manual-label" for={latId}>{t.cityPicker.latitudeLabel}</label>
          <input id={latId} type="number" step="any" class="text-input" bind:value={lat} />
        </div>
        <div class="manual-field">
          <label class="manual-label" for={lngId}>{t.cityPicker.longitudeLabel}</label>
          <input id={lngId} type="number" step="any" class="text-input" bind:value={lng} />
        </div>
      </div>
      <div class="manual-field">
        <label class="manual-label" for={tzId}>{t.cityPicker.timezoneLabel}</label>
        <input id={tzId} type="text" class="text-input" placeholder={tzPlaceholder} bind:value={tz} />
      </div>
    </div>
  {/if}
</div>

<style>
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

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
    margin: 0;
  }

  .combobox-wrap {
    position: relative;
  }

  .text-input {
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

  .dropdown {
    display: none;
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    right: 0;
    z-index: 20;
    margin: 0;
    padding: 6px;
    list-style: none;
    background: var(--color-card, var(--color-bg));
    border: 1px solid var(--color-hairline);
    border-radius: var(--radius-input);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
    max-height: 240px;
    overflow-y: auto;
  }

  .dropdown--open {
    display: block;
  }

  .option {
    padding: 10px 10px;
    border-radius: 8px;
    font-weight: var(--font-weight-semibold);
    font-size: 13px;
    color: var(--color-text);
    cursor: pointer;
  }

  .option--highlighted {
    background: rgba(233, 143, 177, 0.14);
  }

  .option--empty {
    cursor: default;
    color: var(--color-text-secondary);
    font-weight: var(--font-weight-medium);
    font-size: 12px;
  }

  .manual-toggle {
    align-self: flex-start;
    margin-top: 8px;
    background: none;
    border: none;
    padding: 0;
    color: var(--color-text-secondary);
    font-size: 10.5px;
    font-weight: var(--font-weight-bold);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    cursor: pointer;
    opacity: 0.75;
  }

  .manual-fields {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-top: 10px;
  }

  .manual-field {
    display: flex;
    flex-direction: column;
  }

  .manual-label {
    font-weight: var(--font-weight-bold);
    font-size: 10px;
    letter-spacing: var(--tracking-label);
    text-transform: uppercase;
    color: var(--color-text-secondary);
    opacity: 0.75;
    margin-bottom: 5px;
  }

  .grid-2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
</style>
