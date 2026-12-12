import { GraphDensity, GraphViews, SetGraphDensity, SetGraphView, SetTheme, Theme } from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
import type { Density } from './graph/draw'
import { currentView, savedFor, type GraphView } from './graph/views'
import { crossFade, lastUITheme } from './uiTheme'

type Resolved = 'light' | 'dark'
/** A saved choice, or '' to follow the operating system. */
type Mode = '' | Resolved

const media = window.matchMedia('(prefers-color-scheme: dark)')

/** Sets data-theme on the document root. A change cross-fades the whole window (crossFade); the
 * first paint switches at once. */
function applyTheme(theme: Resolved) {
  const root = document.documentElement
  if (root.dataset.theme === theme) return
  if (!root.dataset.theme) {
    root.dataset.theme = theme
    return
  }
  crossFade(() => (root.dataset.theme = theme))
}

/** Appearance: the colour theme, applied as data-theme on the document root, the graph's row
 * density, and which view of the graph shows. */
class ThemeState {
  mode = $state<Mode>('')
  density = $state<Density>('comfortable')
  /** The experimental views switched on in settings, and the one saved as showing ('' for the
   * rows). */
  experimental = $state<string[]>([])
  savedView = $state('')
  /** The view of the graph that shows: its rows at the saved density, unless an experimental
   * view is both chosen and switched on. */
  view: GraphView = $derived(currentView(this.density, this.savedView, this.experimental))
  system = $state<Resolved>(media.matches ? 'dark' : 'light')
  resolved: Resolved = $derived(this.mode || this.system)

  constructor() {
    // Set before the first render so the page never paints in the wrong theme: light or dark,
    // and the window's theme as it was at the last start (#1148).
    document.documentElement.dataset.theme = this.resolved
    const last = lastUITheme()
    if (last) document.documentElement.dataset.uiTheme = last
    media.addEventListener('change', (e) => (this.system = e.matches ? 'dark' : 'light'))
    $effect.root(() => {
      $effect(() => {
        applyTheme(this.resolved)
      })
    })
  }

  /** Loads the saved choices. Until they arrive, and if they can't be read, the OS picks the
   * theme and the graph uses the timeline. */
  async load() {
    try {
      const [mode, density, views] = await Promise.all([Theme(), GraphDensity(), GraphViews()])
      this.mode = mode as Mode
      this.density = density === 'compact' ? 'compact' : 'comfortable'
      this.experimental = views?.experimental ?? []
      this.savedView = views?.view ?? ''
    } catch {
      // Keep the defaults.
    }
  }

  /** Switches the graph between the timeline and compact rows, and saves the choice. From an
   * experimental view it goes to the rows as they aren't now, as the command's title says. */
  async toggleDensity() {
    await this.setView(this.density === 'compact' ? 'timeline' : 'compact')
  }

  /** Shows the graph as the given view and saves the choice. */
  async setView(view: GraphView) {
    const next = savedFor(view)
    const viewChanged = next.view !== this.savedView
    const densityChanged = !!next.density && next.density !== this.density
    this.savedView = next.view
    if (next.density) this.density = next.density
    if (viewChanged) await SetGraphView(next.view)
    if (densityChanged) await SetGraphDensity(this.density === 'compact' ? 'compact' : '')
  }

  /** Switches to the other theme and saves that as the choice. */
  async toggle() {
    this.mode = this.resolved === 'dark' ? 'light' : 'dark'
    await SetTheme(this.mode)
  }
}

export const theme = new ThemeState()
