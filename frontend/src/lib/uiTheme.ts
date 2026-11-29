// The window's themes (#1144): the look of the whole window, apart from light or dark. Each is a
// set of blocks in style.css under data-ui-theme on the document root (Ink, the default, has no
// attribute), with an interface font of its own and the code colours that match it.

import { reducedMotion } from './ui/motion'

type Transition = { ready?: Promise<void>; finished?: Promise<void>; updateCallbackDone?: Promise<void> }
type Transitions = Document & { startViewTransition?: (update: () => Promise<void>) => Transition | undefined }

/** Changes the look of the whole window, cross-fading through a view transition where the engine
 * has one (WebView2 and WebKit do), over --dur-base from style.css; anyone asking for less motion
 * gets the change at once. The update waits two frames so the graph's canvas, which repaints on
 * the next frame, is in the new picture rather than flipping after the fade. */
export function crossFade(update: () => void) {
  const doc = document as Transitions
  if (!doc.startViewTransition || reducedMotion()) {
    update()
    return
  }
  const fade = doc.startViewTransition(() => {
    update()
    return new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
  })
  // Settings applies a change as it's picked (#1096), so a second change (or Undo) can cut a
  // fade short. The engine then rejects the fade's promises, though the change is made: not an
  // error to report.
  const quiet = () => {}
  fade?.ready?.catch(quiet)
  fade?.finished?.catch(quiet)
  fade?.updateCallbackDone?.catch(quiet)
}

/** A theme: its id ('' for Ink), its name and a line about it, the font that comes with the
 * app it's set in, the code colour family that matches it ('' for Ink), and a swatch of each
 * version for its chip: the ground and two of its colours. */
export type UITheme = {
  id: string
  name: string
  line: string
  font: string
  code: string
  swatch: { light: [string, string, string]; dark: [string, string, string] }
}

export const UI_THEMES: UITheme[] = [
  {
    id: '',
    name: 'Ink',
    line: 'Watercolour ink on paper, in Fraunces. The default.',
    font: 'Fraunces',
    code: '',
    swatch: { light: ['#faf6ef', '#cb0162', '#1a5b6e'], dark: ['#1a1614', '#e24a8a', '#5ba3b8'] },
  },
  {
    id: 'corporate',
    name: 'Corporate',
    line: 'Slate and steel blue, in Inter. Quiet enough for work.',
    font: 'Inter',
    code: 'github',
    swatch: { light: ['#f6f7f9', '#2c5a85', '#4f7d6e'], dark: ['#161b22', '#7ea6cf', '#7fb3a8'] },
  },
  {
    id: 'phosphor',
    name: 'Phosphor',
    line: 'A terminal’s green, all in JetBrains Mono.',
    font: 'JetBrains Mono',
    code: 'phosphor',
    swatch: { light: ['#f3f6ef', '#1e6e38', '#8a5c00'], dark: ['#0c100d', '#5ee08a', '#e6b450'] },
  },
  {
    id: 'contrast',
    name: 'High Contrast',
    line: 'Black and white at 7:1 or more, in Atkinson Hyperlegible.',
    font: 'Atkinson Hyperlegible',
    code: 'ink-contrast',
    swatch: { light: ['#ffffff', '#0b3ea8', '#000000'], dark: ['#000000', '#ffd23f', '#8cc8ff'] },
  },
]

export const uiThemeOf = (id: string): UITheme => UI_THEMES.find((t) => t.id === id) ?? UI_THEMES[0]

/** The code colours in use: a family chosen by name ('ink' is Ink), or the theme's own. */
export function codeFamilyFor(codeTheme: string, uiTheme: string): string {
  if (codeTheme === 'ink') return ''
  return codeTheme || uiThemeOf(uiTheme).code
}

const KEY = 'gitrevenge.uiTheme'

/** Sets the theme on the document root, cross-fading when it changes, and keeps it for the next
 * start, so the first paint is in it before the settings are read. */
export function applyUITheme(id: string) {
  const root = document.documentElement
  const theme = uiThemeOf(id).id
  if ((root.dataset.uiTheme ?? '') !== theme)
    crossFade(() => {
      if (theme) root.dataset.uiTheme = theme
      else delete root.dataset.uiTheme
    })
  try {
    if (theme) localStorage.setItem(KEY, theme)
    else localStorage.removeItem(KEY)
  } catch {
    // Without storage, the first paint is Ink until the settings are read.
  }
}

/** The theme kept from the last start, or '' for Ink. */
export function lastUITheme(): string {
  try {
    return uiThemeOf(localStorage.getItem(KEY) ?? '').id
  } catch {
    return ''
  }
}
