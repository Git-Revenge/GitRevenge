// Reading colour tokens out of a stylesheet, for the contrast tests (#1129, #1145).

/** The custom properties the blocks with exactly this selector set, with their values. */
export function values(css: string, selector: string): Record<string, string> {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const plain = (s: string) => s.replace(/\s+/g, ' ').trim()
  const out: Record<string, string> = {}
  for (const m of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (plain(m[1]) !== plain(selector)) continue
    for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[d[1]] = d[2].trim()
  }
  return out
}

/** WCAG contrast between two #rrggbb colours. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
