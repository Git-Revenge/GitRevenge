import { describe, expect, it } from 'vitest'
import { asJson, boxesAbove, boxesAt, changesBetween, deepest, diagramText, drawingSummary, indexPath, keyPath, markStatements, matching, MAX_ROWS, OPEN_BOXES, openingLevel, openingScale, MIN_OPEN_SCALE, pruned, rowsAt, rowsDrawn, shapeOf, sizeOf } from './diagram'
import { parseStructured } from './structured'

const pkg = {
  name: 'tidewater',
  version: '1.9.0',
  scripts: { dev: 'vite', build: 'vite build' },
  dependencies: { luxon: '^3.5.0' },
  files: ['dist', { glob: 'src/**' }],
  empty: {},
}

describe('the text Mermaid gets', () => {
  it('is JSON under a json header, left to right, for every format', () => {
    for (const [path, text] of [
      ['a.json', '{"a": [1, true, null], "b": {"c": "d"}}'],
      ['a.yaml', 'a: [1, true, null]\nb:\n  c: d\n'],
      ['a.toml', 'a = [1, true]\n[b]\nc = "d"\n'],
    ]) {
      const parsed = parseStructured(path, text)
      if (!parsed.ok) throw new Error(parsed.error)
      const code = diagramText(parsed.value)
      expect(code.startsWith('json\ndirection LR\n\n'), path).toBe(true)
      expect(JSON.parse(code.slice(code.indexOf('\n\n') + 2)), path).toEqual(parsed.value)
    }
  })

  it('draws what Mermaid’s yaml diagram refuses: tags, ? keys and several documents', () => {
    const parsed = parseStructured('a.yaml', 'a: !!str 12\n? b\n: 2\n---\nc: 3\n')
    expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(JSON.parse(asJson(parsed.value))).toEqual([{ a: '12', b: 2 }, { c: 3 }])
  })

  it('writes big integers and dates as strict JSON, and an empty file as null', () => {
    expect(asJson({ small: 12n, big: 2n ** 64n })).toBe('{"small":12,"big":"18446744073709551616"}')
    expect(asJson({ at: new Date(Date.UTC(2026, 11, 21)) })).toBe('{"at":"2026-12-21T00:00:00.000Z"}')
    expect(asJson(undefined)).toBe('null')
    expect(asJson('just text')).toBe('"just text"')
  })
})

describe('boxes and levels', () => {
  const shape = shapeOf(pkg)

  it('counts the boxes and rows at each depth, leaving out empty ones', () => {
    // The top box; scripts, dependencies and files; the object inside files.
    expect(shape).toEqual({ boxes: [1, 3, 1], rows: [6, 5, 1] })
    expect(deepest(shape)).toBe(2)
    expect(boxesAt(shape, null)).toBe(5)
    expect(boxesAt(shape, 0)).toBe(1)
    expect(rowsAt(shape, 1)).toBe(11)
    expect(rowsAt(shape, null)).toBe(12)
  })

  it('opens a small file whole', () => {
    expect(openingLevel(shape)).toBeNull()
    expect(openingLevel(shapeOf('text'))).toBeNull()
  })

  it('opens a big file at the deepest level that keeps to the box budget', () => {
    // 1 top box, 30 boxes below it, 30 × 3 below those.
    const big = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`p${i}`, { a: { x: 1 }, b: { x: 2 }, c: { x: 3 } }]))
    const s = shapeOf(big)
    expect(s.boxes).toEqual([1, 30, 90])
    expect(openingLevel(s)).toBe(1)
    expect(boxesAt(s, 1)).toBeLessThanOrEqual(OPEN_BOXES)
  })

  it('opens at a shallower level when a deeper one has too many rows', () => {
    const wide = { a: Object.fromEntries(Array.from({ length: MAX_ROWS + 10 }, (_, i) => [`k${i}`, i])) }
    expect(openingLevel(shapeOf(wide))).toBe(0)
  })

  it('says when even the top box has too many rows', () => {
    const huge = Object.fromEntries(Array.from({ length: MAX_ROWS + 1 }, (_, i) => [`k${i}`, i]))
    expect(openingLevel(shapeOf(huge))).toBe(-1)
  })
})

describe('pruning', () => {
  it('keeps a folded box’s keys, each holding null, and drops what lies below', () => {
    expect(pruned(pkg, 0)).toEqual({
      name: 'tidewater',
      version: '1.9.0',
      scripts: { dev: null, build: null },
      dependencies: { luxon: null },
      files: [null, null],
      empty: {},
    })
    expect(pruned(pkg, 1)).toEqual({ ...pkg, files: ['dist', { glob: null }] })
    expect(pruned(pkg, null)).toBe(pkg)
  })
})

describe('the bar', () => {
  it('says how much is drawn', () => {
    const shape = shapeOf(pkg)
    expect(drawingSummary(shape, null)).toBe('5 boxes · 12 rows')
    expect(drawingSummary(shape, 0)).toBe('1 of 5 boxes · 6 rows')
    expect(drawingSummary(shapeOf({ a: 1 }), null)).toBe('1 box · 1 row')
  })
})

