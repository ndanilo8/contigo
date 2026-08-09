<script lang="ts">
  // Milestones strip — three glow-circle stations (README §Interactions
  // "Milestones"; design_handoff_contigo/Contigo Mockups.dc.html #3c
  // "our milestones" is the canonical mobile card (grepped verbatim:
  // header copy, 54px circles, TOGETHER/ENGAGED/MARRIED labels, "soon"
  // pill, the 32%-lit progress bar). #2b's "HITOS" card is the same
  // widget compacted for the desktop left column (24px circles, tighter
  // type) — English labels stay English there too (not "JUNTOS" etc.):
  // #2b is the Spanish-copy turn of the whole dashboard, same reason
  // CountdownCards keeps "REUNION"/"ANNIVERSARY" instead of that turn's
  // "REENCUENTRO"/"ANIVERSARIO". #1i is the amber palette this superseded
  // (task brief: "rose/lavender palette from 3c wins") — not used here.
  //
  // Tap ANY station -> MilestoneDetail: a lit one opens the #3d detail
  // view, an unlit one opens its "set it" form (date required, photo/
  // words optional) — see that component's header comment. Unlit
  // stations used to be a disabled, inert <button>; owner feedback from
  // live testing was that engaged/married then had no UI path to ever
  // get lit, so this is now the same tap target for both states.
  import { onMount } from 'svelte';
  import MilestoneDetail from './MilestoneDetail.svelte';
  import type { SafeCouple } from '../../lib/safe';
  import { t } from '../../lib/i18n';

  type MilestoneKind = 'together' | 'engaged' | 'married';
  const KIND_ORDER: MilestoneKind[] = ['together', 'engaged', 'married'];
  // Title Case for the detail modal header (#3d: "Together"); station
  // labels below get the same string with CSS text-transform: uppercase
  // rather than a second all-caps copy of this map.
  const KIND_LABEL: Record<MilestoneKind, string> = {
    together: t.milestones.together,
    engaged: t.milestones.engaged,
    married: t.milestones.married,
  };

  interface MilestoneRow {
    kind: MilestoneKind;
    date: string | null;
    caption: string | null;
    photoUrl: string | null;
  }

  interface Props {
    couple: SafeCouple;
  }

  const { couple }: Props = $props();

  // Unlit-everything default: if the fetch never resolves (offline, first
  // paint), the strip still renders its three dashed "soon" stations
  // instead of nothing at all.
  let rows = $state<MilestoneRow[]>(KIND_ORDER.map((kind) => ({ kind, date: null, caption: null, photoUrl: null })));
  let selectedKind = $state<MilestoneKind | null>(null);
  const selected = $derived(rows.find((r) => r.kind === selectedKind) ?? null);

  onMount(() => {
    fetch('/api/milestones')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: MilestoneRow[] | null) => {
        if (!Array.isArray(data)) return;
        const byKind = new Map(data.map((d) => [d.kind, d]));
        rows = KIND_ORDER.map((kind) => byKind.get(kind) ?? { kind, date: null, caption: null, photoUrl: null });
      })
      .catch(() => {
        // Network error: leave the unlit-everything default in place.
      });
  });

  const litCount = $derived(rows.filter((r) => r.date).length);
  // Dynamic, not the mockup's literal 32% — #3c/#2b both show exactly one
  // of three lit, and 1/3 rounds to 33%, not 32% (their number is an
  // eyeballed illustration value, not a formula); this computes the real
  // fraction so the bar tracks however many stations are actually lit.
  const litPct = $derived(Math.round((litCount / 3) * 100));

  /** Station date label, dd.mm.yyyy (the mockups' own format). A
   *  plain string split, not wallClock/zonedInstant: `milestone.date` is
   *  already a bare YYYY-MM-DD calendar date with no time/zone component
   *  (src/db/schema.ts), so there's no instant to resolve in `anchorTz` —
   *  unlike `couple.nextReunion`'s money-shot countdown math (see
   *  CountdownCards.svelte), nothing here needs a real Date at all. */
  function dotDate(dateStr: string): string {
    const [y, m, d] = dateStr.split('-');
    return `${d}.${m}.${y}`;
  }

  function openStation(row: MilestoneRow) {
    // Owner feedback (live testing): unlit stations had no way to ever
    // get lit from the UI. Tapping one now opens MilestoneDetail in its
    // "set it" form (date required, photo/words optional) instead of
    // being inert — see that component's header comment.
    selectedKind = row.kind;
  }

  function closeDetail() {
    selectedKind = null;
  }

  function handleUpdated(updated: MilestoneRow) {
    rows = rows.map((r) => (r.kind === updated.kind ? updated : r));
  }
</script>

