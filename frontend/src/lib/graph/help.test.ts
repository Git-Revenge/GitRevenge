import { describe, expect, it } from 'vitest'
import { addsTo, answerHelpNote, HELP_CAVEAT, helpNoteDue, helpOn, helpSource, helpSpoken, helpTitle, helpTrailer, matchesOf, ruleDraft, ruleFromDraft, toolsLeftOut, type RowHelp } from './help'

const claude: RowHelp = { tool: 'Claude', maker: 'Anthropic', name: 'Claude Opus 5.5', kind: 'trailer', key: 'Co-authored-by', value: 'Claude Opus 5.5 <noreply@anthropic.com>' }
const fable: RowHelp = { ...claude, name: 'Claude Fable 5.2', value: 'Claude Fable 5.2 <noreply@anthropic.com>' }
const codex: RowHelp = { tool: 'Codex', maker: 'OpenAI', name: 'Codex', kind: 'trailer', key: 'Assisted-by', value: 'Codex' }
const copilot: RowHelp = { tool: 'Copilot', maker: 'GitHub', name: 'Copilot', kind: 'author', key: 'Author', value: 'Copilot <1+Copilot@users.noreply.github.com>' }
const aider: RowHelp = { tool: 'Aider', maker: 'Aider', name: 'Aider', kind: 'name', key: 'Author', value: 'Kit Mendes (aider) <kit@example.com>' }

describe('the help mark’s words', () => {
  it('says which tool, by which trailer, then that no mark says nothing', () => {
    expect(helpTitle([claude])).toBe(`Says Claude helped (Co-authored-by). ${HELP_CAVEAT}`)
    expect(HELP_CAVEAT).toBe('Commits without this mark may have had help too; they just don’t say.')
  })

  it('names a tool once however many of its models a commit names', () => {
    expect(helpTitle([claude, fable])).toBe(`Says Claude helped (Co-authored-by). ${HELP_CAVEAT}`)
  })

  it('names every tool and every key', () => {
    expect(helpTitle([claude, codex])).toBe(`Says Claude and Codex helped (Co-authored-by, Assisted-by). ${HELP_CAVEAT}`)
  })

  it('says an agent made a commit it is the author of', () => {
    expect(helpTitle([copilot])).toBe(`Made by an agent: Copilot. ${HELP_CAVEAT}`)
    expect(helpTitle([copilot, claude])).toBe(`Made by an agent: Copilot. Says Claude helped (Co-authored-by). ${HELP_CAVEAT}`)
  })

  it('says where a mark on a name was read', () => {
    expect(helpTitle([aider])).toBe(`Says Aider helped (the author’s name). ${HELP_CAVEAT}`)
  })

  it('says nothing for a commit that says nothing', () => {
    expect(helpTitle([])).toBe('')
    expect(helpTitle(undefined)).toBe('')
    expect(helpSpoken(null)).toBe('')
  })

  it('gives a screen reader the same, shorter', () => {
    expect(helpSpoken([claude])).toBe(', says Claude helped')
    expect(helpSpoken([claude, codex])).toBe(', says Claude and Codex helped')
    expect(helpSpoken([copilot])).toBe(', made by an agent, Copilot')
  })
})

// #1367: the commit panel's Help row.
describe('where the panel says a tool was read', () => {
  it('names the trailer, with a or an', () => {
    expect(helpSource(claude)).toBe('Named in a Co-authored-by trailer')
    expect(helpSource(codex)).toBe('Named in an Assisted-by trailer')
  })

  it('says when the tool is the author, or marks the author’s name', () => {
    expect(helpSource(copilot)).toBe('The author is the tool')
    expect(helpSource(aider)).toBe('The author’s name ends in (aider)')
    expect(helpSource({ ...aider, value: 'Kit Mendes (aider)' })).toBe('The author’s name ends in (aider)')
    expect(helpSource({ ...aider, value: 'Kit Mendes <kit@example.com>' })).toBe('The author’s name says so')
  })

  it('finds the trailers a tool was read from, whatever the key’s case', () => {
    expect(helpTrailer([claude], 'co-authored-by', claude.value)).toBe(true)
    expect(helpTrailer([claude], 'Co-authored-by', 'Mo Okafor <mo@example.com>')).toBe(false)
    expect(helpTrailer([copilot], 'Author', copilot.value)).toBe(false)
    expect(helpTrailer(null, 'Co-authored-by', claude.value)).toBe(false)
  })
})

// #1368: tools aren't people.
describe('what the card and People say of tools', () => {
  it('says how much of someone’s work says it had help', () => {
    expect(helpOn(2, 3)).toBe('On 2 of 3 commits. The rest don’t say either way.')
    expect(helpOn(1200, 1500)).toBe('On 1,200 of 1,500 commits. The rest don’t say either way.')
    expect(helpOn(3, 3)).toBe('On all 3 of their commits.')
    expect(helpOn(1, 1)).toBe('On their one commit.')
  })

  it('names the tools People leaves out', () => {
    expect(toolsLeftOut([])).toBe('')
    expect(toolsLeftOut(null)).toBe('')
    expect(toolsLeftOut(['Claude'])).toBe('Claude, an AI tool, isn’t counted')
    expect(toolsLeftOut(['Claude', 'Codex', 'Copilot'])).toBe('Claude, Codex and Copilot, AI tools, aren’t counted')
  })
})

// #1370: the rules as Settings shows and writes them, and the note's once per repository.
describe('help rules in settings', () => {
  it('says what a rule matches', () => {
    expect(matchesOf({ tool: 'Claude', emails: ['noreply@anthropic.com'], names: ['Claude*', 'Claude Code'] })).toBe('Email “noreply@anthropic.com”; Name “Claude*” or “Claude Code”')
    expect(matchesOf({ tool: 'Aider', suffixes: ['(aider)'], keys: null })).toBe('Name ending in “(aider)”')
    expect(matchesOf({ tool: 'New' })).toBe('Nothing yet')
  })

  it('reads a form, parting patterns by commas only', () => {
    const d = ruleDraft({ tool: 'Windsurf', emails: ['*@codeium.com'] })
    expect(d).toEqual({ tool: 'Windsurf', maker: '', emails: '*@codeium.com', names: '', keys: '', suffixes: '' })
    expect(ruleFromDraft({ ...d, names: ' Windsurf * ,, Cascade ' })).toEqual({ tool: 'Windsurf', maker: '', emails: ['*@codeium.com'], names: ['Windsurf *', 'Cascade'], keys: [], suffixes: [] })
  })

  it('says whether a repository adds to a rule', () => {
    expect(addsTo(null)).toBe(false)
    expect(addsTo({ tool: 'Cursor', emails: [], names: null })).toBe(false)
    expect(addsTo({ tool: 'Cursor', maker: 'Anysphere' })).toBe(true)
    expect(addsTo({ tool: 'Cursor', keys: ['Cursor-Session'] })).toBe(true)
  })

  it('shows the note once a repository, until it’s answered', () => {
    const kept = new Map<string, string>()
    const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) }
    expect(helpNoteDue('/a', store)).toBe(true)
    answerHelpNote('/a', store)
    expect(helpNoteDue('/a', store)).toBe(false)
    expect(helpNoteDue('/b', store)).toBe(true)
    const broken = {
      getItem: () => {
        throw new Error('no storage')
      },
      setItem: () => {
        throw new Error('no storage')
      },
    }
    expect(helpNoteDue('/a', broken)).toBe(true)
    expect(() => answerHelpNote('/a', broken)).not.toThrow()
  })
})
