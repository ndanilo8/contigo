<script lang="ts">
  // Ported from design_handoff_contigo/Contigo Mockups.dc.html, where this
  // exact markup (position, size, colors) repeats identically above the tab
  // bar on #6a (bucket), #6c (songs), #5a (memories) and #5c (letters) —
  // absolutely positioned relative to a zero-height anchor placed directly
  // above the tab bar (see Shell.svelte's `.fab-anchor`). The '+' is the
  // mockups' literal glyph (not an icon font); the letters pencil is the
  // mockups' SVG (#5c) rather than the prototype's '✎' text glyph, since an
  // SVG renders identically across platforms and the mockups are the
  // pixel-fidelity source here.
  //
  // Hidden on the Home pane in both the mockups and
  // Contigo Prototype.dc.html (`showFab` there excludes 'home') — there's
  // no "add" action for the dashboard itself.

  import type { TabId } from '../../lib/safe';
  import { t } from '../../lib/i18n';

  interface Props {
    tab: TabId;
    onaction?: () => void;
  }

  const { tab, onaction = () => {} }: Props = $props();
</script>

{#if tab !== 'home'}
  <button
    type="button"
    class="fab"
    onclick={onaction}
    aria-label={tab === 'letters' ? t.fab.writeLetterAria : t.fab.addAria}
  >
    {#if tab === 'letters'}
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#2a1420"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
      </svg>
    {:else}
      <span class="plus">+</span>
    {/if}
  </button>
{/if}

<style>
  .fab {
    position: absolute;
    right: 18px;
    /* -58px per the mockups (repeated identically across #6a/#6c/#5a/#5c);
       the prototype uses -64px for the same role — the mockups' repeated
       value wins as the pixel-fidelity source. */
    top: -58px;
    width: 52px;
    height: 52px;
    border-radius: var(--radius-fab);
    background: var(--color-rose);
    box-shadow: 0 6px 20px rgba(233, 143, 177, 0.4);
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    padding: 0;
    cursor: pointer;
    z-index: 5;
  }

  .fab:hover {
    filter: brightness(1.08);
  }

  .fab:active {
    transform: scale(0.94);
  }

  .plus {
    font: 400 26px var(--font-family-base);
    color: var(--color-on-rose);
    line-height: 1;
  }

  /* No desktop media query here: Shell.svelte already hides the whole
     `.fab-anchor` wrapper (this component's parent) at >=1200px via
     `display: none`, which hides everything inside it too — a second
     `display: none` on `.fab` itself would be redundant. */
</style>
