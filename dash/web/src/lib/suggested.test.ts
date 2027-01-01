import { describe, expect, it } from 'vitest'
import type { ChatMessage } from './chats'
import { apart, suggestedIn, suggestionOf, written } from './suggested'

const BLOCK = ['```forge-suggest', 'extension: design', 'title: Draw the three screens first', 'text: Design draws them: nothing is built yet.', 'key: Draw it in Design', 'ask: Draw the cart, the delivery and the payment.', '```'].join('\n')
const SAID = { extension: 'design', title: 'Draw the three screens first', text: 'Design draws them: nothing is built yet.', key: 'Draw it in Design', ask: 'Draw the cart, the delivery and the payment.' }

const user = (n: number, text = 'Go on.'): ChatMessage => ({ n, role: 'user', kind: 'message', text, at: n })
const answer = (n: number, text: string, more: Partial<ChatMessage> = {}): ChatMessage => ({ n, role: 'assistant', kind: 'message', text, at: n, ...more })

describe('what an answer suggests', () => {
  it('stands apart from its words', () => {
    expect(apart(`Three screens are new.\n\n${BLOCK}`)).toEqual({ text: 'Three screens are new.', suggestion: SAID })
    expect(apart('Three screens are new.')).toEqual({ text: 'Three screens are new.', suggestion: null })
  })

  it('is read as models write it', () => {
    const loose = '``` forge-suggest\n- Extension: `design`\n- Title: "Draw the three screens first"\n- Text: Design draws them: nothing is built yet.\n- Key: Draw it in Design\n- Ask: Draw the cart,\n  the delivery and the payment.\n'
    expect(apart(`First.\n${loose}`).suggestion).toEqual({ ...SAID, ask: 'Draw the cart,\nthe delivery and the payment.' })
    expect(apart(`First.\n\n${BLOCK}\n\nSay when.`)).toEqual({ text: 'First.\n\nSay when.', suggestion: SAID })
  })

  it('stays among the words where it cannot be read', () => {
    const broken = 'First.\n\n```forge-suggest\nmaybe Design?\n```'
    expect(apart(broken)).toEqual({ text: broken, suggestion: null })
  })

  it('is not seen while it is being written', () => {
    const whole = `Three screens are new.\n\n${BLOCK}`
    for (let end = 'Three screens are new.'.length; end <= whole.length; end++) expect(written(whole.slice(0, end))).toMatch(/^Three screens are new\.\n*$/)
    expect(written('Run this:\n\n```bash\nnpm test')).toBe('Run this:\n\n```bash\nnpm test')
  })

  it('counts where the model said it before it did something more, and only from Forge', () => {
    const step = { kind: 'say', title: '', text: `First.\n\n${BLOCK}` }
    expect(suggestionOf(answer(2, 'Done reading.', { steps: [step, { kind: 'read', title: 'Read', text: 'a.ts' }] }))).toEqual(SAID)
    expect(suggestionOf(answer(2, BLOCK, { by: { extension: 'github', name: 'GitHub' } }))).toBeNull()
    expect(suggestionOf(user(1, BLOCK))).toBeNull()
  })
})

describe('how it stands', () => {
  const talk = [user(1), answer(2, BLOCK)]
  const stands = (...args: Parameters<typeof suggestedIn>) => suggestedIn(...args).map(({ after, stands }) => [after, stands])

  it('is open at the end of the talk, and left once it went on', () => {
    expect(stands({ messages: talk, about: null }, [])).toEqual([[2, 'open']])
    expect(stands({ messages: [...talk, user(3)], about: null }, [])).toEqual([[2, 'left']])
  })

  it('is taken once that extension has the chat, and stays so', () => {
    const design = { extension: 'design', key: 'built-in:design', chat: 'designer' }
    expect(stands({ messages: talk, about: design }, [])).toEqual([[2, 'taken']])
    expect(stands({ messages: [...talk, user(3), answer(4, 'Drawn.', { by: design })], about: null }, [])).toEqual([[2, 'taken']])
  })

  it('does not come again after a "Not now"', () => {
    expect(stands({ messages: talk, about: null }, ['design'])).toEqual([[2, 'left']])
    expect(stands({ messages: [...talk, user(3), answer(4, BLOCK)], about: null }, ['design'])).toEqual([[2, 'left']])
    expect(stands({ messages: [...talk, user(3), answer(4, BLOCK)], about: null }, [])).toEqual([
      [2, 'left'],
      [4, 'open'],
    ])
  })
})
