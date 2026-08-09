<script lang="ts">
  // Globe with hearts arc — Task 11. Faithful port of design_handoff_contigo/
  // Contigo Prototype.dc.html's `drawGlobe()` (Component class, lines
  // ~273-322): same d3-geo orthographic projection/fitExtent, same
  // great-circle sampling + clearance + heart-spacing constants, same
  // avatar-node crop math (README §Interactions "Globe"). All of the
  // arithmetic itself lives in src/lib/globe.ts (unit-tested there,
  // independent of mounting a component) — this component only turns the
  // already-computed model into markup, and redraws it when the container
  // resizes.
  //
  // The prototype's `drawGlobe()` is a one-shot imperative `el.innerHTML =
  // ...` guarded by `el.dataset.done` (so it never re-runs). Here that
  // guard is unnecessary — `model` is a `$derived` that recomputes
  // whenever `width`/`height`/`partners`/`avatarUrls` change, and Svelte's
  // own diffing handles the redraw, including on resize (desktop's 560px
  // globe vs. mobile's 280px one — see Home.svelte's `.globe-region`).
  import { computeGlobe, HEART_PATH } from '../../lib/globe';
  import type { Role, SafePartner } from '../../lib/safe';

  interface Props {
    partners: SafePartner[];
    // Defaults to each partner's own `avatarUrl` (src/lib/safe.ts's
    // `avatarUrlFor`) — this prop exists only for callers that need to
    // override a photo without touching the partner record itself.
    avatarUrls?: Partial<Record<Role, string>>;
  }

  const { partners, avatarUrls }: Props = $props();

  // `el.clientWidth||390, el.clientHeight||280` — drawGlobe()'s own
  // fallback for a container that hasn't been laid out yet (SSR, or the
  // first frame before the ResizeObserver behind `bind:clientWidth` has
  // measured anything real).
  let width = $state(390);
  let height = $state(280);

  const model = $derived(computeGlobe(partners, avatarUrls, width, height));
</script>

<div class="globe-wrap" bind:clientWidth={width} bind:clientHeight={height}>
  <svg
    aria-hidden="true"
    width={model.width}
    height={model.height}
    viewBox="0 0 {model.width} {model.height}"
    style="display:block"
  >
    <defs>
      <radialGradient id="globe-psp" cx="40%" cy="30%">
        <stop offset="0%" stop-color="var(--color-globe-sphere-1)" />
        <stop offset="70%" stop-color="var(--color-globe-sphere-2)" />
        <stop offset="100%" stop-color="var(--color-globe-sphere-3)" />
      </radialGradient>
      {#each model.nodes as node (node.role)}
        <clipPath id={node.clipId}><circle cx={node.cx} cy={node.cy} r={node.r} /></clipPath>
      {/each}
    </defs>

    <rect width={model.width} height={model.height} fill="url(#globe-psp)" />
    <path d={model.graticulePath} class="graticule" />
    <path d={model.landPath} class="land" />
    {#each model.homePaths as d}
      <path {d} class="home-country" />
    {/each}

    <!-- Hearts: each is an outer <g> translated to its arc point, wrapping
         an inner <path> whose own `transform` attribute (translate+scale
         .2, centered) is the *rest* position — see globe.ts / the `.heart`
         style rule below for why the running `heartwave` animation
         supersedes that attribute rather than composing with it, and why
         that's kept rather than "fixed" (it's what the prototype's own
         screenshot shows). -->
    {#each model.hearts as heart, k (k)}
      <g transform="translate({heart.cx} {heart.cy})">
        <path
          d={HEART_PATH}
          class="heart"
          transform="translate({heart.innerOffset} {heart.innerOffset}) scale({heart.scale})"
          style="animation-delay: calc(var(--motion-heartwave-stagger) * {heart.delayIndex})"
        />
      </g>
    {/each}

    {#each model.nodes as node (node.role)}
      <circle
        class="ring ring--{node.role}"
        cx={node.cx}
        cy={node.cy}
        r={node.r + 3.5}
        style="stroke-width:1.5;opacity:.9"
      />
      <circle
        class="ring ring--{node.role}"
        cx={node.cx}
        cy={node.cy}
        r={node.r + 3.5}
        style="stroke-width:6;opacity:.16"
      />
      <image
        href={node.imgHref}
        x={node.imgX}
        y={node.imgY}
        width={node.imgSize}
        height={node.imgSize}
        clip-path="url(#{node.clipId})"
        preserveAspectRatio="xMidYMid slice"
      />
    {/each}
  </svg>

  <!-- Rotated distance label — drawGlobe() builds this as a plain
       absolutely-positioned <div> sibling of the <svg>, not SVG text
       (so it gets normal CSS text-shadow), rotated to the arc's tangent
       at its midpoint. Decorative/redundant with the .sr-only text below,
       so it's aria-hidden too. -->
  <div
    class="label"
    aria-hidden="true"
    style="left:{model.label.x}px;top:{model.label.y}px;transform:translate(-50%,-50%) rotate({model.label.angleDeg}deg) translateY(-15px)"
  >
    {model.label.text}
  </div>

  <span class="sr-only">{model.distanceKm} km apart</span>
</div>

<style>
  .globe-wrap {
    position: relative;
    width: 100%;
    height: 100%;
  }

  .graticule {
    fill: none;
    stroke: var(--color-globe-graticule);
    stroke-width: 0.6;
  }

  .land {
    fill: var(--color-globe-land);
  }

  .home-country {
    fill: var(--color-globe-home-country);
    /* drawGlobe() literal rgba(233,143,177,.55) — exactly --color-rose-border-strong. */
    stroke: var(--color-rose-border-strong);
    stroke-width: 1;
  }

  .heart {
    fill: var(--color-rose);
    /* drawGlobe() literal drop-shadow — no named token at this exact alpha (.6). */
    filter: drop-shadow(0 0 3px rgba(233, 143, 177, 0.6));
    animation: heartwave var(--motion-heartwave-duration) ease-in-out infinite;
    /* `transform-box:fill-box;transform-origin:center` — needed so the
       `heartwave` keyframes' `transform:scale(...)` pivots around the
       heart glyph's own center. Empirically verified (Playwright, this
       exact markup): once this animation is running, its `transform`
       value entirely supersedes the presentation-attribute `transform`
       above (translate+scale(.2)) rather than composing with it — that's
       standard CSS-over-presentation-attribute behavior, not a Svelte
       quirk. The visible result (hearts pulsing at close to full glyph
       size, forming a touching/slightly-overlapping chain along the arc,
       not tiny dots with gaps) matches
       design_handoff_contigo/screenshots/3a-dashboard-mobile.png exactly,
       so it's kept rather than "corrected". */
    transform-box: fill-box;
    transform-origin: center;
  }

  .ring {
    fill: none;
  }

  .ring--him {
    stroke: var(--color-rose);
  }

  .ring--her {
    stroke: var(--color-lavender);
  }

  .label {
    position: absolute;
    pointer-events: none;
    white-space: nowrap;
    font-weight: var(--font-weight-bold);
    font-size: 12px;
    letter-spacing: var(--tracking-label);
    color: var(--color-text);
    /* drawGlobe() literal — a one-off text-shadow, no named token. */
    text-shadow: 0 1px 6px rgba(20, 12, 26, 0.9);
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
  }
</style>