describe('sizeOf', () => {
  it('reads the size Mermaid writes on the drawing', () => {
    expect(sizeOf('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 137 49" width="137" height="49.5" role="img"><g width="3"></g></svg>')).toEqual({ width: 137, height: 49.5 })
    expect(sizeOf('<svg width="100%">')).toEqual({ width: 0, height: 0 })
  })
})

describe('paths, as Mermaid writes them', () => {
  it('writes identifiers bare, other keys quoted, and items by index', () => {
    expect(keyPath('$', 'name')).toBe('name')
    expect(keyPath('scripts', 'dev')).toBe('scripts.dev')
    expect(keyPath('$', 'node_modules/mermaid')).toBe('["node_modules/mermaid"]')
    expect(keyPath('packages', 'a "b"')).toBe('packages["a \\"b\\""]')
    expect(keyPath('$', '$')).toBe('["$"]')
    expect(indexPath('files', 1)).toBe('files[1]')
    expect(indexPath('$', 0)).toBe('$[0]')
  })
})

describe('search', () => {
  it('finds keys and values, case ignored, with the boxes above each', () => {
    expect(matching(pkg, 'VITE')).toEqual([
      { path: 'scripts.dev', boxes: ['scripts'] },
      { path: 'scripts.build', boxes: ['scripts'] },
    ])
    expect(matching(pkg, 'glob')).toEqual([{ path: 'files[1].glob', boxes: ['files', 'files[1]'] }])
    expect(matching(pkg, 'files')).toEqual([{ path: 'files', boxes: [] }])
    expect(matching(pkg, '  ')).toEqual([])
  })
})

describe('changes', () => {
  const before = { name: 'tidewater', version: '1.8.0', scripts: { dev: 'vite', test: 'vitest' }, files: ['dist'], gone: { a: 1 }, kind: [1] }
  const after = { version: '1.9.0', name: 'tidewater', scripts: { dev: 'vite', build: 'vite build' }, files: ['dist', 'src'], kind: 'one' }

  it('finds what changed and was added, whatever the key order, and counts what went', () => {
    const c = changesBetween(before, after)
    expect(c.changed).toEqual([
      { path: 'version', boxes: [] },
      { path: 'kind', boxes: [] },
    ])
    expect(c.added).toEqual([
      { path: 'scripts.build', boxes: ['scripts'] },
      { path: 'files[1]', boxes: ['files'] },
    ])
    // scripts.test and gone, each once.
    expect(c.removed).toBe(2)
  })

  it('finds nothing between equal data', () => {
    expect(changesBetween(pkg, structuredClone(pkg))).toEqual({ changed: [], added: [], removed: 0 })
    expect(changesBetween(1, '1').changed).toEqual([{ path: '$', boxes: [] }])
  })
})

const PAINT = { changed: { fill: '#f8dbe7', stroke: '#cb0162' }, match: { fill: '#d3e7ec', stroke: '#1a5b6e' } }

describe('painting', () => {
  it('keeps boxes open, paints changes, then matches over them', () => {
    const open = boxesAbove([{ path: 'files[1].glob', boxes: ['files', 'files[1]'] }])
    expect([...open]).toEqual(['files', 'files[1]'])
    const lines = markStatements([{ path: 'version', boxes: [] }], [{ path: '["a b"]', boxes: [] }], open, PAINT)
    expect(lines).toEqual([
      'files@{ view: expanded }',
      'files[1]@{ view: expanded }',
      'classDef changed fill:#f8dbe7,stroke:#cb0162',
      'class version changed',
      'classDef match fill:#d3e7ec,stroke:#1a5b6e',
      'class ["a b"] match',
    ])
    expect(markStatements([], [], new Set(), PAINT)).toEqual([])
    expect(diagramText({ a: 1 }, ['class a x'])).toBe('json\ndirection LR\n\n{"a":1}\n\nclass a x')
  })

  it('keeps an open box whole when pruning, and counts its rows', () => {
    const open = new Set(['files'])
    expect(pruned(pkg, 0, open)).toEqual({ ...(pruned(pkg, 0) as object), files: ['dist', { glob: null }] })
    expect(rowsDrawn(pkg, 0, new Set())).toBe(6)
    expect(rowsDrawn(pkg, 0, open)).toBe(8)
    expect(rowsDrawn(pkg, null, new Set())).toBe(12)
  })
})

describe('opening scale', () => {
  it('fits when the text stays readable, and stops at the smallest readable size', () => {
    expect(openingScale(1)).toBe(1)
    expect(openingScale(0.75)).toBe(0.75)
    expect(openingScale(MIN_OPEN_SCALE)).toBe(MIN_OPEN_SCALE)
    expect(openingScale(0.1)).toBe(MIN_OPEN_SCALE)
  })
})
