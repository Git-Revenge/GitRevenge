import { Preferences } from '../../wailsjs/go/app/App.js'
import { CODE_SIZE, codeSizeChanged } from './codeSize'

/** Settings that act outside the settings panel: the interface zoom, the clone folder,
 * whether forge marks wear their brands' colours, and how diffs are drawn. */
class Prefs {
  zoom = $state(100)
  /** The interface text size, as a percentage: 100, 112 or 125 (#1116). The graph grows with it. */
  textSize = $state(100)
  /** The code text size in pixels, 12 to 20 (#1117): file contents in diffs, blame and editors. */
  codeSize = $state(CODE_SIZE.default)
  /** The code size last applied, so open editors are told only when it changes. */
  private appliedCode = CODE_SIZE.default
  cloneDir = $state('')
  forgeColors = $state(false)
  /** The split view joins its sides with the ribbon rather than padding them. */
  diffRibbon = $state(true)
  /** The line diff chosen, or '' for git's; the open diff compares again when it changes. */
  diffAlgorithm = $state('')
  /** Moved lines show as moves; the open diff compares again when it changes. */
  diffMoves = $state(true)
  /** Diffs read code in the languages the app knows; off compares lines, as git does. */
  diffCode = $state(true)
  /** Diffs start with formatting-only changes hidden, except where they stage. */
  diffHideFormatting = $state(false)

  /** Loads the saved settings and applies the zoom. Until then, and if they can't be read,
   * the defaults stand. */
  async load() {
    try {
      const p = await Preferences()
      this.zoom = p.zoom
      this.textSize = p.textSize || 100
      this.codeSize = p.codeSize || CODE_SIZE.default
      this.cloneDir = p.cloneDir
      this.forgeColors = p.forgeColors
      this.diffRibbon = p.diffRibbon
      this.diffAlgorithm = p.diffAlgorithm
      this.diffMoves = p.diffMoves
      this.diffCode = p.diffCode
      this.diffHideFormatting = p.diffHideFormatting
    } catch {
      // Keep the defaults.
    }
    this.apply()
  }

  /** Scales the whole interface. The UI is sized in pixels, so a root font size wouldn't.
   * --zoom lets --vh and --vw undo the zoom on viewport units (#1106). --ui-scale is the
   * interface text size, which every font size in the app's own words is multiplied by (#1116);
   * --code-scale is the code text size over its default, for file contents (#1117). */
  apply() {
    const root = document.documentElement.style
    root.zoom = this.zoom === 100 ? '' : `${this.zoom}%`
    if (this.zoom === 100) root.removeProperty('--zoom')
    else root.setProperty('--zoom', String(this.zoom / 100))
    if (this.textSize === 100) root.removeProperty('--ui-scale')
    else root.setProperty('--ui-scale', String(this.textSize / 100))
    if (this.codeSize === CODE_SIZE.default) root.removeProperty('--code-scale')
    else root.setProperty('--code-scale', String(this.codeSize / CODE_SIZE.default))
    if (this.codeSize !== this.appliedCode) {
      this.appliedCode = this.codeSize
      codeSizeChanged()
    }
  }

  /** The interface text size as a multiplier, for what draws its own text (the graph). */
  get textScale() {
    return this.textSize / 100
  }
}

export const prefs = new Prefs()
