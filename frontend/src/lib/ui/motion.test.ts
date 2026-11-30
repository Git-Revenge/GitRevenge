import { afterEach, describe, expect, it, vi } from 'vitest'
import { DUR, STAGGER_MAX, STAGGER_STEP, cubicBezier, easeExit, easeInk, fadeUp, inkIn, inkOut, menuOut, reveal, rowLand, scrim, stagger } from './motion'

const node = {} as Element

function reduce(on: boolean) {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: on }) })
}

afterEach(() => vi.unstubAllGlobals())

describe('cubicBezier', () => {
  it('pins the ends', () => {
    for (const ease of [easeInk, easeExit]) {
      expect(ease(0)).toBe(0)
      expect(ease(1)).toBe(1)
      expect(ease(-1)).toBe(0)
      expect(ease(2)).toBe(1)
    }
  })

  it('is linear for the linear curve', () => {
    const linear = cubicBezier(0.25, 0.25, 0.75, 0.75)
    for (const t of [0.1, 0.33, 0.5, 0.9]) expect(linear(t)).toBeCloseTo(t, 5)
  })

  it('never runs backwards', () => {
    for (const ease of [easeInk, easeExit]) {
      let last = 0
      for (let i = 1; i <= 100; i++) {
        const v = ease(i / 100)
        expect(v).toBeGreaterThanOrEqual(last - 1e-9)
        last = v
      }
    }
  })

  it('front-loads --ease-ink and keeps --ease-exit symmetric', () => {
    expect(easeInk(0.25)).toBeGreaterThan(0.5)
    expect(easeExit(0.5)).toBeCloseTo(0.5, 5)
  })
})

describe('stagger', () => {
  it('steps 40ms and stops after six rows', () => {
    expect(stagger(0)).toBe(0)
    expect(stagger(1)).toBe(STAGGER_STEP)
    expect(stagger(STAGGER_MAX - 1)).toBe((STAGGER_MAX - 1) * STAGGER_STEP)
    expect(stagger(50)).toBe((STAGGER_MAX - 1) * STAGGER_STEP)
    expect(stagger(-3)).toBe(0)
  })
})

describe('transitions', () => {
  it('use the tokens', () => {
    reduce(false)
    expect(inkIn(node).duration).toBe(DUR.enter)
    expect(inkOut(node).duration).toBe(DUR.base)
    expect(fadeUp(node, { delay: 80 })).toMatchObject({
      duration: DUR.move,
      delay: 80,
    })
  })

  it('collapse to nothing under reduced motion', () => {
    reduce(true)
    for (const t of [inkIn(node, { delay: 120 }), inkOut(node), fadeUp(node, { delay: 80 }), rowLand(node)]) {
      expect(t.duration).toBe(0)
      expect(t.delay ?? 0).toBe(0)
    }
  })

  it('finish settled', () => {
    reduce(false)
    expect(inkIn(node).css?.(1, 0)).toBe('opacity: 1; filter: blur(0px); transform: translateY(0px)')
    expect(rowLand(node).css?.(1, 0)).toContain('var(--selected) 0%')
  })
})

describe('exits and reveals', () => {
  const box = { height: '40px', paddingTop: '8px', paddingBottom: '4px' }

  it('leave faster than they arrive and stop taking clicks', () => {
    reduce(false)
    vi.stubGlobal('getComputedStyle', () => box)
    expect(scrim(node).duration).toBe(DUR.base)
    expect(scrim(node, { out: true }).duration).toBeLessThan(DUR.base)
    expect(menuOut(node).duration).toBe(DUR.quick)
    expect(reveal(node, { out: true }).duration).toBeLessThan(reveal(node).duration ?? 0)
    for (const t of [inkOut(node), menuOut(node), scrim(node, { out: true }), reveal(node, { out: true })]) {
      expect(t.css?.(0.5, 0.5)).toContain('pointer-events: none')
    }
    expect(scrim(node).css?.(0.5, 0.5)).not.toContain('pointer-events')
  })

  it('reveal grows height and padding from nothing', () => {
    reduce(false)
    vi.stubGlobal('getComputedStyle', () => box)
    expect(reveal(node).css?.(0, 1)).toContain('height: 0px; padding-top: 0px; padding-bottom: 0px')
    expect(reveal(node).css?.(1, 0)).toContain('height: 40px; padding-top: 8px; padding-bottom: 4px')
  })

  it('collapse to nothing under reduced motion', () => {
    reduce(true)
    vi.stubGlobal('getComputedStyle', () => box)
    for (const t of [scrim(node), menuOut(node), reveal(node), reveal(node, { out: true })]) expect(t.duration).toBe(0)
  })
})

describe('reducedMotion', () => {
  it('asks the system once, and follows it from then on', async () => {
    const { reducedMotion } = await import('./motion')
    const query = { matches: false }
    const matchMedia = vi.fn(() => query)
    vi.stubGlobal('window', { matchMedia })
    expect(reducedMotion()).toBe(false)
    // The graph asks for every row of every frame: the answer is read, not asked for again.
    for (let i = 0; i < 50; i++) reducedMotion()
    expect(matchMedia).toHaveBeenCalledTimes(1)
    // The setting changed while the app was open.
    query.matches = true
    expect(reducedMotion()).toBe(true)
  })

  // #1150: High Contrast moves as little as reduced motion asks, whatever the system says.
  it('is true under High Contrast', async () => {
    const { reducedMotion } = await import('./motion')
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
    const dataset: Record<string, string> = {}
    vi.stubGlobal('document', { documentElement: { dataset } })
    expect(reducedMotion()).toBe(false)
    dataset.uiTheme = 'contrast'
    expect(reducedMotion()).toBe(true)
    dataset.uiTheme = 'corporate'
    expect(reducedMotion()).toBe(false)
  })

  // #1163: data-less-motion on the root follows the system's setting and the theme.
  it('keeps data-less-motion on the root for the system and for High Contrast', async () => {
    const { watchLessMotion } = await import('./motion')
    const query = { matches: false, addEventListener: vi.fn() }
    vi.stubGlobal('window', { matchMedia: () => query })
    const dataset: Record<string, string> = {}
    vi.stubGlobal('document', { documentElement: { dataset } })
    let observed: () => void = () => {}
    vi.stubGlobal(
      'MutationObserver',
      class {
        constructor(cb: () => void) {
          observed = cb
        }
        observe() {}
      },
    )
    watchLessMotion()
    expect('lessMotion' in dataset).toBe(false)
    dataset.uiTheme = 'contrast'
    observed()
    expect(dataset.lessMotion).toBe('')
    delete dataset.uiTheme
    observed()
    expect('lessMotion' in dataset).toBe(false)
    // The system's setting changes while the app is open.
    query.matches = true
    const onChange = query.addEventListener.mock.calls[0][1] as () => void
    onChange()
    expect(dataset.lessMotion).toBe('')
  })

  it('is false where there is no window to ask', async () => {
    const { reducedMotion } = await import('./motion')
    vi.stubGlobal('window', undefined)
    expect(reducedMotion()).toBe(false)
  })
})