<div class="milestones">
  <div class="header">{t.milestones.header}</div>

  <div class="stations">
    {#each rows as row (row.kind)}
      <button
        type="button"
        class="station"
        class:station--lit={!!row.date}
        onclick={() => openStation(row)}
      >
        <span class="dot" class:dot--lit={!!row.date}>
          {#if row.date}
            {#if row.photoUrl}
              <img class="dot-photo" src={row.photoUrl} alt="" />
            {/if}
          {:else}
            <svg class="dot-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="rgba(243,233,241,.3)" stroke-width="2">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <circle cx="9" cy="10" r="1.6" />
              <path d="m5 19 5-5 3 3 3.5-3.5L21 18" />
            </svg>
          {/if}
        </span>
        <span class="kind-label" class:kind-label--unlit={!row.date}>{KIND_LABEL[row.kind]}</span>
        {#if row.date}
          <span class="date-label nums">{dotDate(row.date)}</span>
        {:else}
          <span class="soon-pill">{t.milestones.soon}</span>
        {/if}
      </button>
    {/each}
  </div>

  <div class="progress" style="background: linear-gradient(90deg, var(--color-lavender) 0 {litPct}%, rgba(243, 233, 241, 0.07) {litPct}%)"></div>

  <!-- Task 17 stats-line seam (design #2b, directly under the HITOS
       card's progress bar): "214 fotos · 37 canciones · 3 cartas · 6
       visitas" needs cross-feature counts (memories/songs/letters/visits)
       this component has no access to — left for whichever task wires
       those totals together. Desktop-only per #2b; no mobile mockup (#3a/
       #3c) shows this line at all. -->
</div>

{#if selected}
  <MilestoneDetail
    kind={selected.kind}
    label={KIND_LABEL[selected.kind]}
    date={selected.date}
    caption={selected.caption}
    photoUrl={selected.photoUrl}
    {couple}
    onclose={closeDetail}
    onupdated={handleUpdated}
  />
{/if}

<style>
  .milestones {
    background: var(--color-card);
    border: 1px solid var(--color-hairline);
    border-radius: var(--radius-card-lg);
    padding: 20px 22px;
    box-sizing: border-box;
    /* Desktop's 24px circles (set below) need a smaller station gap and
       photo-fill padding than mobile's 54px ones; both read off this one
       custom property instead of duplicating every dot rule per
       breakpoint. */
    --dot-size: 54px;
  }

  .header {
    font-weight: var(--font-weight-bold);
    font-size: var(--font-size-label);
    letter-spacing: var(--tracking-label-lg);
    text-transform: uppercase;
    color: var(--color-text-secondary);
    margin-bottom: 16px;
  }

  .stations {
    display: flex;
    justify-content: space-around;
    align-items: flex-start;
  }

  .station {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 9px;
    background: none;
    border: none;
    padding: 0;
    font-family: var(--font-family-base);
    cursor: pointer;
  }

  .dot {
    width: var(--dot-size);
    height: var(--dot-size);
    border-radius: 50%;
    box-sizing: border-box;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .dot:not(.dot--lit) {
    border: 1.5px dashed rgba(243, 233, 241, 0.22);
    background: rgba(243, 233, 241, 0.03);
  }

  .dot--lit {
    padding: 2px;
    background: radial-gradient(circle at 40% 35%, #d3c2f4, #b49ae8 60%, #8266bd);
    box-shadow: 0 0 20px rgba(180, 154, 232, 0.55);
  }

  .dot-photo {
    width: 100%;
    height: 100%;
    border-radius: 50%;
    object-fit: cover;
    display: block;
  }

  .kind-label {
    font-weight: var(--font-weight-black);
    font-size: 11px;
    letter-spacing: var(--tracking-button-sm);
    color: var(--color-text);
  }

  .kind-label--unlit {
    color: rgba(243, 233, 241, 0.32);
  }

  .date-label {
    font-weight: var(--font-weight-semibold);
    font-size: 9.5px;
    color: var(--color-text-secondary);
  }

  .soon-pill {
    font-weight: var(--font-weight-bold);
    font-size: 9px;
    color: var(--color-rose);
    background: rgba(233, 143, 177, 0.1);
    border: 1px solid var(--color-rose-border);
    border-radius: var(--radius-pill);
    padding: 2px 9px;
  }

  .progress {
    height: 3px;
    border-radius: 2px;
    margin: 18px 0 0;
  }

  @media (min-width: 1200px) {
    .milestones {
      border-radius: var(--radius-card);
      padding: 14px 16px 15px;
      --dot-size: 24px;
    }

    .header {
      font-size: 9px;
      letter-spacing: var(--tracking-label);
      margin-bottom: 13px;
    }

    .stations {
      align-items: flex-start;
    }

    .station {
      gap: 7px;
    }

    /* #2b's compact circles are too small to legibly show the dashed
       "unset" icon (24px vs. #3c's 54px) — the mockup itself omits it at
       this size, empty dashed ring only. */
    .dot-icon {
      display: none;
    }

    .kind-label {
      font-size: 9.5px;
      letter-spacing: 0.06em;
    }

    .date-label {
      font-size: 8.5px;
    }

    .soon-pill {
      padding: 2px 8px;
    }

    .dot--lit {
      box-shadow: 0 0 16px rgba(180, 154, 232, 0.6), inset 0 -2px 4px rgba(0, 0, 0, 0.3);
    }

    .progress {
      margin-top: 14px;
    }
  }
</style>
