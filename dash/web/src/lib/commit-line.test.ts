// The line that commits what a run of one task left in your files, as a terminal has it typed.
import { describe, expect, it } from 'vitest'
import type { RunLanding } from './forge'
import { commitLine, subjectOf, typedWord } from './commit-line'

const run = { goal: 'Add a search box.', repo: '/src/shop', repo_root: '/src/shop' }
const left = (paths: string[], alone: boolean | null, total = paths.length): Pick<RunLanding, 'alone' | 'dirty'> => ({ alone, dirty: { total, paths } })

describe('the line that commits a change', () => {
  it('takes everything when nothing else is changed, and else only the files of the run', () => {
    expect(commitLine(run, left(['a.py', 'b.py'], true))).toBe('git add -A; git commit -m "Add a search box"')
    expect(commitLine(run, left(['a.py', 'my notes.md'], false))).toBe('git add -- a.py "my notes.md"; git commit -m "Add a search box" -- a.py "my notes.md"')
    // An older data server does not say what else is changed.
    expect(commitLine(run, { dirty: { total: 1, paths: ['a.py'] } })).toBe('git add -- a.py; git commit -m "Add a search box" -- a.py')
  })

  it('names files from the top of the repository when the run worked in a folder of it', () => {
    expect(commitLine({ ...run, repo: '/src/shop/web' }, left(['web/a.py'], false))).toBe('git add -- :/web/a.py; git commit -m "Add a search box" -- :/web/a.py')
  })

  it('leaves the message to your editor when the run has no goal', () => {
    expect(commitLine({ ...run, goal: null }, left(['a.py'], true))).toBe('git add -A; git commit')
  })

  it('only shows what there is when a line cannot name all of it', () => {
    expect(commitLine(run, left(['a.py'], false, 300))).toBe('git status')
    expect(commitLine(run, left(Array.from({ length: 60 }, (_, i) => `src/module_${i}/file.py`), false))).toBe('git status')
    expect(commitLine(run, { alone: false, dirty: null })).toBe('git status')
  })
})

describe('a goal as the first line of a commit', () => {
  it('is its first line, without its end mark, cut between two words', () => {
    expect(subjectOf('# Add a search box.\n\nIt filters the list.')).toBe('Add a search box')
    const cut = subjectOf('Add a search box to the list of orders, with a key that clears it and a place that is kept')
    expect(cut).toBe('Add a search box to the list of orders, with a key that clears it and a')
    expect(cut.length).toBeLessThanOrEqual(72)
    expect(subjectOf(`Rename ${'x'.repeat(100)}`)).toHaveLength(72)
    expect(subjectOf('検索'.repeat(60))).toHaveLength(72)
    expect(subjectOf(null)).toBe('')
  })

  it('has nothing in it that a terminal would take for a key', () => {
    expect(subjectOf('Add\ta \u001b[31mred\u202e box\u0007')).toBe('Add a [31mred box')
  })
})

describe('one word of a line', () => {
  it('means the same in every shell a terminal may run', () => {
    expect(typedWord('src/a-b_c.py')).toBe('src/a-b_c.py')
    expect(typedWord('Add a box')).toBe('"Add a box"')
    expect(typedWord("Don't stop")).toBe(`"Don't stop"`)
    // What bash, zsh, cmd or PowerShell would read in double quotes stands in single ones.
    for (const text of ['Costs $5 now', 'Say "hello" first', 'Run `make` first', 'Fix it now! Please', 'Up to 50 % off', 'C:\\temp files']) expect(typedWord(text)).toBe(`'${text}'`)
    expect(typedWord(`Don't pay $5`)).toBe(`'Don'"'"'t pay $5'`)
  })
})
