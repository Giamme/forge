// What a waiting task asks: the line to read first, what is behind it, and the ways on a decision has.
import { describe, expect, it } from 'vitest'
import { task } from '@/test/runs'
import { askOf, decisionOf, questionOf } from './asks'

const asked = (text: string) => questionOf({ id: 'cart', needs_input: `The implementer asked:\n\n${text}` })
const decide = (reasons: string[], over: Parameters<typeof task>[0] = {}, outside?: { path: string; owner: string | null; owner_status: string | null }[]) =>
  decisionOf(task({ id: 'cart', status: 'NEEDS_DECISION', decision: { reasons, text: 'forge control decide', ...(outside ? { outside } : {}) }, ...over }))

describe('a question', () => {
  it('is its one sentence with a question mark, and the rest behind it', () => {
    expect(asked('I read the shop and can write this in two ways.\n\nShould a total be rounded for each line, or once? Two lines of 0.335 come to 0.68 or 0.67.')).toEqual({
      title: 'Should a total be rounded for each line, or once?',
      body: 'I read the shop and can write this in two ways.\n\nTwo lines of 0.335 come to 0.68 or 0.67.',
    })
    expect(asked('Which column decides the day?')).toEqual({ title: 'Which column decides the day?', body: '' })
    expect(asked('- **Which** `column` decides the day?')).toEqual({ title: 'Which column decides the day?', body: '' })
  })

  it('is one sentence also with an abbreviation in it', () => {
    expect(asked('Should it use a library, e.g. decimal, for this?').title).toBe('Should it use a library, e.g. decimal, for this?')
  })

  it('stays whole when there are several, or none', () => {
    const two = 'Which column?\n\nAnd which zone?'
    expect(asked(two)).toEqual({ title: 'cart has 2 questions', body: two })
    expect(asked('Tell me which column to use.')).toEqual({ title: 'cart has a question', body: 'Tell me which column to use.' })
    // A question mark in code asks nothing.
    expect(asked('Tell me which one.\n\n```ts\nconst a = b ? 1 : 2 // really?\n```').title).toBe('cart has a question')
  })

  it('is asked once, though its last words ask which of the answers it is', () => {
    const ways = '\n\n1. Refuse it.\n2. Pass over the number.\n\n'
    for (const pick of ['Which one do you want?', '**Which of the two should I build?**', 'What do you prefer?', 'How should I proceed?', 'So, which would you like me to do?']) {
      expect(asked(`Nothing is changed yet.\n\nWhat should \`take 3 --all\` do?${ways}${pick}`)).toEqual({
        title: 'What should take 3 --all do?',
        body: `Nothing is changed yet.\n\n${ways}${pick}`,
      })
    }
    // One of these alone is the question.
    expect(asked('There are two ways.\n\nWhich one do you want?').title).toBe('Which one do you want?')
    expect(asked(`Should totals be rounded?${ways}What should I call the column?`).title).toBe('cart has 2 questions')
  })

  it('is no title when it is a paragraph long', () => {
    const long = `Should ${'the total and every line of it '.repeat(10)}be rounded?`
    expect(asked(long)).toEqual({ title: 'cart has a question', body: long })
  })
})

describe('a decision', () => {
  it('has only more tries, parts and taking it as it is, once all tries are used', () => {
    const cap = decide(['cap', 'converging'], { attempts_total: 8, attempt_cap: 8 })
    expect(cap).toMatchObject({ title: 'cart used all of its 8 tries', ways: ['retry', 'split', 'accept'] })
    expect(cap.body).toBe('Its last reviews kept finding new problems.')
  })

  it('gives the files a review asks for, when no other task has them', () => {
    const free = decide(['plan'], {}, [{ path: 'src/money.py', owner: null, owner_status: null }])
    expect(free).toMatchObject({ body: 'Its review wants a change in src/money.py, and no task has it.', files: ['src/money.py'] })
    expect(free.ways[0]).toBe('files')
    const owned = decide(['plan'], {}, [
      { path: 'src/money.py', owner: 'prices', owner_status: 'MERGED' },
      { path: 'src/tax.py', owner: null, owner_status: null },
    ])
    expect(owned.body).toBe('Its review wants a change in src/money.py, which belongs to prices and src/tax.py. Accept the work as it is, or change the plan.')
    expect(owned.ways).not.toContain('files')
    expect(owned.files).toEqual([])
    expect(decide(['plan']).ways).not.toContain('files')
  })

  it('leads with what is likeliest to help', () => {
    expect(decide(['converging']).ways[0]).toBe('threshold')
    expect(decide(['split']).ways[0]).toBe('split')
    // What it lacks lies outside its own files: no part of it could change that either.
    expect(decide(['plan']).ways).not.toContain('split')
  })

  it("shows forge's words only for a reason this app does not know", () => {
    expect(decide(['new-reason'])).toMatchObject({ title: 'cart waits for your decision', body: 'forge control decide' })
    for (const reason of ['cap', 'plan', 'converging', 'split']) expect(decide([reason]).body).not.toContain('forge control')
  })
})

describe('a step outside forge', () => {
  it('is its title, and what the plan says of it when that says more', () => {
    const step = (goal: string | null) => askOf(task({ id: 'deploy', title: 'Deploy to staging', status: 'EXTERNAL', header: { title: 'Deploy to staging', goal, criteria: null, links: [] } }))
    expect(step('Push the tag and wait for the job.')).toEqual({ title: 'Deploy to staging', body: 'Push the tag and wait for the job.' })
    expect(step('Deploy to staging')).toEqual({ title: 'Deploy to staging', body: '' })
    expect(step(null).body).toBe('')
  })
})
