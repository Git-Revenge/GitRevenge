<script lang="ts" module>
  import type { IconName } from './Icon.svelte'

  /** One side of a stepper: fewer or more, out or in. */
  export interface Step {
    /** Its accessible name: "More levels". */
    label: string
    /** The key that does the same where the stepper's subject has focus, named in its tooltip. */
    key?: string
    /** Drawn in place of − or +, where the steps are a way along rather than an amount. */
    icon?: IconName
    /** Why it can't step now, or false when it can. It stays focusable, so the reason can be read. */
    off: string | false
    run: () => void
  }
</script>

<script lang="ts">
  // A value stepped down or up, or picked from a menu, in one track (#1395): a label, −, the
  // value, +, and anything after (Zoom's Fit). The track is the .segmented ground, so it sits
  // with Tree | Diagram. At a limit a step is dimmed with aria-disabled, not disabled: it stays
  // in the toolbar's order and its reason shows on focus and hover, and is read with it.
  // The width of the value is --stepper-value, for one whose values differ a lot in length.
  import type { Snippet } from 'svelte'
  import ContextMenu, { type MenuItem } from '../ContextMenu.svelte'
  import Icon from './Icon.svelte'

  let {
    label,
    value,
    valueName,
    less,
    more,
    items,
    field,
    tips = 'below',
    children,
  }: {
    /** The group's name, shown in small capitals before the steps: "Levels". */
    label: string
    /** The value as shown: "3 of 5", "84%". */
    value?: string
    /** The value button's accessible name: "Levels: 3 of 5. Choose a level". */
    valueName?: string
    less: Step
    more: Step
    /** The choices the value's menu offers, read when it opens. */
    items?: () => MenuItem[]
    /** Shown instead of the value and its menu: a box to type the value in (PDF's page). */
    field?: Snippet
    /** Where a reason shows: under the track, or above it for one in the bottom right corner. */
    tips?: 'below' | 'above'
    children?: Snippet
  } = $props()

  const id = $props.id()
  /** The step whose reason is showing. */
  let tip = $state<'less' | 'more' | null>(null)
  let menu = $state<{ x: number; y: number; items: MenuItem[] } | null>(null)

  function open(e: Event) {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    menu = { x: box.left, y: box.bottom + 4, items: items?.() ?? [] }
  }
</script>

{#snippet side(step: Step, which: 'less' | 'more')}
  <button
    class="step"
    aria-label={step.label}
    aria-disabled={step.off ? 'true' : undefined}
    aria-describedby={step.off ? `${id}-${which}` : undefined}
    title={step.off ? undefined : step.key ? `${step.label} (${step.key})` : step.label}
    onclick={() => !step.off && step.run()}
    onfocus={() => (tip = which)}
    onblur={() => (tip = null)}
    onmouseenter={() => (tip = which)}
    onmouseleave={() => (tip = null)}
  >
    <Icon name={step.icon ?? (which === 'less' ? 'minus' : 'plus')} size={15} />
  </button>
  {#if step.off}<span class="tip" class:above={tips === 'above'} class:shown={tip === which} role="tooltip" id="{id}-{which}">{step.off}</span>{/if}
{/snippet}

<span class="stepper" role="group" aria-label={label}>
  <span class="name" aria-hidden="true">{label}</span>
  {@render side(less, 'less')}
  {#if field}
    {@render field()}
  {:else}
    <button
      class="value"
      aria-haspopup="menu"
      aria-expanded={!!menu}
      aria-label={valueName}
      onclick={open}
      onkeydown={(e) => {
        if (e.key !== 'ArrowDown') return
        e.preventDefault()
        open(e)
      }}>{value}<Icon name="chevron" size={12} /></button
    >
  {/if}
  {@render side(more, 'more')}
  {@render children?.()}
</span>

{#if menu}
  <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => (menu = null)} />
{/if}

<style>
  .stepper {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    height: var(--btn-h-md);
    padding: 2px;
    box-sizing: border-box;
    border-radius: var(--r-md);
    background: var(--paper-deep);
  }

  .name {
    padding: 0 6px 0 8px;
    font-family: var(--font-mono);
    font-size: calc(12px * var(--ui-scale));
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ink-mute);
    white-space: nowrap;
  }

  /* Steps and anything after them (Fit) are squares of the track's inner height. */
  .stepper :global(.step) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--btn-h-sm);
    height: var(--btn-h-sm);
    padding: 0;
    background: none;
    border: none;
    border-radius: var(--btn-r-sm);
    color: var(--ink-soft);
    transition:
      background-color var(--dur-quick),
      color var(--dur-quick);
  }

  .stepper :global(.step:hover:not([aria-disabled='true'], :disabled)) {
    background: var(--paper);
    color: var(--ink);
  }

  .stepper :global(.step[aria-disabled='true']),
  .stepper :global(.step:disabled) {
    opacity: 0.45;
    cursor: default;
  }

  .stepper :global(.step[aria-pressed='true']) {
    background: var(--selected);
    color: var(--link);
  }

  .value {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-width: var(--stepper-value, 76px);
    height: var(--btn-h-sm);
    padding: 0 8px;
    box-sizing: border-box;
    background: var(--paper);
    border: none;
    border-radius: var(--btn-r-sm);
    box-shadow: 0 0 0 1px var(--paper-edge);
    color: var(--ink);
    font-family: var(--font-mono);
    font-size: calc(12.5px * var(--ui-scale));
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .value :global(svg) {
    color: var(--ink-mute);
  }

  /* The reason a step can't go further: under the track, on focus or hover. Always in the
     document, so aria-describedby reads it when it isn't showing. */
  .tip {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    z-index: 5;
    width: max-content;
    max-width: 320px;
    padding: 6px 10px;
    border-radius: var(--r-sm);
    background: var(--ink);
    color: var(--paper);
    font-size: calc(12.5px * var(--ui-scale));
    line-height: 1.4;
    white-space: normal;
    pointer-events: none;
  }

  .tip.above {
    top: auto;
    left: auto;
    right: 0;
    bottom: calc(100% + 6px);
  }

  .tip:not(.shown) {
    width: 1px;
    height: 1px;
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
  }

  :global(:root[data-less-motion]) .stepper :global(.step) {
    transition: none;
  }
</style>
