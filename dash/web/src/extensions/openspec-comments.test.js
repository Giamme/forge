// Comments on a change, by themselves: the file that keeps them, how each stands, and where its words are once the text is
// another. What the page does with them is in openspec-commenting.test.js.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Desk } from '../../../extensions/openspec/desk/desk.js'
import { Letters, lineAt, placeOf, seen, wordsAt } from '../../../extensions/openspec/read/again.js'
import { changed, commentsOf, stateOf, those } from '../../../extensions/openspec/read/comments.js'
import { CHANGES, changeFiles } from '../../e2e/fixtures/openspec/shop.mjs'
import { shopWorld } from './openspec-world.js'

const at = (n) => new Date(Date.UTC(2027, 0, 1, 4, n)).toISOString()
const ms = (n) => Date.parse(at(n))
const one = (n, more = {}) => ({ n, file: 'specs/orders/spec.md', requirement: 'Order total', words: 'its items', before: 'over ', after: ' less', by: 'Ada', at: at(n), text: `Number ${n}`, ...more })
const fileWith = (...comments) => JSON.stringify({ about: 'Ours', comments })

describe('the file with the comments', () => {
  it('has each with its answers, and the times as numbers', () => {
    const { list, wrong } = commentsOf(fileWith(one(1, { sent: at(3), answers: [{ by: 'Writer', agent: true, at: at(4), text: 'Done.' }, { by: 'Ada', text: 'Not yet' }, { by: 'nobody', text: ' ' }, 'x'] }), one(2)))
    expect(wrong).toBe('')
    expect(list).toEqual([
      { n: 1, file: 'specs/orders/spec.md', requirement: 'Order total', words: 'its items', before: 'over ', after: ' less', by: 'Ada', at: ms(1), text: 'Number 1', sent: ms(3), done: 0, answers: [{ by: 'Writer', agent: true, at: ms(4), text: 'Done.' }, { by: 'Ada', agent: false, at: 0, text: 'Not yet' }] },
      expect.objectContaining({ n: 2, sent: 0, answers: [] }),
    ])
    expect(commentsOf(null)).toEqual({ list: [], wrong: '' })
    expect(commentsOf('\n')).toEqual({ list: [], wrong: '' })
  })

  it('takes what an agent or a person put in by hand, as far as it says something', () => {
    const { list } = commentsOf(JSON.stringify({ comments: [{ text: 'On all of it' }, { n: 4, text: '' }, null, 7, { n: 'two', text: 'x', words: 3, answers: 'none' }] }))
    expect(list).toMatchObject([{ n: 1, text: 'On all of it', words: '', file: '', by: '', at: 0, answers: [] }, { n: 2, text: 'x', words: '', answers: [] }])
  })

  it('gives two comments of the same number, from two branches, a number each: the later one gets another', () => {
    const text = fileWith(one(1), one(2, { at: at(9), by: 'Bob' }), one(2), one(3))
    expect(commentsOf(text).list.map(({ n, by }) => [n, by])).toEqual([[1, 'Ada'], [4, 'Bob'], [2, 'Ada'], [3, 'Ada']])
    // It is written so with the next change.
    const next = changed(text, (all) => void (all[0].text = 'Other'))
    expect(JSON.parse(next).comments.map(({ n }) => n)).toEqual([1, 4, 2, 3])
  })

  it('keeps what it does not know of when something in it changes', () => {
    const text = JSON.stringify({ about: 'Ours', mood: 'good', comments: [{ ...one(1), seen: ['Bob'] }] })
    const next = JSON.parse(changed(text, (all) => void all.push(one(2))))
    expect(next).toMatchObject({ about: 'Ours', mood: 'good', comments: [{ n: 1, seen: ['Bob'] }, { n: 2 }] })
    expect(changed(text, () => false)).toBe(undefined)
    expect(changed(undefined, (all) => void all.push(one(1)))).toMatch(/^\{\n {2}"about": "What was said about this change[^]*\n\}\n$/)
  })

  it('is not written while it cannot be read, and says why', () => {
    for (const [text, why] of [['{"comments": [', 'It is no JSON: '], ['{"comments": 3}', 'It has no list of comments'], ['[]', 'It has no list of comments'], ['{\n<<<<<<< HEAD\n', 'Two versions of it are to be merged by hand']]) {
      expect(commentsOf(text)).toEqual({ list: [], wrong: expect.stringContaining(why) })
      expect(() => changed(text, () => {})).toThrow(`so nothing was written there. ${why}`)
    }
  })
})

describe('how a comment stands', () => {
  const stands = (more) => stateOf(commentsOf(fileWith(one(1, more))).list[0])
  const said = (n, agent) => ({ by: agent ? 'Writer' : 'Ada', agent, at: at(n), text: 'x' })

  it('is open, sent, answered, open again after a word more, and done', () => {
    expect([stands({}), stands({ sent: at(1) }), stands({ sent: at(2), answers: [said(3, true)] }), stands({ sent: at(2), answers: [said(3, true), said(4)] }), stands({ sent: at(5), answers: [said(3, true), said(4)] }), stands({ done: at(6) })])
      .toEqual(['open', 'sent', 'answered', 'open', 'sent', 'done'])
  })

  it('is open again once its words were changed after it was sent, and answered also where nobody sent it', () => {
    expect([stands({ at: at(4), sent: at(2) }), stands({ answers: [said(3, true)] })]).toEqual(['open', 'answered'])
    expect(those(commentsOf(fileWith(one(1), one(2, { sent: at(3) }), one(3, { done: at(4) }))).list, 'open', 'sent').map(({ n }) => n)).toEqual([1, 2])
  })
})

describe('comments in a project', () => {
  const NAME = 'save-several-addresses'
  const FILE = `openspec/changes/${NAME}/comments.json`
  const ON = { file: 'specs/accounts/spec.md', requirement: 'Saved addresses', words: 'several addresses', before: 'The system SHALL keep ', after: ' for an account.' }
  let world
  let desk
  const stand = () => desk.stand(desk.changes.get(NAME))
  const inFile = () => JSON.parse(world.text(FILE)).comments
  beforeAll(async () => {
    world = shopWorld()
    world.git('config', 'user.name', 'Ada')
    desk = new Desk(world.bridge)
    await desk.begin(world.project)
  })
  afterAll(() => world.end())

  it('stand in the folder of the change, with the name that git has for the person', async () => {
    expect([desk.comments.of(NAME), stand().word]).toEqual([{ list: [], wrong: '' }, 'Ready to build'])
    expect(await desk.comments.add(NAME, { ...ON, text: ' How many? ' })).toBe(1)
    expect(inFile()).toEqual([{ n: 1, ...ON, by: 'Ada', at: expect.stringMatching(/^2\d{3}-.*Z$/), text: 'How many?' }])
    expect(await desk.comments.add(NAME, { file: 'proposal.md', text: 'Why now?' })).toBe(2)
    expect(inFile()[1]).toEqual({ n: 2, file: 'proposal.md', by: 'Ada', at: expect.any(String), text: 'Why now?' })
    expect(desk.comments.isYours(desk.comments.one(NAME, 1))).toBe(true)
  })

  it('leave the change as it was, and say that it is not ready to build', async () => {
    const before = desk.changes.get(NAME)
    await desk.look()
    expect(desk.changes.get(NAME)).toBe(before)
    expect([...before.texts.keys()]).not.toContain('comments.json')
    expect(stand()).toMatchObject({ group: 'waits', lamp: 'hollow-red', word: 'Commented', next: '2 to send', key: 'send', says: '2 comments on it are not sent yet.' })
    expect([...desk.tree.left]).toContain(`changes/${NAME}/comments.json`)
  })

  it('wait for an answer once they were sent, and stand as answered with all of them', async () => {
    await desk.comments.sent(NAME, [1, 2, 9])
    desk.turned()
    expect(stand()).toMatchObject({ group: 'written', word: 'Commented', next: 'no answer yet', key: 'again', says: '2 comments on it have no answer yet.' })
    await desk.comments.answer(NAME, 1, 'Up to ten.', 'Writer')
    desk.turned()
    expect(stand().says).toBe('1 comment on it has no answer yet.')
    await desk.comments.answer(NAME, 2, 'People asked for it.', 'Writer')
    desk.turned()
    expect(stand()).toMatchObject({ group: 'waits', lamp: 'green', word: 'Answered', key: 'ready', says: 'Both comments on it have an answer. Nothing is wrong by OpenSpec’s rules.' })
    expect(desk.comments.one(NAME, 1).answers).toMatchObject([{ by: 'Writer', agent: true, text: 'Up to ten.' }])
  })

  it('go on with a word more, and are done when the person says so', async () => {
    await desk.comments.say(NAME, 1, 'Make it five')
    desk.turned()
    expect([stand().next, desk.comments.one(NAME, 1).answers.at(-1)]).toEqual(['1 to send', { by: 'Ada', agent: false, at: expect.any(Number), text: 'Make it five' }])
    await desk.comments.close(NAME, [1, 2])
    desk.turned()
    expect([stand().word, those(desk.comments.of(NAME).list, 'done').length]).toEqual(['Ready to build', 2])
    await desk.comments.again(NAME, 2)
    desk.turned()
    expect(stand().word).toBe('Answered')
    await desk.comments.say(NAME, 1, 'Or four')
    expect(stateOf(desk.comments.one(NAME, 1))).toBe('open')
    await expect(desk.comments.say(NAME, 7, 'x')).rejects.toThrow('There is no comment 7 on this change any more.')
  })

  it('are to be sent again once they say something else, whatever the clock of the other computer says', async () => {
    await desk.comments.sent(NAME, [1])
    expect(stateOf(desk.comments.one(NAME, 1))).toBe('sent')
    await desk.comments.edit(NAME, 2, 'Why now, and not later?')
    const ahead = inFile()
    ahead[0].answers.push({ by: 'Bob', at: new Date(Date.now() + 3_600_000).toISOString(), text: 'Four is few' })
    world.put(FILE, JSON.stringify({ comments: ahead }))
    await desk.look()
    expect(stateOf(desk.comments.one(NAME, 1))).toBe('open')
    await desk.comments.sent(NAME, [1])
    expect(stateOf(desk.comments.one(NAME, 1))).toBe('sent')
    await desk.comments.answer(NAME, 1, 'Four it is.', 'Writer')
    expect(stateOf(desk.comments.one(NAME, 1))).toBe('answered')
  })

  it('of two windows and an agent are all there, though each knew the file as it was before', async () => {
    const other = new Desk(world.bridge)
    await other.begin(world.project)
    const before = inFile().length
    await Promise.all([desk.comments.add(NAME, { ...ON, text: 'From here' }), other.comments.add(NAME, { ...ON, text: 'From there' }), other.comments.answer(NAME, 2, 'Now, as asked.', 'Writer'), desk.comments.close(NAME, [1])])
    const all = inFile()
    expect(all.map(({ n }) => n)).toEqual([1, 2, 3, 4])
    expect([all.length - before, all[0].done !== undefined, all[1].answers.at(-1).text, all.slice(2).map(({ text }) => text).toSorted()]).toEqual([2, true, 'Now, as asked.', ['From here', 'From there']])
  })

  it('that nobody got to see are taken away, and the file with the last of them', async () => {
    world.remove(FILE)
    await desk.look()
    const n = await desk.comments.add(NAME, { ...ON, text: 'Never mind' })
    await desk.comments.add(NAME, { ...ON, text: 'Neither' })
    await desk.comments.remove(NAME, n)
    expect(inFile().map(({ text }) => text)).toEqual(['Neither'])
    await desk.comments.remove(NAME, n + 1)
    expect([world.text(FILE), desk.comments.of(NAME).list]).toEqual([null, []])
  })

  it('are left alone while their file cannot be read, and the change goes its way', async () => {
    world.put(FILE, '{ "comments": [')
    await desk.look()
    expect([desk.comments.of(NAME).wrong, stand().word]).toEqual([expect.stringMatching(/^It is no JSON/), 'Ready to build'])
    await expect(desk.comments.add(NAME, { ...ON, text: 'x' })).rejects.toThrow('cannot be read, so nothing was written there')
    expect(world.text(FILE)).toBe('{ "comments": [')
    world.remove(FILE)
  })

  it('of long passages are on the first of it', async () => {
    const long = 'word '.repeat(400).trim()
    await desk.comments.add(NAME, { ...ON, words: long, text: 'Too long' })
    const [{ words, after }] = inFile()
    expect([words.length, after]).toEqual([1000, long.slice(1000, 1060)])
  })
})

describe('words that were marked', () => {
  const TEXT = 'The system SHALL take a discount code only before its last day and while it has uses left. An order keeps its total.'
  const mark = (words, text = TEXT, nth = 0) => {
    let from = -1
    for (let i = 0; i <= nth; i++) from = text.indexOf(words, from + 1)
    return wordsAt(text, from, from + words.length)
  }
  const found = (marked, text) => {
    const place = placeOf(marked, text)
    return place && [place.how, text.slice(place.from, place.to)]
  }

  it('are kept with what stands around them', () => {
    expect(mark('before its last day')).toEqual({ words: 'before its last day', before: 'The system SHALL take a discount code only ', after: ' and while it has uses left. An order keeps its total.' })
  })

  it('are found again however lines break, and whatever marks or capitals the text has now', () => {
    const marked = mark('before its last day')
    expect(found(marked, TEXT)).toEqual(['same', 'before its last day'])
    expect(found(marked, `Said first.\n\n${TEXT.replace('before its', 'before\n  its').replace('last day', '**last** `day`')}`)).toEqual(['same', 'before\n  its **last** `day'])
    expect(found(marked, TEXT.toUpperCase())).toEqual(['same', 'BEFORE ITS LAST DAY'])
  })

  it('are those that stood there, where the text has them more than once', () => {
    const text = 'A code ends. The code is refused. Another code comes, and the code is kept.'
    for (const nth of [0, 1, 2, 3]) {
      const place = placeOf(mark('code', text, nth), `Once more, a code is a code. ${text}`)
      expect(`Once more, a code is a code. ${text}`.slice(0, place.from).split('code').length - 1).toBe(nth + 2)
    }
    expect(found(mark('code', 'a code'), 'decoded, and a code')).toEqual(['same', 'code'])
    expect(placeOf(mark('code', 'a code'), 'decoded, and a code').from).toBe(15)
  })

  it('give way to what stands between what was around them', () => {
    const marked = mark('before its last day')
    expect(found(marked, TEXT.replace('before its last day', 'up to the end of its last day, by the shop’s clock,'))).toEqual(['other', 'up to the end of its last day, by the shop’s clock'])
    expect(found(marked, TEXT.replace('only before its last day', 'until the evening of its last day').replace('has uses left', 'was not used up'))).toEqual(['other', 'until the evening of its last day'])
  })

  it('are gone with their place still known, where nothing took it', () => {
    const marked = mark('before its last day')
    const text = TEXT.replace(' before its last day', '')
    const spot = text.indexOf(' and while') // right after the word before
    expect(placeOf(marked, text)).toEqual({ from: spot, to: spot, how: 'gone' })
  })

  it('at the beginning or the end of a text are found by the other side', () => {
    expect(found(mark('The system SHALL take'), TEXT.replace('The system SHALL take', 'The shop SHALL accept'))).toEqual(['other', 'The shop SHALL accept'])
    expect(found(mark('keeps its total.'), TEXT.replace('keeps its total.', 'never changes what it cost.'))).toEqual(['other', 'never changes what it cost'])
  })

  it('go by one side where the other is another too, and not beyond the sentence', () => {
    expect(found(mark('before its last day'), 'The system SHALL take a discount code only on weekdays. It says so.\nAnd more.')).toEqual(['other', 'on weekdays'])
    expect(found(mark('before its last day'), 'Nothing was said. Codes count all year and while it has uses left. An order keeps its total.')).toEqual(['other', 'Codes count all year'])
  })

  it('are not found where the text has nothing of it any more', () => {
    expect(placeOf(mark('before its last day'), 'The invoice lists the tax of each rate.')).toBe(null)
    expect([placeOf({ words: '' }, TEXT), placeOf({ words: '—' }, TEXT), placeOf(mark('before its last day'), '')]).toEqual([null, null, null])
  })

  it('may be in any writing, with letters of two places each', () => {
    const text = 'Сумма заказа 𝒜𝒷 равна 20 € за İstanbul, и 割引コードは有効期限まで使えます。'
    for (const words of ['𝒜𝒷', '20 €', 'İstanbul', '有効期限']) expect(found(mark(words, text), `… ${text}`)).toEqual(['same', words])
  })

  it('are found in the file too, where links, pictures and the words of OpenSpec’s headings are no words', () => {
    const text = seen('### Requirement: Valid codes\n<!-- not for readers -->\nIt [takes a code](https://example.com/code) once. ![A code](code.png)\n\n#### Scenario: Too late\n- **WHEN** a code is old\n\n- [x] 1.1 Take a code\n')
    expect(new Letters(text).all).toBe('validcodesittakesacodeoncetoolatewhenacodeisold11takeacode')
    expect(lineAt(text, placeOf({ words: 'a code', before: 'When ', after: ' is old' }, text).from)).toBe(6)
  })

  // Every few words of every file of the shop, marked and found again in the same file, and once something new stands before.
  it('are found in all that the shop’s changes say', () => {
    let n = 0
    for (const [name, change] of Object.entries(CHANGES)) {
      for (const text of Object.values(changeFiles(change, 0))) {
        const words = [...text.matchAll(/[\p{L}\p{N}]+(?:[ ,]+[\p{L}\p{N}]+){0,3}/gu)]
        for (const { 0: some, index } of words.filter((_, i) => i % 3 === 0)) {
          const marked = wordsAt(text, index, index + some.length)
          expect({ name, some, ...placeOf(marked, text) }).toEqual({ name, some, from: index, to: index + some.length, how: 'same' })
          expect(placeOf(marked, `Something new.\n\n${text}`).from).toBe(index + 16)
          n++
        }
      }
    }
    expect(n).toBeGreaterThan(150)
  })
})
