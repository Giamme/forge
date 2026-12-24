import { describe, expect, it } from 'vitest'
import { buildingSession, buildPrompt, MAX_TYPED, oneLine, problemsLine } from './extension-drafts'
import type { TerminalInfo } from './terminals'

describe('a new extension’s prompt', () => {
  it('is one typed line of at most 1,000 characters, the description cut first', () => {
    const long = 'Shows the workflows. '.repeat(200)
    const typed = buildPrompt(long, '/drafts/ci', true)
    expect([...typed].length).toBeLessThanOrEqual(MAX_TYPED)
    expect(typed).not.toMatch(/[\n\r\t]/)
    expect(typed).toContain('/drafts/ci/.forge-skill/SKILL.md')
    expect(typed).toContain('forge dash ext check --live /drafts/ci')
    expect(typed).toContain('never try to')
    expect(buildPrompt('Shows\nthe runs', 'C:\\drafts\\ci', true)).toContain('C:\\drafts\\ci\\.forge-skill\\SKILL.md')
  })

  it('says which starter the folder begins as, and keeps room for the description', () => {
    expect(buildPrompt('Notes', '/drafts/n', true)).toContain("forge's starter of a panel")
    const typed = buildPrompt('Sticky notes and arrows. '.repeat(100), '/drafts/n', true, 'app')
    expect([...typed].length).toBeLessThanOrEqual(MAX_TYPED)
    expect(typed).toContain("forge's starter of an app")
    expect(typed.match(/Sticky notes and arrows\./g)!.length).toBeGreaterThan(8)
    expect(typed).toContain('never try to')
  })

  it('keeps its paragraphs for an AI elsewhere', () => {
    const text = buildPrompt('Shows the runs.\nAnd more.', '/drafts/ci', false)
    expect(text.split('\n\n')).toHaveLength(4)
    expect(text).toContain('Shows the runs.\nAnd more.')
  })

  it('folds problems into one line, and finds the session building a folder', () => {
    const line = problemsLine({ dir: '/d', problems: [{ file: 'a.js', line: 3, problem: 'x is not defined' }], runtime: [{ file: '.', problem: 'refused', method: 'act', fix: 'declare it' }] })
    expect(line).toBe('Fix these problems of the extension in /d, then check it again with forge dash ext check --live: a.js line 3: x is not defined | . (act): refused. Fix: declare it')
    expect(oneLine('a\u0007b\u2028c', 4)).toBe('a b…')
    const s = (over: Partial<TerminalInfo>) => ({ id: 't', title: '', command: [], dir: '/d', opener: 'you', cols: 1, rows: 1, pid: 1, started: '', running: true, attached: 0, ...over }) as TerminalInfo
    expect(buildingSession([s({ id: 'shell' }), s({ id: 'old', harness: 'claude' }), s({ id: 'new', harness: 'codex', dir: '/d/' }), s({ id: 'gone', harness: 'claude', running: false })], '/d')?.id).toBe('new')
    expect(buildingSession([s({ harness: 'claude', dir: '/e' })], '/d')).toBeUndefined()
  })
})
