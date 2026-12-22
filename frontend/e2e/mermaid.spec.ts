import { expect, test, type Locator, type Page } from '@playwright/test'
import { open } from './support'

// A document's Mermaid diagrams, drawn by Mermaid itself and shown as images. An update to
// Mermaid could leave a diagram blank, unlabelled, or holding something an image shouldn't,
// without anything else failing: these would. They read the SVG as text: an image's own
// document can't be reached from the page.

/** A Markdown document holding each diagram in a mermaid block. */
const doc = (...diagrams: string[]) => ['# Tides', '', ...diagrams.flatMap((d) => ['```mermaid', d, '```', ''])].join('\n')

async function show(page: Page, ...diagrams: string[]): Promise<Locator> {
  await open(page, 'markdownPreview', { responses: { File: { path: 'README.md', text: doc(...diagrams) } } })
  return page.getByRole('img', { name: 'Mermaid diagram' })
}

/** The SVG behind a drawn diagram. An SVG that doesn't parse fails to decode, and one that does
 * has a size. */
async function svgOf(diagram: Locator): Promise<string> {
  const drawn = await diagram.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    return { width: img.naturalWidth, src: img.getAttribute('src') ?? '' }
  })
  expect(drawn.width).toBeGreaterThan(0)
  return decodeURIComponent(drawn.src.slice(drawn.src.indexOf(',') + 1))
}

test('a Mermaid diagram is drawn, labels and all', async ({ page }) => {
  const diagram = await show(page, ['flowchart LR', '  tides[Tides] --> open{Open}', '  open -->|yes| harbour[Harbour]'].join('\n'))
  // Mermaid loads on first use, which takes a moment.
  await expect(diagram).toBeVisible({ timeout: 30000 })
  await expect(page.getByRole('alert')).toHaveCount(0)
  // Each label is the text of an SVG <tspan>, read here as text, not markup.
  const svg = await svgOf(diagram)
  for (const label of ['Tides', 'Open', 'yes', 'Harbour']) expect(svg).toContain(`>${label}<`)
})

test('a diagram with links is drawn, without their addresses', async ({ page }) => {
  // A link on a node once made the SVG one an image can't read, and the diagram a broken
  // picture (#1362). No link can be followed from an image, so none is written.
  const diagram = await show(page, ['flowchart LR', `  tides["See <a href='https://example.com/tides'>the table</a>"] --> harbour[Harbour]`, '  click harbour "https://example.com/harbour" "The harbour"'].join('\n'))
  await expect(diagram).toBeVisible({ timeout: 30000 })
  const svg = await svgOf(diagram)
  expect(svg).not.toContain('href')
  expect(svg).not.toContain('example.com')
  for (const label of ['the table', 'Harbour']) expect(svg).toContain(label)
})

test('markup in a label is drawn as the text it is', async ({ page }) => {
  let dialogs = 0
  page.on('dialog', (d) => {
    dialogs++
    void d.dismiss()
  })
  const hostile = [
    'flowchart LR',
    `  a["<img src=x onerror=alert(1)> <script>alert(1)</script> text"] --> b["<a href='javascript:alert(1)'>js</a> <iframe src='https://example.com'></iframe>"]`,
    '  b --> c["<svg onload=alert(1)><foreignObject><body onload=alert(1)>x</body></foreignObject></svg>"]',
    '  click a call alert()',
    '  click c href "javascript:alert(1)"',
  ].join('\n')
  const diagram = await show(page, hostile)
  await expect(diagram).toBeVisible({ timeout: 30000 })
  const svg = await svgOf(diagram)
  // The words are there, as text.
  expect(svg).toContain('&lt;script&gt;')
  // No element that runs, loads or frames anything, and no handler on any element.
  for (const tag of ['<script', '<iframe', '<foreignobject', '<image', '<img', '<a ', '<a>']) expect(svg.toLowerCase()).not.toContain(tag)
  expect(svg).not.toMatch(/<[a-zA-Z][^<>]*\son[a-z]+\s*=/)
  expect(svg.toLowerCase()).not.toContain('javascript:')
  expect(dialogs).toBe(0)
})

