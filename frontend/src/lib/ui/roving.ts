/**
 * Roving focus for a role="toolbar" (WAI-ARIA APG): the toolbar is one tab stop, landing on
 * the control used last, and ← → move between its controls, Home and End to the ends. A
 * control dimmed with aria-disabled stays in the order, so its reason can still be reached;
 * one with the disabled attribute, or hidden, is passed over.
 *
 * Arrow keys pressed inside a text field, or in a control that opens a menu while the menu has
 * the key, are left alone.
 */
export function roving(toolbar: HTMLElement) {
  const controls = () =>
    [...toolbar.querySelectorAll<HTMLElement>('button, input, select, [role="switch"]')].filter((el) => !(el as HTMLButtonElement).disabled && el.offsetParent !== null && !el.closest('[role="menu"]'))

  /** Makes el the toolbar's one tab stop. */
  const settle = (el: HTMLElement | undefined) => {
    const all = controls()
    const stop = el && all.includes(el) ? el : all[0]
    for (const c of all) c.tabIndex = c === stop ? 0 : -1
  }

  const onFocus = (e: FocusEvent) => settle(e.target as HTMLElement)
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const here = e.target as HTMLElement
    if (here instanceof HTMLInputElement && here.type !== 'checkbox') return
    const all = controls()
    const i = all.indexOf(here)
    if (i < 0) return
    const to = e.key === 'ArrowRight' ? (i + 1) % all.length : e.key === 'ArrowLeft' ? (i - 1 + all.length) % all.length : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : -1
    if (to < 0) return
    e.preventDefault()
    settle(all[to])
    all[to].focus()
  }

  // Controls come and go (Changes, the folded button): keep exactly one tab stop.
  const watch = new MutationObserver(() => {
    const all = controls()
    settle(all.find((c) => c.tabIndex === 0) ?? all[0])
  })
  watch.observe(toolbar, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'hidden'] })
  settle(undefined)
  toolbar.addEventListener('focusin', onFocus)
  toolbar.addEventListener('keydown', onKey)
  return {
    destroy() {
      watch.disconnect()
      toolbar.removeEventListener('focusin', onFocus)
      toolbar.removeEventListener('keydown', onKey)
    },
  }
}
