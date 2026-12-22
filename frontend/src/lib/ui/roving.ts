/**
 * Roving focus for a role="toolbar" (WAI-ARIA APG): the toolbar is one tab stop, landing on
 * the control used last, and ← → move between its controls, Home and End to the ends. A
 * control dimmed with aria-disabled stays in the order, so its reason can still be reached;
 * one with the disabled attribute, or hidden, is passed over.
 *
 * Arrow keys pressed inside a text field, or in a control that opens a menu while the menu has
 * the key, are left alone. A number field gives up ← and →, or there'd be no way past it: it
 * keeps ↑ ↓ for its value, and Home and End.
 *
 * A control that's disabled while its own work runs, as Fetch is, drops the keyboard's focus.
 * It gets it back when it can be used again, unless focus has gone somewhere else by then.
 */
export function roving(toolbar: HTMLElement) {
  // In a tab that isn't showing, nothing is on screen: which controls are hidden themselves
  // can't be told, so all count, and there's one tab stop when the tab comes back.
  const onScreen = () => toolbar.offsetParent !== null
  const controls = () =>
    [...toolbar.querySelectorAll<HTMLElement>('button, input, select, [role="switch"]')].filter((el) => !(el as HTMLButtonElement).disabled && (el.offsetParent !== null || !onScreen()) && !el.closest('[role="menu"]'))

  /** Makes el the toolbar's one tab stop. */
  const settle = (el: HTMLElement | undefined) => {
    const all = controls()
    const stop = el && all.includes(el) ? el : all[0]
    for (const c of all) c.tabIndex = c === stop ? 0 : -1
  }

  /** The control the keyboard was on, until focus leaves it for something else. */
  let last: HTMLElement | null = null
  const onFocus = (e: FocusEvent) => {
    const el = e.target as HTMLElement
    settle(el)
    last = el.matches(':focus-visible') ? el : null
  }
  const onBlur = (e: FocusEvent) => {
    if (e.target === last && !(last as HTMLButtonElement).disabled) last = null
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const here = e.target as HTMLElement
    if (here instanceof HTMLInputElement && here.type !== 'checkbox' && !(here.type === 'number' && e.key.startsWith('Arrow'))) return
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
    if (last && document.activeElement === document.body && all.includes(last)) last.focus()
  })
  watch.observe(toolbar, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'hidden'] })
  settle(undefined)
  toolbar.addEventListener('focusin', onFocus)
  toolbar.addEventListener('focusout', onBlur)
  toolbar.addEventListener('keydown', onKey)
  return {
    destroy() {
      watch.disconnect()
      toolbar.removeEventListener('focusin', onFocus)
      toolbar.removeEventListener('focusout', onBlur)
      toolbar.removeEventListener('keydown', onKey)
    },
  }
}
