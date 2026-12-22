import { describe, expect, it } from 'vitest'
import { compare } from './changes'
import { asJson, boxesAbove, boxesAt, deepest, diagramText, drawingSummary, folding, indexPath, keyPath, markStatements, matching, MAX_ROWS, OPEN_BOXES, openingLevel, openingScale, MIN_OPEN_SCALE, rowsAt, rowsDrawn, shapeOf, sizeOf } from './diagram'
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

describe('folding', () => {
  it('keeps a folded box’s keys, each holding null, drops what lies below, and names the box', () => {
    expect(folding(pkg, 0).value).toEqual({
      name: 'tidewater',
      version: '1.9.0',
      scripts: { dev: null, build: null },
      dependencies: { luxon: null },
      files: [null, null],
      empty: {},
    })
    expect(folding(pkg, 0).folded).toEqual(['scripts', 'dependencies', 'files'])
    expect(folding(pkg, 1)).toEqual({ value: { ...pkg, files: ['dist', { glob: null }] }, folded: ['files[1]'] })
    expect(folding(pkg, null)).toEqual({ value: pkg, folded: [] })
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

const PAINT = { changed: { stroke: '#cb0162' }, added: { fill: '#f8dbe7', stroke: '#cb0162' }, removed: { mute: '#6b625a' }, match: { fill: '#d3e7ec', stroke: '#1a5b6e' } }

describe('painting', () => {
  it('folds boxes, paints changes, then matches over them', () => {
    const lines = markStatements(compare({ version: 1, gone: { a: { b: 1 } } }, { version: 2, extra: 1 }), [{ path: '["a b"]', boxes: [] }], ['files[1]', '["x y"]'], PAINT)
    expect(lines).toEqual([
      'files[1]@{ view: collapsed }',
      '["x y"]@{ view: collapsed }',
      'classDef changed stroke:#cb0162',
      'class version changed',
      'classDef added fill:#f8dbe7,stroke:#cb0162',
      'class extra added',
      'classDef removed fill:none,stroke:#6b625a,stroke-dasharray:4 3,color:#6b625a,text-decoration:line-through',
      'class gone removed',
      'class gone.a removed',
      'classDef match fill:#d3e7ec,stroke:#1a5b6e',
      'class ["a b"] match',
    ])
    expect(markStatements(null, [], [], PAINT)).toEqual([])
    expect(diagramText({ a: 1 }, ['class a x'])).toBe('json\ndirection LR\n\n{"a":1}\n\nclass a x')
  })

  it('keeps a marked row’s boxes whole when folding, and counts their rows', () => {
    expect([...boxesAbove([{ path: 'files[1].glob', boxes: ['files', 'files[1]'] }])]).toEqual(['files', 'files[1]'])
    const open = new Set(['files'])
    const folds = folding(pkg, 0, open)
    expect(folds.value).toEqual({ ...(folding(pkg, 0).value as object), files: ['dist', { glob: null }] })
    expect(folds.folded).toEqual(['scripts', 'dependencies', 'files[1]'])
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
