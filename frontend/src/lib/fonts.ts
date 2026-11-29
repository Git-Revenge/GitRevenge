// #1118: the interface and code fonts. Each is the default font (""), the operating system's own
// ("system"), or a font named by hand. A named font leads the default one, so a computer without
// it shows the default font: checking for it only decides what Settings says. The interface can
// also have any font that comes with the app, by its name (#1147).

export type FontKind = 'ui' | 'code'

/** The default fonts' names, as Settings shows them. The interface's is the theme's font. */
export const BUNDLED_NAME: Record<FontKind, string> = { ui: 'Fraunces', code: 'JetBrains Mono' }

/**
 * The fonts that come with the app, offered for the interface under any theme (#1147): each by
 * the name Settings shows and saves, and its families as style.css and the graph's canvas name
 * them. style.css loads them all; a theme picks one as its own.
 */
export const BUNDLED_UI_FONTS: readonly { name: string; stack: string }[] = [
  { name: 'Fraunces', stack: '"Fraunces Variable", "Crimson Pro", Georgia, serif' },
  { name: 'Inter', stack: '"Inter Variable", system-ui, sans-serif' },
  { name: 'Atkinson Hyperlegible', stack: '"Atkinson Hyperlegible Next Variable", system-ui, sans-serif' },
  { name: 'JetBrains Mono', stack: '"JetBrains Mono Variable", ui-monospace, monospace' },
]

/** The bundled font a choice names, for the interface. */
export const bundledFont = (kind: FontKind, choice: string) => (kind === 'ui' ? BUNDLED_UI_FONTS.find((f) => f.name === choice) : undefined)

/** The choice for the operating system's own font. */
export const SYSTEM = 'system'

type Platform = 'windows' | 'mac' | 'linux'
function platform(): Platform {
  const p = typeof navigator === 'undefined' ? '' : navigator.platform
  return /^Win/.test(p) ? 'windows' : /Mac|iPhone|iPad/.test(p) ? 'mac' : 'linux'
}

/** Each system's fonts, first choice first, and the names Settings can give them. */
const SYSTEM_FONTS: Record<Platform, Record<FontKind, { stack: string; names: string[] }>> = {
  windows: {
    ui: { stack: '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif', names: ['Segoe UI'] },
    code: { stack: '"Cascadia Mono", Consolas, monospace', names: ['Cascadia Mono', 'Consolas'] },
  },
  mac: {
    // The system's own font has no name a page can ask for; -apple-system is it.
    ui: { stack: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif', names: [] },
    code: { stack: 'ui-monospace, "SF Mono", Menlo, monospace', names: ['SF Mono', 'Menlo'] },
  },
  linux: {
    ui: { stack: 'system-ui, Cantarell, Ubuntu, "Noto Sans", "DejaVu Sans", sans-serif', names: [] },
    code: { stack: '"DejaVu Sans Mono", "Noto Sans Mono", "Liberation Mono", "Ubuntu Mono", monospace', names: ['DejaVu Sans Mono', 'Noto Sans Mono', 'Liberation Mono', 'Ubuntu Mono'] },
  },
}

/** The macOS interface font's name: there's no asking for it, but it is always there. */
const MAC_UI = 'SF Pro'

/** Whether a choice is a font named by hand, not one that comes with the app. */
export const isNamed = (choice: string, kind: FontKind = 'code') => choice !== '' && choice !== SYSTEM && !bundledFont(kind, choice)

/** A name safe to quote in a style: what the backend accepts (#1118), checked again here. */
export const fontNameOK = (name: string) => /^[\p{L}\p{N}][\p{L}\p{N} ._'&+()-]{0,63}$/u.test(name)

/**
 * The families a choice puts before the bundled font, or '' for the bundled font alone. A name
 * that isn't safe to quote is left out, as if none were chosen.
 */
export function leading(kind: FontKind, choice: string): string {
  const bundled = bundledFont(kind, choice)
  if (bundled) return bundled.stack
  if (choice === SYSTEM) return SYSTEM_FONTS[platform()][kind].stack
  if (isNamed(choice) && fontNameOK(choice)) return `"${choice}"`
  return ''
}

// What a sample measures in the generic families, to tell a font from its fallback.
const SAMPLE = 'mmmmmmmmmmlli1WQ@#Ågjÿŋ'
const BASES = ['monospace', 'serif', 'sans-serif']
let ctx: CanvasRenderingContext2D | null = null
function width(family: string): number {
  ctx ??= document.createElement('canvas').getContext('2d')
  if (!ctx) return 0
  ctx.font = `72px ${family}`
  return ctx.measureText(SAMPLE).width
}

/**
 * Whether this computer has a font: a sample drawn in it and in a fallback measures differently
 * from the fallback alone, for one of three fallbacks. A font the page defines is loaded first.
 */
export async function installed(name: string): Promise<boolean> {
  if (!fontNameOK(name)) return false
  try {
    await document.fonts?.load(`16px "${name}"`, SAMPLE)
  } catch {
    // Not a font the page defines; measure what the system has.
  }
  return BASES.some((base) => width(`"${name}", ${base}`) !== width(base))
}

/** The name of the system's font for a kind, as Settings shows it, or '' when it can't be told. */
export async function systemName(kind: FontKind): Promise<string> {
  const p = platform()
  if (p === 'mac' && kind === 'ui') return MAC_UI
  for (const name of SYSTEM_FONTS[p][kind].names) if (await installed(name)) return name
  return ''
}
