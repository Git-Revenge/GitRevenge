import { expect, test } from '@playwright/test'
import { open } from './support'

// A document's Mermaid diagram is drawn with its labels. Mermaid sanitises every label with
// DOMPurify before drawing, so an update to either could leave a diagram blank or unlabelled
// without anything else failing: this would.
const readme = ['# Tides', '', '```mermaid', 'flowchart LR', '  tides[Tides] --> open{Open}', '  open -->|yes| harbour[Harbour]', '```'].join('\n')

test('a Mermaid diagram is drawn, labels and all', async ({ page }) => {
  await open(page, 'markdownPreview', { responses: { File: { path: 'README.md', text: readme } } })
  const diagram = page.getByRole('img', { name: 'Mermaid diagram' })
  // Mermaid loads on first use, which takes a moment.
  await expect(diagram).toBeVisible({ timeout: 30000 })
  await expect(page.getByRole('alert')).toHaveCount(0)
  // An SVG that doesn't parse fails to decode, and one that does has a size.
  const drawn = await diagram.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    return { width: img.naturalWidth, src: img.getAttribute('src') ?? '' }
  })
  expect(drawn.width).toBeGreaterThan(0)
  // Each label is the text of an SVG <tspan>, read here as text, not markup.
  const svg = decodeURIComponent(drawn.src.slice(drawn.src.indexOf(',') + 1))
  for (const label of ['Tides', 'Open', 'yes', 'Harbour']) expect(svg).toContain(`>${label}<`)
})
