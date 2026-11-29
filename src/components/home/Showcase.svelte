<script lang="ts">
  // Memory showcase — the home dashboard's slow slideshow of the couple's
  // own photos (the "memories showcase" design #2b sketched in its right
  // column). One photo at a time, 15 seconds each, crossfading: memories
  // taken on today's date in earlier years come first ("one day like
  // today", the same wording as the Memories pane's flashback banner),
  // then every other memory in random order — see src/lib/showcase.ts.
  //
  // The whole card is one button: tapping it opens THAT photo's detail
  // view in the Memories pane (Shell.svelte routes onOpen there).
  //
  // Home owns the memory list (it also decides the dashboard's layout
  // from whether there is anything to show) and hands it down; this
  // component only sequences and draws it.
  import { fade } from 'svelte/transition';
  import { buildShowcase } from '../../lib/showcase';
  import { wallClock } from '../../lib/dates';
  import type { MemoryItem } from '../memories/Memories.svelte';
  import { t } from '../../lib/i18n';

  interface Props {
    memories: MemoryItem[];
    anchorTz: string;
    onOpen: (id: number) => void;
  }

  const { memories, anchorTz, onOpen }: Props = $props();

  const SLIDE_MS = 15_000;
  const FADE_MS = 900;

  // Shuffled once per list, not per render: the order must hold still
  // while `index` walks through it.
  const playlist = $derived(buildShowcase(memories, wallClock(new Date(), anchorTz)));
  let index = $state(0);
  const current = $derived(playlist.length > 0 ? playlist[index % playlist.length] : null);

  // Full-size photo on the desktop layout's tall card, the 640px thumbnail
  // everywhere else (same breakpoint as Home.svelte's layout switch, and
  // as the <picture> source below — the preload must fetch the same file
  // the <img> will then ask for).
  function srcFor(m: MemoryItem): string {
    return window.matchMedia('(min-width: 1200px)').matches ? m.origUrl : m.thumbUrl;
  }

  // Advance only once the next photo has loaded, so the crossfade never
  // fades to an empty frame on a slow connection (a failed load still
  // advances — the slide after it gets its own chance).
  $effect(() => {
    const n = playlist.length;
    if (n < 2) return;
    let pending: HTMLImageElement | null = null;
    const id = setInterval(() => {
      if (document.hidden || pending) return;
      const nextIndex = (index + 1) % n;
      const img = new Image();
      pending = img;
      img.onload = img.onerror = () => {
        pending = null;
        index = nextIndex;
      };
      img.src = srcFor(playlist[nextIndex].memory);
    }, SLIDE_MS);
    return () => {
      clearInterval(id);
      if (pending) pending.onload = pending.onerror = null;
    };
  });

  const reducedMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fadeMs = reducedMotion ? 0 : FADE_MS;

  function dateLabel(m: MemoryItem): string {
    const [y, mo, d] = m.takenOn.split('-').map(Number);
    return `${t.months[mo - 1].toUpperCase()} ${d}, ${y}`;
  }
</script>

{#if current}
  <button type="button" class="showcase" onclick={() => onOpen(current.memory.id)} aria-label={t.memories.openMemoryAria}>
    <!-- A keyed each over the single current entry: Svelte keeps the
         outgoing photo mounted for its `out` fade while the incoming one
         fades in on top — a crossfade without tracking two slots by hand. -->
    {#each [current] as entry (entry.memory.id)}
      <picture class="frame" transition:fade={{ duration: fadeMs }}>
        <source media="(min-width: 1200px)" srcset={entry.memory.origUrl} />
        <img src={entry.memory.thumbUrl} alt="" class="photo" />
      </picture>
    {/each}
    <span class="scrim"></span>
    {#key current.memory.id}
      <span class="text" in:fade={{ duration: fadeMs, delay: fadeMs / 2 }}>
        <span class="eyebrow" class:eyebrow--today={current.onThisDay}>
          {current.onThisDay ? t.memories.flashbackEyebrow({ date: dateLabel(current.memory) }) : dateLabel(current.memory)}
        </span>
        <span class="caption">
          {current.memory.caption || current.memory.place || (current.onThisDay ? t.memories.flashbackFallback : '')}
        </span>
        {#if current.memory.caption && current.memory.place}
          <span class="place">{current.memory.place}</span>
        {/if}
      </span>
    {/key}
    {#if playlist.length > 1}
      <!-- Restarts with each photo (keyed), so it always shows how long
           the current one has left. -->
      {#key current.memory.id}
        <span class="timer" aria-hidden="true"><span class="timer-fill" style="animation-duration:{SLIDE_MS}ms"></span></span>
      {/key}
    {/if}
  </button>
{/if}

<style>
  .showcase {
    position: relative;
    display: block;
    width: 100%;
    height: 100%;
    padding: 0;
    border: 1px solid var(--color-hairline);
    border-radius: var(--radius-card-lg);
    overflow: hidden;
    background: var(--color-card);
    cursor: pointer;
    font-family: var(--font-family-base);
    text-align: left;
  }

  .showcase:hover {
    border-color: var(--color-rose-border);
  }

  .frame {
    position: absolute;
    inset: 0;
    display: block;
  }

  .photo {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
    /* A slow push-in over the slide's 15 seconds — the photo is never
       quite still. (prefers-reduced-motion: tokens.css cuts every
       animation to an instant, so this just sits at its end frame.) */
    animation: drift 16s ease-out both;
  }

  @keyframes drift {
    from {
      transform: scale(1);
    }
    to {
      transform: scale(1.07);
    }
  }

  .scrim {
    position: absolute;
    inset: 0;
    /* Same bottom-up dark wash as the Memories pane's flashback banner,
       so white caption text holds on any photo. */
    background: linear-gradient(to top, rgba(18, 13, 22, 0.88) 0%, rgba(18, 13, 22, 0.35) 38%, rgba(18, 13, 22, 0) 62%);
    pointer-events: none;
  }

  .text {
    position: absolute;
    left: 16px;
    right: 16px;
    bottom: 18px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .eyebrow {
    font-weight: var(--font-weight-bold);
    font-size: 9.5px;
    letter-spacing: var(--tracking-label);
    color: rgba(243, 233, 241, 0.75);
  }

  .eyebrow--today {
    color: var(--color-rose);
  }

  .caption {
    font-weight: var(--font-weight-bold);
    font-size: 14px;
    line-height: 1.35;
    color: var(--color-text);
    /* Long captions: two lines, then an ellipsis — the full text is one
       tap away in the detail view. */
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .place {
    font-weight: var(--font-weight-semibold);
    font-size: 10.5px;
    color: var(--color-text-secondary);
  }

  .timer {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    background: rgba(243, 233, 241, 0.12);
  }

  .timer-fill {
    display: block;
    height: 100%;
    background: var(--color-rose);
    transform-origin: left;
    animation: timer linear both;
  }

  @keyframes timer {
    from {
      transform: scaleX(0);
    }
    to {
      transform: scaleX(1);
    }
  }
</style>
