<script lang="ts">
  // Ported from design_handoff_contigo/Contigo Mockups.dc.html #3a (the
  // canonical mobile dashboard per README's screen table) — icon SVGs, the
  // active/inactive colors, and the label typography are copied verbatim
  // from that markup. Tap-to-navigate mirrors the prototype's
  // goHome/goMem/goLet/goBuc/goSon handlers (Contigo Prototype.dc.html).

  import type { TabId } from '../../lib/safe';
  import { t } from '../../lib/i18n';

  interface Item {
    id: TabId;
    label: string;
  }

  const ITEMS: Item[] = [
    { id: 'home', label: t.nav.home },
    { id: 'memories', label: t.nav.memories },
    { id: 'letters', label: t.nav.letters },
    { id: 'bucket', label: t.nav.bucket },
    { id: 'songs', label: t.nav.songs },
  ];

  interface Props {
    active: TabId;
    onselect: (tab: TabId) => void;
    /** Rose dot badge on Letters (mockup #3a) — true when any unsealed
        letter hasn't been opened yet (Shell.svelte derives this from
        Letters.svelte's list); defaults to hidden. */
    lettersBadge?: boolean;
  }

  const { active, onselect, lettersBadge = false }: Props = $props();
</script>

<nav class="tabbar" aria-label={t.header.sectionsAriaLabel}>
  {#each ITEMS as item (item.id)}
    <button
      type="button"
      class="item"
      class:item--active={active === item.id}
      aria-current={active === item.id ? 'true' : undefined}
      onclick={() => onselect(item.id)}
    >
      <span class="icon-wrap">
        {#if item.id === 'home'}
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M3 10.5 12 3l9 7.5" />
            <path d="M5 9.5V21h14V9.5" />
          </svg>
        {:else if item.id === 'memories'}
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <circle cx="9" cy="10" r="1.6" />
            <path d="m5 19 5-5 3 3 3.5-3.5L21 18" />
          </svg>
        {:else if item.id === 'letters'}
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <path d="m3 7 9 6 9-6" />
          </svg>
          {#if lettersBadge}
            <span class="badge" aria-hidden="true"></span>
            <span class="visually-hidden">{t.letters.unreadSuffix}</span>
          {/if}
        {:else if item.id === 'bucket'}
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M4 6h12M4 12h12M4 18h8" />
            <path d="m18 16 2 2 3.5-3.5" />
          </svg>
        {:else if item.id === 'songs'}
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <circle cx="7" cy="18" r="3" />
            <circle cx="18" cy="15" r="3" />
            <path d="M10 18V5l11-2v12" />
          </svg>
        {/if}
      </span>
      <span class="label">{item.label}</span>
    </button>
  {/each}
</nav>

<style>
  .tabbar {
    display: flex;
    border-top: 1px solid var(--color-hairline);
    /* Literal from mockup #3a — doesn't match --color-bg/--color-card. */
    background: rgba(30, 21, 36, 0.98);
    padding: 10px 8px calc(14px + env(safe-area-inset-bottom));
  }

  .item {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    color: var(--color-text-muted);
    font-family: var(--font-family-base);
  }

  .item--active {
    color: var(--color-rose);
  }

  .icon-wrap {
    position: relative;
    display: flex;
  }

  .badge {
    /* Positioned relative to the icon (mockup #3a positions it relative to
       the whole tab-width flex item instead) — visually equivalent: a small
       rose dot at the icon's top-right corner. */
    position: absolute;
    top: -3px;
    right: -3px;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--color-rose);
    box-shadow: 0 0 6px rgba(233, 143, 177, 0.7);
  }

  .label {
    font-weight: var(--font-weight-bold);
    font-size: 8.5px;
    letter-spacing: 0.04em;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }

  @media (min-width: 1200px) {
    .tabbar {
      display: none;
    }
  }
</style>
