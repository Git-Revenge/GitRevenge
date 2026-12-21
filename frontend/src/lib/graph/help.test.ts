import { describe, expect, it } from 'vitest'
import { HELP_CAVEAT, helpSpoken, helpTitle, type RowHelp } from './help'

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
