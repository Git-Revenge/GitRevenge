import { describe, expect, it } from 'vitest'
import { compare, corrected, valueBefore } from './changes'

const paths = (marks: { path: string }[]) => marks.map((m) => m.path)

describe('comparing two versions', () => {
  it('reads old → new, and puts what was taken out back where it was', () => {
    const before = { name: 'tidewater', version: '1.8.0', scripts: { dev: 'vite', test: 'vitest', lint: 'eslint' }, gone: { a: { b: 1 } }, kind: [1] }
    const after = { version: '1.9.0', name: 'tidewater', scripts: { dev: 'vite', lint: 'eslint', build: 'vite build' }, kind: 'one' }
    const c = compare(before, after)
    expect(c.value).toEqual({
      version: '1.8.0 → 1.9.0',
      name: 'tidewater',
      scripts: { dev: 'vite', test: 'vitest', lint: 'eslint', build: 'vite build' },
      gone: { a: { b: 1 } },
      kind: '[1 item] → "one"',
    })
    expect(Object.keys((c.value as typeof before).scripts)).toEqual(['dev', 'test', 'lint', 'build'])
    expect(paths(c.changed)).toEqual(['version', 'kind'])
    expect(c.added).toEqual([{ path: 'scripts.build', boxes: ['scripts'] }])
    // scripts.test and gone, each once, however much is under it.
    expect(new Set(paths(c.removed))).toEqual(new Set(['scripts.test', 'gone']))
    expect(c.removedCount).toBe(2)
    expect([...c.gone]).toEqual(['gone', 'gone.a'])
    // A box says how many keys it has now.
    expect(c.sizes.get('scripts')).toBe('{3 keys}')
  })

  it('finds nothing between equal data, whatever the key order, and draws the latest itself', () => {
    const after = { b: [1, { d: 2, c: 3 }], a: null }
    const c = compare({ a: null, b: [1, { c: 3, d: 2 }] }, after)
    expect(c.value).toBe(after)
    expect([c.changed, c.added, c.removed]).toEqual([[], [], []])
  })

  it('quotes strings only where the change would not show otherwise', () => {
    expect(compare(1, '1').value).toBe('1 → "1"')
    expect(compare('', 'x').value).toBe('"" → "x"')
    expect(compare(true, false).value).toBe('true → false')
    expect(compare({ a: { b: 1 } }, { a: null }).value).toEqual({ a: '{1 key} → null' })
  })

  it('draws a value that became an object or a list as what it is now, marked changed', () => {
    const c = compare({ on: 'push' }, { on: { push: true } })
    expect(c.value).toEqual({ on: { push: true } })
    expect(paths(c.changed)).toEqual(['on'])
    expect(c.added).toEqual([])
  })

  it('leaves the rows taken out undrawn when asked, but counts them', () => {
    const c = compare({ a: 1, b: 2, list: [1, 2, 3] }, { a: 5, list: [2, 3] }, false)
    expect(c.value).toEqual({ a: '1 → 5', list: [2, 3] })
    expect(c.removed).toEqual([])
    expect(c.removedCount).toBe(2)
    expect([c.numbers.size, c.sizes.size]).toEqual([0, 0])
  })
})

