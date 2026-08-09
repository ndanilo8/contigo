<script lang="ts">
  // Seal (#10a) / unseal (#10b) ceremony, ported from
  // design_handoff_contigo/Contigo Mockups.dc.html's `sealFlap`/`waxDrop`/
  // `sealShine` and `crackL`/`crackR`/`flapOpen`/`letterRise`/`unsealGlow`
  // keyframes and the envelope/wax-seal markup structure (same viewBox/path
  // data, same layered divs) — durations rescaled from the mockups' 5s DEMO
  // LOOP down to a ~1.6s ONE-SHOT (README §Design Tokens "Motion": "seal/
  // unseal ~5s loops in mocks (one-shot ~1.6s in production)"), so every
  // keyframe percentage below is the mockup's own timing, just replayed
  // once instead of looped.
  //
  // This component owns nothing but the animation: it fires `ondone` once
  // (after DURATION_MS) and the caller (Compose.svelte for seal,
  // Letters.svelte for unseal) decides what happens next.
  import { onMount } from 'svelte';
  import { portal } from '../../lib/portal';

  interface Props {
    variant: 'seal' | 'unseal';
    /** Seal: "sealed until aug 30". Unseal: the letter's title. */
    title: string;
    /** Seal: "opens in 22d". Unseal: "sealed N days ago". */
    subtitle: string;
    ondone: () => void;
  }

  const { variant, title, subtitle, ondone }: Props = $props();

  const DURATION_MS = 1600;

  onMount(() => {
    const t = setTimeout(ondone, DURATION_MS);
    return () => clearTimeout(t);
  });
</script>