test('the colours of a drawing are plain ones, in light and in dark', async ({ page }) => {
  // Mermaid's own way of writing colours needs CSS that the oldest web views the app runs in
  // don't have: see MermaidDiagram.svelte.
  const diagram = await show(page, ['flowchart LR', '  tides[Tides] --> harbour[Harbour]'].join('\n'), ['pie title Catch', '  "Cod" : 42', '  "Hake" : 31'].join('\n'))
  await expect(diagram).toHaveCount(2, { timeout: 30000 })
  const light = [await svgOf(diagram.nth(0)), await svgOf(diagram.nth(1))]
  for (const svg of light) expect(svg).not.toMatch(/var\(|color-mix\(|\(from\s/)

  // The other theme draws them again, as different pictures.
  const before = await diagram.nth(0).getAttribute('src')
  // As the app's theme sets it (theme.svelte.ts); a drawing takes its colours from the tokens.
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
  await expect(diagram).toHaveCount(2, { timeout: 30000 })
  await expect(diagram.nth(0)).not.toHaveAttribute('src', before ?? '')
  const dark = [await svgOf(diagram.nth(0)), await svgOf(diagram.nth(1))]
  for (const svg of dark) expect(svg).not.toMatch(/var\(|color-mix\(|\(from\s/)
  expect(dark[0]).not.toBe(light[0])
})

test("a diagram that can't be drawn says why in a line, over its source", async ({ page }) => {
  const broken = ['flowchart LR', '    tides[unclosed --> harbour'].join('\n')
  await open(page, 'markdownPreview', { responses: { File: { path: 'README.md', text: doc(broken) } } })
  const alert = page.getByRole('alert')
  await expect(alert).toBeVisible({ timeout: 30000 })
  // Mermaid's summary and the line, not its code frame of several lines.
  await expect(alert).toHaveText("Couldn't draw this diagram: Unclosed node label: the `[` has no closing `]`. Add `]` to close it. (line 2)")
  await expect(page.locator('figure.mermaid pre')).toHaveText(broken)
  await expect(page.getByRole('img', { name: 'Mermaid diagram' })).toHaveCount(0)
})

test('the common kinds of diagram are all drawn', async ({ page }) => {
  const kinds = [
    ['sequenceDiagram', '  participant App', '  participant Git', '  App->>Git: fetch', '  Git-->>App: refs'],
    ['classDiagram', '  class Boat {', '    +String name', '    +sail()', '  }', '  Boat <|-- Trawler'],
    ['stateDiagram-v2', '  [*] --> Moored', '  Moored --> AtSea: cast off', '  AtSea --> [*]'],
    ['erDiagram', '  HARBOUR ||--o{ BOAT : shelters', '  BOAT {', '    string name PK', '  }'],
    ['gantt', '  dateFormat YYYY-MM-DD', '  section Season', '  Refit :a1, 2026-01-05, 10d', '  Sea trials :after a1, 4d'],
    ['pie title Catch', '  "Cod" : 42', '  "Hake" : 31'],
    ['gitGraph', '  commit id: "keel"', '  branch refit', '  commit id: "mast"', '  checkout main', '  merge refit'],
    ['mindmap', '  root((Harbour))', '    Boats', '      Trawlers', '    Tides'],
    ['timeline', '  title Season', '  Spring : Refit', '  Summer : Fishing'],
  ]
  const diagram = await show(page, ...kinds.map((lines) => lines.join('\n')))
  await expect(diagram).toHaveCount(kinds.length, { timeout: 30000 })
  await expect(page.getByRole('alert')).toHaveCount(0)
  for (let i = 0; i < kinds.length; i++) await svgOf(diagram.nth(i))
})