describe('lists', () => {
  it('marks only the item put in or taken out, not every one after it', () => {
    const put = compare(['a', 'b', 'c'], ['x', 'a', 'b', 'c'])
    expect(paths(put.added)).toEqual(['$[0]'])
    expect([put.changed, put.removed]).toEqual([[], []])

    const taken = compare({ l: ['a', 'b', 'c', 'd'] }, { l: ['a', 'c', 'd'] })
    expect(taken.value).toEqual({ l: ['a', 'b', 'c', 'd'] })
    expect(paths(taken.removed)).toEqual(['l[1]'])
    expect([taken.changed, taken.added]).toEqual([[], []])
    // The items after it keep the numbers they have now.
    expect([...taken.numbers]).toEqual([
      ['l[2]', 1],
      ['l[3]', 2],
    ])
    expect(taken.sizes.get('l')).toBe('[3 items]')
  })

  it('looks inside an item that changed, wherever it moved down to', () => {
    const c = compare(
      [
        { name: 'M2', amplitude: 1.7, speed: 28.9 },
        { name: 'S2', amplitude: 0.5, speed: 30 },
      ],
      [
        { name: 'K1', amplitude: 0.07, speed: 15 },
        { name: 'M2', amplitude: 1.72, speed: 28.9 },
        { name: 'S2', amplitude: 0.5, speed: 30 },
      ],
    )
    expect(paths(c.added)).toEqual(['$[0]'])
    expect(paths(c.changed)).toEqual(['$[1].amplitude'])
    expect(c.removed).toEqual([])
  })

  it('reads one item for another as a change, unless their names differ', () => {
    const c = compare({ steps: [{ uses: 'checkout@v4' }, { run: 'ci' }] }, { steps: [{ uses: 'checkout@v5' }, { run: 'ci' }] })
    expect(c.value).toEqual({ steps: [{ uses: 'checkout@v4 → checkout@v5' }, { run: 'ci' }] })
    const other = compare([{ id: 1, v: 'a' }], [{ id: 2, v: 'b' }])
    expect([paths(other.removed), paths(other.added)]).toEqual([['$[0]'], ['$[1]']])
    expect([...other.numbers]).toEqual([['$[1]', 0]])
  })

  it('pairs by position when there are too many to line up', () => {
    const old = Array.from({ length: 2100 }, (_, i) => `a${i}`)
    const now = old.map((_, i) => `b${i}`)
    const c = compare(old, now)
    expect(c.changed).toHaveLength(2100)
    expect(c.removedCount).toBe(0)
  })
})

describe('the same part in the version before', () => {
  it('follows an item to where it was', () => {
    const before = { jobs: [{ name: 'a', n: 1 }, { name: 'b', n: 2 }] }
    const after = { jobs: [{ name: 'new', n: 0 }, { name: 'a', n: 1 }, { name: 'b', n: 3 }] }
    expect(valueBefore(before, after, ['jobs', 2, 'n'])).toEqual({ found: true, value: 2 })
    expect(valueBefore(before, after, ['jobs', 0])).toEqual({ found: false })
    expect(valueBefore(before, { jobs: 1, x: {} }, ['x'])).toEqual({ found: false })
  })
})

describe('what a drawing says', () => {
  const box = (path: string, header: string, rows: string) =>
    `<g class="json-box" data-id="${path}" data-ast="x"><rect/><text class="json-header" fill="#111" x="1">${header}</text>${rows}</g>`
  const row = (path: string, key: string, value: string, index = false) =>
    `<g class="json-row" data-id="${path}" data-ast="x"><text class="json-key${index ? ' json-index' : ''}" fill="#111">${key}</text><text class="json-value json-summary" fill="#222">${value}</text></g>`

  it('numbers items and counts keys as each version has them, and strikes a removed box’s row', () => {
    const c = compare({ 'a "b"': [[1], [2]], gone: { x: 1 } }, { 'a "b"': [[2]] })
    const quoted = '[&quot;a \\&quot;b\\&quot;&quot;]'
    const svg = box('$', '$', row(quoted, 'a', '[2 items]') + row('gone', 'gone', '{1 key}')) + box(`${quoted}[0]`, 'k[0]', '') + box(`${quoted}[1]`, 'k[1]', '')
    const out = corrected(svg, c, '#999')
    expect(out).toContain('>[1 item]<')
    // The removed one was 0, and the one left is 0 now.
    expect(out.match(/k\[\d\]/g)).toEqual(['k[0]', 'k[0]'])
    expect(out).toContain('<text class="json-key" fill="#999" text-decoration="line-through">gone<')
    expect(out).toContain('<text class="json-key" fill="#111">a<')
  })

  it('leaves a drawing alone when nothing was taken out', () => {
    const svg = box('$', '$', '')
    expect(corrected(svg, compare({ a: 1 }, { a: 2 }), '#999')).toBe(svg)
  })

  it('corrects an item of a list’s item in both places', () => {
    const c = compare([['z'], [[1], [2]]], [[[1], [2]]])
    const out = corrected(box('$[1][0]', '1[0]', ''), c, '#999')
    expect(out).toContain('>0[0]<')
  })
})