<div class="overlay" role="status" aria-live="polite" use:portal>
  <div class="card">
    {#if variant === 'seal'}
      <div class="envelope">
        <div class="envelope-body"></div>
        <div class="envelope-inner"></div>
        <div class="flap flap--seal">
          <svg width="150" height="52" viewBox="0 0 150 52"
            ><path d="M2 2 L75 50 L148 2 Q75 -2 2 2 Z" fill="#4c2c50" stroke="rgba(233,143,177,.6)" stroke-width="1.5"
            ></path></svg
          >
        </div>
        <div class="wax">
          <div class="wax-body"></div>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="#7c3a58" class="wax-heart"
            ><path
              d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
            ></path></svg
          >
          <div class="wax-shine"></div>
        </div>
      </div>
    {:else}
      <div class="envelope envelope--unseal">
        <div class="glow"></div>
        <div class="letter-paper">
          <div class="paper-lines">
            <span></span><span></span><span></span>
          </div>
        </div>
        <div class="flap flap--unseal">
          <svg width="150" height="52" viewBox="0 0 150 52"
            ><path d="M2 2 L75 50 L148 2 Q75 -2 2 2 Z" fill="#2f2450" stroke="rgba(180,154,232,.6)" stroke-width="1.5"
            ></path></svg
          >
        </div>
        <div class="wax wax--crack">
          <div class="crack crack--l"><div class="crack-half"></div></div>
          <div class="crack crack--r"><div class="crack-half"></div></div>
        </div>
      </div>
    {/if}
    <div class="title">{title}</div>
    <div class="subtitle" class:subtitle--lavender={variant === 'unseal'}>{subtitle}</div>
  </div>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    background: rgba(18, 13, 22, 0.72);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 50;
  }

  .card {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 36px 26px 32px;
  }

  .envelope {
    position: relative;
    width: 150px;
    height: 104px;
    perspective: 420px;
  }

  .envelope--unseal {
    height: 130px;
  }

  .envelope-body {
    position: absolute;
    inset: 0;
    border-radius: 12px;
    background: #33203c;
    border: 1.5px solid rgba(233, 143, 177, 0.5);
  }

  .envelope-inner {
    position: absolute;
    left: 14px;
    right: 14px;
    top: 16px;
    bottom: 16px;
    border-radius: 6px;
    background: #f3e9f1;
    opacity: 0.14;
  }

  .flap {
    position: absolute;
    left: 0;
    right: 0;
    top: 0;
    height: 52px;
    transform-origin: top;
  }

  .flap--seal {
    animation: sealFlapOnce 1.6s ease-in-out forwards;
  }

  .flap--unseal {
    top: 26px;
    z-index: 2;
    animation: flapOpenOnce 1.6s ease-in-out forwards;
  }

  .wax {
    position: absolute;
    left: 50%;
    top: 44px;
    width: 44px;
    height: 44px;
    margin-left: -22px;
    animation: waxDropOnce 1.6s ease-in-out forwards;
  }

  .wax-body {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: radial-gradient(circle at 38% 32%, #f0a8c4, #e98fb1 55%, #c06a92);
    box-shadow: 0 2px 10px rgba(233, 143, 177, 0.5), inset 0 -2px 5px rgba(120, 40, 75, 0.55);
  }

  .wax-heart {
    position: absolute;
    left: 12px;
    top: 12px;
  }

  .wax-shine {
    position: absolute;
    inset: 4px;
    border-radius: 50%;
    background: linear-gradient(115deg, transparent 38%, rgba(255, 255, 255, 0.8) 50%, transparent 62%);
    animation: sealShineOnce 1.6s ease-in-out forwards;
  }

  .wax--crack {
    position: absolute;
    left: 50%;
    top: 66px;
    width: 44px;
    height: 44px;
    margin-left: -22px;
    z-index: 3;
  }

  .crack {
    position: absolute;
    top: 0;
    width: 24px;
    height: 44px;
    overflow: hidden;
  }

  .crack--l {
    left: 0;
    animation: crackLOnce 1.6s ease-in-out forwards;
  }

  .crack--r {
    right: 0;
    animation: crackROnce 1.6s ease-in-out forwards;
  }

  .crack-half {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: radial-gradient(circle at 38% 32%, #c8b4f0, #b49ae8 55%, #8a6cc4);
    box-shadow: inset 0 -2px 5px rgba(50, 30, 90, 0.55);
  }

  .crack--r .crack-half {
    margin-left: -24px;
  }

  .glow {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 104px;
    border-radius: 12px;
    background: #251d3b;
    border: 1.5px solid rgba(180, 154, 232, 0.55);
    animation: unsealGlowOnce 1.6s ease-in-out forwards;
  }

  .letter-paper {
    position: absolute;
    left: 14px;
    right: 14px;
    bottom: 16px;
    height: 78px;
    border-radius: 6px;
    background: #f3e9f1;
    animation: letterRiseOnce 1.6s ease-in-out forwards;
  }

  .paper-lines {
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .paper-lines span {
    height: 4px;
    border-radius: 3px;
    background: rgba(38, 27, 44, 0.3);
  }

  .paper-lines span:nth-child(1) {
    width: 70%;
  }
  .paper-lines span:nth-child(2) {
    width: 88%;
    background: rgba(38, 27, 44, 0.22);
  }
  .paper-lines span:nth-child(3) {
    width: 60%;
    background: rgba(38, 27, 44, 0.22);
  }

  .title {
    font-weight: var(--font-weight-black);
    font-size: 15px;
    color: var(--color-text);
    margin-top: 26px;
  }

  .subtitle {
    font-weight: var(--font-weight-medium);
    font-size: 11px;
    color: var(--color-text-secondary);
    margin-top: 5px;
  }

  .subtitle--lavender {
    color: var(--color-lavender);
  }

  /* Keyframe percentages copied verbatim from the mockups' 5s-loop versions
     (sealFlap/waxDrop/sealShine/crackL/crackR/flapOpen/letterRise/
     unsealGlow) — only the duration+iteration-count differ (one-shot,
     `forwards` so the end state holds instead of looping back to 0%). */
  @keyframes sealFlapOnce {
    0%, 18% { transform: rotateX(180deg); }
    38%, 100% { transform: rotateX(0); }
  }
  @keyframes waxDropOnce {
    0%, 42% { opacity: 0; transform: scale(2.6); }
    56% { opacity: 1; transform: scale(0.92); }
    64% { transform: scale(1.06); }
    70%, 100% { opacity: 1; transform: scale(1); }
  }
  @keyframes sealShineOnce {
    0%, 68% { opacity: 0; }
    78% { opacity: 0.55; }
    88%, 100% { opacity: 0; }
  }
  @keyframes crackLOnce {
    0%, 30% { transform: translate(0, 0) rotate(0); }
    55%, 100% { transform: translate(-14px, 10px) rotate(-24deg); opacity: 0; }
  }
  @keyframes crackROnce {
    0%, 30% { transform: translate(0, 0) rotate(0); }
    55%, 100% { transform: translate(15px, 8px) rotate(26deg); opacity: 0; }
  }
  @keyframes flapOpenOnce {
    0%, 45% { transform: rotateX(0); }
    72%, 100% { transform: rotateX(180deg); }
  }
  @keyframes letterRiseOnce {
    0%, 55% { transform: translateY(0); }
    85%, 100% { transform: translateY(-34px); }
  }
  @keyframes unsealGlowOnce {
    0%, 50% { opacity: 0; box-shadow: 0 0 26px rgba(180, 154, 232, 0); }
    80% { opacity: 1; box-shadow: 0 0 26px rgba(180, 154, 232, 0.35); }
    100% { opacity: 0.75; box-shadow: 0 0 26px rgba(180, 154, 232, 0.35); }
  }

  /* prefers-reduced-motion is handled globally by src/styles/tokens.css
     (forces every animation-duration to 0.01ms) — no local override needed
     here. The ondone() timer above is unaffected by that (fixed 1600ms
     independent of the CSS), so the caller still transitions on schedule. */
</style>
