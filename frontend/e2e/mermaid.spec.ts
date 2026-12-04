import { expect, test } from '@playwright/test'
import { open } from './support'

// A document's Mermaid diagram is drawn with its labels. Mermaid sanitises every label with
// DOMPurify before drawing, so an update to either can leave a diagram blank or unlabelled
// without anything else failing: this would.
const readme = ['# Tides', '', '```mermaid', 'flowchart LR', '  tides[Tides] --> open{Open}', '  open -->|yes| harbour[Harbour]', '```'].join('\n')

test('a Mermaid diagram is drawn, labels and all', async ({ page }) => {
  await open(page, 'markdownPreview', { responses: { File: { path: 'README.md', text: readme } } })
  const diagram = page.getByRole('img', { name: 'Mermaid diagram' })
  // Mermaid loads on first use, which takes a moment.
  await expect(diagram).toBeVisible({ timeout: 30000 })
  await expect(page.getByRole('alert')).toHaveCount(0)
  const drawn = await diagram.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const svg = decodeURIComponent(img.src.slice(img.src.indexOf(',') + 1))
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
    return {
      width: img.naturalWidth,
      broken: doc.querySelector('parsererror') !== null,
      labels: [...doc.querySelectorAll('text')].map((t) => t.textContent?.trim()).filter(Boolean),
    }
  })
  expect(drawn.broken).toBe(false)
  expect(drawn.width).toBeGreaterThan(0)
  expect(drawn.labels).toEqual(expect.arrayContaining(['Tides', 'Open', 'yes', 'Harbour']))
})
