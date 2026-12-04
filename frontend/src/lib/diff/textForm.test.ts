import { describe, expect, it } from 'vitest'
import { charsetChip, endingsChip, onlyEndingsDetail, onlyEndingsNote, type Form } from './textForm'

const side = (eol = 'lf', charset = '', exists = true) => ({ exists, eol, charset })
const form = (old: ReturnType<typeof side>, now: ReturnType<typeof side>, more: Partial<Form> = {}): Form => ({ kind: 'text', old, new: now, ...more })

describe('endingsChip', () => {
  it('says nothing when both sides end their lines alike', () => {
    expect(endingsChip(form(side(), side()), 'commit')).toBeNull()
    expect(endingsChip(form(side('crlf'), side('crlf')), 'unstaged')).toBeNull()
    // A side with no line breaks has nothing to say.
    expect(endingsChip(form(side(''), side('crlf')), 'commit')).toBeNull()
  })

  it('names both when they differ, with what each side is', () => {
    expect(endingsChip(form(side('crlf'), side('lf')), 'unstaged')).toEqual({ label: 'CRLF → LF', title: 'The lines end in CRLF as git checks it out, and in LF in the file.' })
    expect(endingsChip(form(side('lf'), side('crlf')), 'staged')?.title).toBe('The lines end in LF in the last commit, and in CRLF staged.')
    expect(endingsChip(form(side('lf'), side('mixed')), 'commit')).toEqual({ label: 'LF → Mixed', title: 'The lines end in LF before, and in a mix of CRLF and LF after.' })
  })

  it('says when a version’s endings are a mix, an added file’s included', () => {
    expect(endingsChip(form(side('mixed'), side('mixed')), 'commit')?.label).toBe('Mixed line endings')
    expect(endingsChip(form(side('', '', false), side('mixed')), 'unstaged')?.label).toBe('Mixed line endings')
    expect(endingsChip(form(side('', '', false), side('crlf')), 'unstaged')).toBeNull()
  })

  it('isn’t shown for what isn’t text', () => {
    expect(endingsChip(form(side('crlf'), side('lf'), { kind: 'binary' }), 'commit')).toBeNull()
  })
})

describe('charsetChip', () => {
  it('says nothing for plain UTF-8', () => {
    expect(charsetChip(form(side(), side()), 'commit')).toBeNull()
  })

  it('names an encoding that isn’t plain UTF-8', () => {
    expect(charsetChip(form(side('lf', 'utf-8-bom'), side('lf', 'utf-8-bom')), 'commit')?.label).toBe('UTF-8 with BOM')
    expect(charsetChip(form(side('lf', 'not-utf-8'), side('lf', 'not-utf-8')), 'commit')?.title).toContain('Windows-1252')
    // UTF-16 is compared as binary, and says why.
    const utf16 = charsetChip(form(side('', 'utf-16le'), side('', 'utf-16le'), { kind: 'binary' }), 'commit')
    expect(utf16?.label).toBe('UTF-16 LE')
    expect(utf16?.title).toContain('working-tree-encoding')
    expect(charsetChip(form(side('', '', false), side('', 'utf-16be'), { kind: 'binary' }), 'commit')?.label).toBe('UTF-16 BE')
  })

  it('names both when the encoding changed', () => {
    const bom = charsetChip(form(side(), side('lf', 'utf-8-bom')), 'unstaged')
    expect(bom?.label).toBe('UTF-8 → UTF-8 with BOM')
    expect(bom?.title).toMatch(/^UTF-8 as git checks it out, and UTF-8 with BOM in the file\. UTF-8 that starts with a byte-order mark/)
    expect(charsetChip(form(side('lf', 'not-utf-8'), side()), 'commit')?.label).toBe('Not UTF-8 → UTF-8')
  })

  it('isn’t shown for a submodule or a picture', () => {
    expect(charsetChip(form(side('', 'utf-16le'), side('', 'utf-16le'), { kind: 'image' }), 'commit')).toBeNull()
  })
})

describe('only the line endings changed', () => {
  it('says from what to what', () => {
    expect(onlyEndingsNote(form(side('crlf'), side('lf'), { onlyEndings: true }))).toBe('Only the line endings changed: CRLF to LF.')
    expect(onlyEndingsNote(form(side('lf'), side('mixed'), { onlyEndings: true }))).toBe('Only the line endings changed: LF to a mix of CRLF and LF.')
    expect(onlyEndingsNote(form(side('mixed'), side('mixed'), { onlyEndings: true }))).toBe('Only the line endings changed.')
  })

  it('says when it’s in what git stores, where checked out nothing differs', () => {
    expect(onlyEndingsDetail(form(side('crlf'), side('lf'), { onlyEndings: true }))).toMatch(/^The text is the same\./)
    expect(onlyEndingsDetail(form(side('crlf'), side('lf'), { onlyEndings: true, storedEndings: true }))).toMatch(/^That’s in what git stores\./)
  })
})
