import { Preferences, SetPreference } from '../../bindings/github.com/git-revenge/gitrevenge/internal/app/app.js'
import { CODE_SIZE, codeSizeChanged } from './codeSize'
import { leading } from './fonts'
import { applyCodeColours, type CodeGround } from './codeTheme'
import { applyUITheme, codeFamilyFor } from './uiTheme'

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
  /** The window's theme (#1148): '' for Ink, or a theme in UI_THEMES. */
  uiTheme = $state('')
  /** The interface and code fonts (#1118): '' for the default one (the theme's, for the
   * interface), 'system', or a font's name. */
  uiFont = $state('')
  codeFont = $state('')
  /** The code colours (#1131): a family ('ink' for Ink, '' for the theme's own, #1148), and its
   * ground: '' to follow the window. */
  codeTheme = $state('')
  codeGround = $state<CodeGround>('')
  cloneDir = $state('')
  /** The command that opens a file in the user's editor, or '' while none is named (#1236). */
  editorCommand = $state('')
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
  /** The graph marks commits that say an AI tool helped (#1370). */
  helpMarks = $state(true)

  /** Loads the saved settings and applies the zoom. Until then, and if they can't be read,
   * the defaults stand. */
  async load() {
    try {
      const p = await Preferences()
      this.zoom = p.zoom
      this.textSize = p.textSize || 100
      this.codeSize = p.codeSize || CODE_SIZE.default
      this.uiTheme = p.uiTheme ?? ''
      this.uiFont = p.uiFont ?? ''
      this.codeFont = p.codeFont ?? ''
      this.codeTheme = p.codeTheme ?? ''
      this.codeGround = (p.codeGround ?? '') as CodeGround
      this.cloneDir = p.cloneDir
      this.editorCommand = p.editorCommand ?? ''
      this.forgeColors = p.forgeColors
      this.diffRibbon = p.diffRibbon
      this.diffAlgorithm = p.diffAlgorithm
      this.diffMoves = p.diffMoves
      this.diffCode = p.diffCode
      this.diffHideFormatting = p.diffHideFormatting
      this.helpMarks = p.helpMarks ?? true
    } catch {
      // Keep the defaults.
    }
    this.apply()
  }

  /** Scales the whole interface. The UI is sized in pixels, so a root font size wouldn't.
   * --zoom lets --vh and --vw undo the zoom on viewport units (#1106). --ui-scale is the
   * interface text size, which every font size in the app's own words is multiplied by (#1116);
   * --code-scale is the code text size over its default, for file contents (#1117). A chosen font
   * leads the bundled one in --font-ui or --font-code, which a missing one falls back to (#1118).
   * The window's theme and the code colours are set on the root, for style.css to draw (#1131,
   * #1148). */
  apply() {
    const root = document.documentElement.style
    applyUITheme(this.uiTheme)
    root.zoom = this.zoom === 100 ? '' : `${this.zoom}%`
    if (this.zoom === 100) root.removeProperty('--zoom')
    else root.setProperty('--zoom', String(this.zoom / 100))
    if (this.textSize === 100) root.removeProperty('--ui-scale')
    else root.setProperty('--ui-scale', String(this.textSize / 100))
    if (this.codeSize === CODE_SIZE.default) root.removeProperty('--code-scale')
    else root.setProperty('--code-scale', String(this.codeSize / CODE_SIZE.default))
    for (const [token, kind, choice, bundled] of [
      ['--font-ui', 'ui', this.uiFont, 'var(--font-theme)'],
      ['--font-code', 'code', this.codeFont, 'var(--font-mono)'],
    ] as const) {
      const lead = leading(kind, choice)
      if (lead) root.setProperty(token, `${lead}, ${bundled}`)
      else root.removeProperty(token)
    }
    applyCodeColours(codeFamilyFor(this.codeTheme, this.uiTheme), this.codeGround)
    if (this.codeSize !== this.appliedCode) {
      this.appliedCode = this.codeSize
      codeSizeChanged()
    }
  }

  /** Shows or hides the graph's help marks from outside Settings: the note on the graph has
   * Hide these marks (#1370). Settings reads the saved value when it opens. */
  async setHelpMarks(on: boolean) {
    const was = this.helpMarks
    this.helpMarks = on
    try {
      const p = await Preferences()
      p.helpMarks = on
      await SetPreference(p, 'helpMarks')
    } catch (e) {
      this.helpMarks = was
      throw e
    }
  }

  /** The interface text size as a multiplier, for what draws its own text (the graph). */
  get textScale() {
    return this.textSize / 100
  }
}

export const prefs = new Prefs()
