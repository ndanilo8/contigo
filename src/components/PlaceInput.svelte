<script lang="ts">
  // The memory "place" field with suggestions: type the name of a park, a
  // beach, a café, a town, and matching places drop down under the input
  // (GET /api/placesearch — src/lib/placesearch.ts). Picking one fills in
  // "{name}, {where}". It stays a free-text field throughout: suggestions
  // are an offer, and whatever is typed is saved as typed — a private
  // nickname for a spot is as valid a place as a mapped one.
  //
  // Same WAI-ARIA combobox-with-listbox pattern, keyboard handling and
  // mousedown-not-click selection as CityPicker.svelte (see its header
  // comment for the reasoning); this is that component minus everything
  // city-specific (coordinates, timezone, the manual disclosure).
  //
  // The caller owns the <label for={id}>. Border colour and font size can
  // be matched to the surrounding sheet with `--place-input-border` /
  // `--place-input-font-size` on any ancestor.
  import type { PlaceResult } from '../lib/placesearch';

  interface Props {
    id: string;
    value?: string;
    placeholder?: string;
    maxlength?: number;
    /** The text changed by the user's hand — typing or picking a
     *  suggestion — as opposed to a prefill the parent wrote into `value`. */
    onedit?: () => void;
  }

  let { id, value = $bindable(''), placeholder, maxlength = 80, onedit }: Props = $props();

  const listboxId = `${id}-listbox`;
  const optionId = (i: number) => `${id}-option-${i}`;

  let inputEl = $state<HTMLInputElement | undefined>();
  let results = $state<PlaceResult[]>([]);
  let open = $state(false);
  let highlightedIndex = $state(-1);
  const dropdownVisible = $derived(open && results.length > 0);

  let debounceHandle: ReturnType<typeof setTimeout> | undefined;
  let requestSeq = 0;

  const DEBOUNCE_MS = 300;
  const MIN_QUERY_LENGTH = 2;

  async function performSearch(query: string) {
    const seq = ++requestSeq;
    try {
      const res = await fetch(`/api/placesearch?q=${encodeURIComponent(query)}`);
      if (seq !== requestSeq) return; // a newer keystroke already superseded this request
      const data: unknown = res.ok ? await res.json() : null;
      const raw = (data as { results?: unknown } | null)?.results;
      results = Array.isArray(raw) ? (raw as PlaceResult[]) : [];
    } catch {
      if (seq === requestSeq) results = [];
    }
    if (seq === requestSeq) {
      // Only open under a field the user is still in — a slow response
      // must not pop a list over the form after they've tabbed away.
      open = document.activeElement === inputEl;
      highlightedIndex = -1;
    }
  }

  function close() {
    open = false;
    highlightedIndex = -1;
  }

  function handleInput() {
    onedit?.();
    if (debounceHandle) clearTimeout(debounceHandle);
    const query = value.trim();
    if (query.length < MIN_QUERY_LENGTH) {
      requestSeq++; // drop any response still in flight
      results = [];
      close();
      return;
    }
    debounceHandle = setTimeout(() => void performSearch(query), DEBOUNCE_MS);
  }

  function selectResult(r: PlaceResult) {
    value = r.label.slice(0, maxlength);
    results = [];
    close();
    onedit?.();
    inputEl?.focus();
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (results.length === 0) return;
      e.preventDefault();
      open = true;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      highlightedIndex = (highlightedIndex + step + results.length) % results.length;
    } else if (e.key === 'Enter') {
      if (dropdownVisible && highlightedIndex >= 0) {
        e.preventDefault();
        selectResult(results[highlightedIndex]);
      }
    } else if (e.key === 'Escape') {
      // Only swallow Escape while there is a list to dismiss; otherwise it
      // belongs to the sheet this field sits in (which closes on Escape).
      if (dropdownVisible) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    }
  }
</script>

<div class="place-input">
  <input
    bind:this={inputEl}
    {id}
    type="text"
    class="input"
    role="combobox"
    autocomplete="off"
    {placeholder}
    {maxlength}
    bind:value
    oninput={handleInput}
    onkeydown={onKeydown}
    onfocus={() => {
      if (results.length > 0) open = true;
    }}
    onblur={close}
    aria-autocomplete="list"
    aria-expanded={dropdownVisible}
    aria-controls={listboxId}
    aria-activedescendant={dropdownVisible && highlightedIndex >= 0 ? optionId(highlightedIndex) : undefined}
  />
  <ul id={listboxId} role="listbox" class="dropdown" class:dropdown--open={dropdownVisible}>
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
        <span class="option-name">{r.name}</span>
        {#if r.detail}<span class="option-detail">{r.detail}</span>{/if}
      </li>
    {/each}
  </ul>
</div>

<style>
  .place-input {
    position: relative;
  }

  /* The app's standard text-input recipe (AddMemory/MemoryDetail/Compose
     `.input`), with the two properties that differ between the sheets
     this is used in left open to the parent. */
  .input {
    width: 100%;
    box-sizing: border-box;
    background: var(--color-input);
    border: 1px solid var(--place-input-border, var(--color-hairline));
    border-radius: var(--radius-input);
    padding: 12px 15px;
    font-family: var(--font-family-base);
    font-weight: var(--font-weight-bold);
    font-size: var(--place-input-font-size, 14px);
    color: var(--color-text);
  }

  /* Dropdown/option rules mirror CityPicker.svelte's. */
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
    background: var(--color-card);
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
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 9px 10px;
    border-radius: 8px;
    cursor: pointer;
    text-align: left;
  }

  .option--highlighted,
  .option:hover {
    background: rgba(233, 143, 177, 0.14);
  }

  .option-name {
    font-weight: var(--font-weight-semibold);
    font-size: 13px;
    color: var(--color-text);
  }

  .option-detail {
    font-weight: var(--font-weight-medium);
    font-size: 10.5px;
    color: var(--color-text-secondary);
  }
</style>
