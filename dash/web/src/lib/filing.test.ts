import { describe, expect, it } from 'vitest'
import type { CommandState } from './commands'
import { filingOf, nothingToFile } from './filing'

const printed = (answer: unknown) => ({ output: [{ stream: 'out', text: typeof answer === 'string' ? answer : JSON.stringify(answer) }] }) as unknown as CommandState
const at = (n: number) => `https://github.com/lantern/shop/issues/${n}`

describe('what filing findings makes', () => {
  it('reads from a dry run what each issue would be, and what stays out', () => {
    const state = printed({
      drafts: [
        { title: 'Refunds twice', body: 'Text\n\n<!-- forge:finding fp=1 source=a -->\n<!-- forge:finding fp=2 source=a -->', same_title: null },
        { title: 'Key logged', body: 'More', same_title: at(7) },
      ],
      already_filed: [{ issue: at(3) }, { issue: at(3) }],
      comments: [{ issue: at(9), finding: 'x' }],
    })
    expect(filingOf(state)).toEqual({
      drafts: [
        { title: 'Refunds twice', body: 'Text' },
        { title: 'Key logged', body: 'More', same: at(7) },
      ],
      already: [at(3)],
      comments: [at(9)],
      failed: [],
    })
    expect(nothingToFile(state)).toBe(false)
  })

  it('reads after it what became of each', () => {
    const state = printed({
      drafts: [{ title: 'Refunds twice' }, { title: 'Key logged' }],
      created: [{ title: 'Refunds twice', url: at(12) }, { title: 'Key logged', skipped: 'an open issue has the same title', issue: at(7) }, { note: 'labels left off' }],
      comments: [{ issue: at(9) }, { issue: at(10) }],
      commented: [{ issue: at(9) }, { issue: at(10), error: 'gh issue comment failed: the issue is locked' }],
    })
    expect(filingOf(state)).toEqual({
      drafts: [{ title: 'Refunds twice', body: '' }, { title: 'Key logged', body: '', same: at(7) }],
      already: [],
      comments: [at(9)],
      made: [{ title: 'Refunds twice', url: at(12) }],
      failed: ['gh issue comment failed: the issue is locked'],
    })
  })

  it('knows when nothing would go to GitHub, and says nothing of an answer that is none', () => {
    expect(nothingToFile(printed({ drafts: [], already_filed: [{ issue: at(3) }] }))).toBe(true)
    expect(nothingToFile(printed({ drafts: [{ title: 'Key logged', same_title: at(7) }] }))).toBe(true)
    expect(nothingToFile(printed({ drafts: [], comments: [{ issue: at(9) }] }))).toBe(false)
    expect(filingOf(printed('gh: not signed in'))).toBeUndefined()
    expect(nothingToFile(printed('gh: not signed in'))).toBe(false)
  })
})
