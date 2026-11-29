import { Compartment, type Extension } from '@codemirror/state'
import { EditorView, ViewPlugin } from '@codemirror/view'
import { MADE_FAMILIES } from './codeFamilies'

// Code colours, apart from the window's theme (#1131). A family is one set of tokens on
// .code-ground in style.css, in a dark version and, where it was made with one, a light version.
// The ground picks between them: following the window, always dark or always light. Following
// is style.css alone (data-code-ground is left off), so code changes in the window's own fade.
// Ink's blocks are in style.css; the other families' (#1132) are made by scripts/code-themes.mjs,
// in codeThemes.css, with their names, swatches and credits in codeFamilies.ts.

/** A code colour family: its id ('' for Ink), its name, its versions' names (a light one where it
 * was made with one), and swatches of each version for its chip: the ground and four syntax colours.
 * Adjusted: some of its author's colours were made lighter or darker for contrast. Credit: whose
 * work it is, under what licence. */
export type CodeFamily = {
  id: string
  name: string
  versions: { dark: string; light?: string }
  swatch: { dark: Swatch; light?: Swatch }
  adjusted?: boolean
  credit?: { work: string; href: string; licence: string }
}
type Swatch = { ground: string; keyword: string; string: string; func: string; number: string }

export const CODE_FAMILIES: CodeFamily[] = [
  {
    id: '',
    name: 'Ink',
    versions: { dark: 'Ink Parchment', light: 'Ink Paper' },
    swatch: {
      dark: { ground: '#2a2220', keyword: '#f873a8', string: '#61a9be', func: '#bf91c3', number: '#d9a13f' },
      light: { ground: '#faf6ef', keyword: '#bd0057', string: '#1a5b6e', func: '#6b3a6e', number: '#845600' },
    },
  },
  ...MADE_FAMILIES,
]

export type CodeGround = '' | 'dark' | 'light'

export const familyOf = (id: string): CodeFamily => CODE_FAMILIES.find((f) => f.id === id) ?? CODE_FAMILIES[0]

/** The ground to set on the document root: '' to follow the window, as style.css does. A family
 * with no light version stays dark. */
export function groundAttribute(family: string, ground: CodeGround): CodeGround {
  return familyOf(family).versions.light ? ground : 'dark'
}

/** Sets the code colours on the document root. */
export function applyCodeColours(family: string, ground: CodeGround) {
  const root = document.documentElement
  const g = groundAttribute(family, ground)
  if (g) root.dataset.codeGround = g
  else delete root.dataset.codeGround
  if (family && family !== familyOf('').id) root.dataset.codeTheme = familyOf(family).id
  else delete root.dataset.codeTheme
}

/** Whether code is drawn on a dark ground now, as style.css decides: the ground chosen, or else
 * the window's theme. */
export function codeIsDark(): boolean {
  const d = document.documentElement.dataset
  return (d.codeGround || d.theme) !== 'light'
}

const darkness = new Compartment()

/** An editor told whether its ground is dark, for CodeMirror's own colours (special characters,
 * its defaults under ours), and told again when the window's theme or the code colours change. */
export function followCodeGround(): Extension {
  return [
    darkness.of(EditorView.darkTheme.of(codeIsDark())),
    ViewPlugin.define((view) => {
      const sync = () => {
        const dark = codeIsDark()
        if (view.state.facet(EditorView.darkTheme) !== dark) view.dispatch({ effects: darkness.reconfigure(EditorView.darkTheme.of(dark)) })
      }
      const watch = new MutationObserver(sync)
      watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-code-ground', 'data-code-theme'] })
      return { destroy: () => watch.disconnect() }
    }),
  ]
}
