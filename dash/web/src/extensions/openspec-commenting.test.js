// The page of the OpenSpec extension while somebody says something about a change: they mark words and write on a card, see
// it in the list beside the page, send it, read the answers and what is different since, and say that it is done.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { commentsOf } from '../../../extensions/openspec/ai/comments.js'
import { Desks } from '../../../extensions/openspec/ai/desks.js'
import { writingOf } from '../../../extensions/openspec/ai/writing.js'
import { again, asked, besides, change, mark, onShop, open, rows, settled, tab, tabs, world } from './openspec-hands.js'
import { $, $$, app, button, drawn, emit, forge, item, key, nameless, press, type, until, words } from './page-app.js'

vi.mock('../../../internal/extensions/kit/forge-kit.js', async () => ({ forge: (await import('./page-app.js')).forge }))
onShop()

const NAME = 'add-discount-codes'
const FILE = `openspec/changes/${NAME}/comments.json`
let tools
beforeEach(() => (tools = { ...writingOf(new Desks()), ...commentsOf(new Desks()) }))

const inFile = () => JSON.parse(world.text(FILE) ?? '{"comments":[]}').comments
const sent = () => forge.chat.send.mock.calls.map(([fields]) => fields)
const main = () => words($('#main-key'))
const line = () => words($('.top-line p'))
const marks = () => $$('#reading mark').map((el) => [el.dataset.n ?? '', el.dataset.state, words(el)].join(' '))
const opens = async () => {
  await open({ before: (shop) => shop.git('config', 'user.name', 'Ada') })
  await change(NAME)
}
// says writes a comment on some words, from the key beside them to the card.
const says = async (on, text) => {
  await mark(on)
  press($('#comment-key'))
  await drawn()
  await type($('#comment'), text)
  await key($('#comment'), 'Enter', { ctrlKey: true })
  await until(() => expect($('#comment-card')).toBe(null))
  await settled()
}
// writes has the Writer use a tool, and the page hear of it as the app tells it.
const writes = async (tool, input) => {
  const answer = await tools[tool]({ change: NAME, ...input }, { ...world.bridge, by: 'Writer', talk: 't1' })
  for (const name of ['steps', 'writer']) await emit('store.changed', { key: name, scope: 'project' })
  await again()
  return answer
}
const turn = async (running) => {
  await emit('chat.changed', { chat: 'writer', talk: 't1', running, at: Date.now() + 1000, project: world.root })
  await settled()
}
const ROUND = { spec: 'orders', name: 'Order total', text: 'The total of an order SHALL be the sum of price times count over its items less the percentage of its discount code. It is rounded to cents once, on the total.', scenarios: [{ name: 'Rounded once', when: 'an order of 3 shirts of 19.99 has a code of 10%', then: 'its total is 53.97' }] }

describe('a comment', () => {
  it('begins with marked words and the key beside them, and stands in the folder of the change', async () => {
    await opens()
    await mark('end of its last day')
    expect([words($('#comment-key')), $('#comment-key').dataset.keys]).toEqual(['Comment', 'M'])
    press($('#comment-key'))
    await until(() => expect(document.activeElement.id).toBe('comment'))
    expect([$('#comment').getAttribute('aria-label'), marks(), nameless(), $('#comment-key')]).toEqual(['Your comment on “end of its last day”', [' new end of its last day'], [], null])
    await type($('#comment'), 'Until which hour?')
    press('Comment', $('#comment-card'))
    await until(() => expect(inFile()).toHaveLength(1))
    await settled()
    expect(inFile()[0]).toMatchObject({ n: 1, file: 'specs/discounts/spec.md', requirement: 'Valid codes', words: 'end of its last day', by: 'Ada', text: 'Until which hour?' })
    expect([marks(), $('#comment-card'), words($('.pill')), line(), main()]).toEqual([['1 open end of its last day'], null, 'Commented', '1 comment on it is not sent yet. Written today.', 'Send 1 to the Writer'])
    expect(asked('open')).toEqual([{ panel: 'comments' }])
    expect(words(button('Comments, 1', $('.head-row')))).toBe('1')
  })

  it('is put away with Escape and still there the next time, and gone with Cancel', async () => {
    await mark('Order total')
    await key(document.body, 'm')
    await type($('#comment'), 'Round it once')
    await key($('#comment'), 'Escape')
    expect([$('#comment-card'), document.activeElement.dataset.requirement]).toEqual([null, 'Order total'])
    await mark('percentage of its discount code')
    press($('#comment-key'))
    await drawn()
    expect($('#comment').value).toBe('Round it once')
    press('Cancel', $('#comment-card'))
    await mark('percentage of its discount code')
    press($('#comment-key'))
    await drawn()
    expect($('#comment').value).toBe('')
    press('Cancel', $('#comment-card'))
    await drawn()
    expect(inFile()).toHaveLength(1)
  })

  it('may be written with the keys alone: M, the arrows, Enter', async () => {
    const own = $('.req[data-requirement="Order total"]')
    own.focus()
    await key(own, 'm')
    expect([String(getSelection()), $('#reading').hasAttribute('data-walks'), words($('#aloud'))]).toEqual(['Order total', true, 'Arrows go from word to word, with Shift they take more. Enter writes a comment, Escape ends it.'])
    await key($('#reading'), 'ArrowRight')
    await key($('#reading'), 'ArrowRight', { shiftKey: true })
    expect([String(getSelection()).trim(), words($('#aloud'))]).toEqual(['The total', 'The total'])
    await key($('#reading'), 'Enter')
    await until(() => expect(document.activeElement.id).toBe('comment'))
    expect(words($('#comment-card .on'))).toBe('On “The total”')
    await key($('#comment'), 'Escape')
    await key($('#reading'), 'm')
    await key($('#reading'), 'Escape')
    expect([getSelection().isCollapsed, $('#reading').hasAttribute('data-walks')]).toEqual([true, false])
  })

  it('may be on the proposal or on a task as well, and shows in its tab', async () => {
    await tab('Tasks')
    await says('Round once, to cents', 'Say where')
    expect([inFile()[1].file, inFile()[1].requirement, marks()]).toEqual(['tasks.md', undefined, ['2 open Round once, to cents']])
    await tab('Requirements')
    expect(marks()).toEqual(['1 open end of its last day'])
    expect([line(), main()]).toEqual(['2 comments on it are not sent yet. Written today.', 'Send 2 to the Writer'])
  })

  it('leaves the page free in a narrow window, where the list would lie over it', async () => {
    const { innerWidth: was } = window
    window.innerWidth = 800
    const all = asked('open').length
    await says('SPRING10 is entered the day after', 'In which zone?')
    expect([inFile().length, asked('open').length - all, main()]).toEqual([3, 0, 'Send 3 to the Writer'])
    press('Comments, 3', $('.head-row'))
    await until(() => expect(asked('open').slice(all)).toEqual([{ panel: 'comments' }]))
    window.innerWidth = was
  })
})

describe('the list beside the page', () => {
  let list
  const own = (n) => $$('.comment', list.el).find((el) => words($('.pin', el)) === String(n))

  it('has each with its words, and who said it, and brings it into sight', async () => {
    await opens()
    await says('end of its last day', 'Until which hour?')
    await tab('Tasks')
    await says('Round once, to cents', 'Say where')
    list = await besides()
    expect($$('.comment', list.el).map((el) => [words($('.pin', el)), words($('.on', el)), words($('.says', el)), words($('.by > span', el))])).toEqual([['1', 'On “end of its last day”', 'Until which hour?', 'You, just now'], ['2', 'On “Round once, to cents”', 'Say where', 'You, just now']])
    expect([app.badge, words($('footer', list.el))]).toEqual(['2', 'Send 2 to the WriterCopy It changes the files and answers each one. Comments are kept in the change’s folder: once it is pushed, others see them too.'])
    press($('.pin', own(1)))
    await until(() => expect(own(1).hasAttribute('data-at')).toBe(true))
    expect([words($('.tabs [aria-selected="true"]')), $('#reading mark').hasAttribute('data-at')]).toEqual(['Requirements3', true])
  })

  it('has one changed, or taken away, as long as nobody got to see it', async () => {
    press('More', own(1))
    item('Change what it says').run()
    await drawn()
    expect($('#said-more').value).toBe('Until which hour?')
    await type($('#said-more'), 'Until which hour, and where?')
    await key($('#said-more'), 'Enter', { ctrlKey: true })
    await until(() => expect(words($('.says', own(1)))).toBe('Until which hour, and where?'))
    press('More', own(2))
    item('Take it away').run()
    await until(() => expect($$('.comment', list.el)).toHaveLength(1))
    expect(inFile().map(({ n, text }) => [n, text])).toEqual([[1, 'Until which hour, and where?']])
  })

  it('sends them to the Writer from there, and the chat stays behind it', async () => {
    press('Send 1 to the Writer', list.el)
    await until(() => expect(inFile()[0].sent).toBeTruthy())
    expect(sent()).toEqual([{ chat: 'writer', talk: null, behind: true, text: 'Here is a comment on “Add discount codes”. Change what it asks for, and answer it by its number.\n\n1. On “end of its last day” (“Valid codes”, openspec/changes/add-discount-codes/specs/discounts/spec.md:4)\n   Until which hour, and where?' }])
    await turn(true)
    await until(() => expect(words($('footer', list.el))).toBe('The Writer goes through the comment, and answers here.'))
    expect([line(), main()]).toEqual(['The Writer goes through the comment on it. Written today.', 'Open the chat'])
  })

  it('has the answer under it, and a word more opens it again', async () => {
    expect(await writes('comments', {})).toContain('1 comment on add-discount-codes waits for an answer.')
    expect(await writes('answer', { comment: 1, text: 'Until **midnight** in the shop.' })).toBe('Comment 1 has your answer. None waits for one any more. The person reads your answers beside the change, so do not say them again.')
    await turn(false)
    await until(() => expect(words($('.answer', own(1)))).toMatch(/^Writer just nowUntil midnight in the shop\.$/))
    expect([words($('.pill')), line(), main(), marks(), words($('footer', list.el))]).toEqual(['Answered', 'The comment on it has an answer. Nothing is wrong by OpenSpec’s rules. Written today.', 'It is ready', ['1 answered end of its last day'], 'It is answered. Say more under it, or say that the change is ready.'])
    press('Say more', own(1))
    await type($('#said-more'), 'Put that into it')
    press('Say it', list.el)
    await until(() => expect(main()).toBe('Send 1 to the Writer'))
    expect(inFile()[0].answers.map(({ by, agent, text }) => [by, !!agent, text])).toEqual([['Writer', true, 'Until **midnight** in the shop.'], ['Ada', false, 'Put that into it']])
  })

  it('has one done that nobody has to go through, and shows those on demand', async () => {
    press('It is done', own(1))
    await until(() => expect($$('.comment', list.el)).toHaveLength(0))
    expect([words($('.pill')), app.badge, marks()]).toEqual(['Ready to build', null, []])
    press('Show the one that is done', list.el)
    expect(own(1).dataset.state).toBe('done')
    press('Open it again', own(1))
    await until(() => expect(words($('.pill'))).toBe('Commented'))
    list.close()
  })

  it('gives them to any other agent, with how it answers, where no Writer is', async () => {
    list = await besides()
    press('Copy', $('footer', list.el))
    await until(() => expect(words($('footer', list.el))).toContain('One has no answer yet.'))
    const [{ text }] = asked('copy')
    expect(text).toMatch(/^There is a comment on the OpenSpec change “Add discount codes”, in openspec\/changes\/add-discount-codes\. Change what it asks for in the files there, then answer it in openspec\/changes\/add-discount-codes\/comments\.json: put \{"by": "your name", "agent": true/)
    expect(text).toContain('Writer answered:\n   Until **midnight** in the shop.\n   Then I said:\n   Put that into it')
    expect(line()).toBe('1 comment on it has no answer yet. Written today.')
    list.close()
  })
})

describe('what is different since the comments were sent', () => {
  const how = () => $('fd-segmented.how')
  const lines = () => $$('#reading .req-line').map(words)

  it('shows by itself once there is anything, word by word, and what is as it was goes in a line', async () => {
    await opens()
    await says('percentage of its discount code', 'Round once, on the total.')
    press($('#main-key'))
    await until(() => expect(inFile()[0].sent).toBeTruthy())
    await turn(true)
    expect([how().value, how().options.map(({ title }) => title)]).toEqual(['what', ['What changes', 'As it will read']])
    await writes('requirement', { ...ROUND, does: 'changes' })
    expect([how().value, how().options.map(({ title }) => title)]).toEqual(['since', ['Since your comments', 'What changes', 'As it will read']])
    expect(words($('#reading .lead'))).toBe('This is what is different since you sent your comments, just now.')
    const own = $('.req[data-requirement="Order total"]')
    expect([$$('ins', own).map(words), $$('.cases [data-how="new"]', own).map((el) => words($('h4', el)))]).toEqual([['. It is', 'once, on the total'], ['Rounded once']])
    expect(lines()).toEqual(['Valid codesNewas it was', 'One code per orderNewas it was'])
    expect($$('.tabs .dot').map((el) => [el.parentElement.dataset.tab, el.getAttribute('aria-label')])).toEqual([['what', 'different since your comments']])
  })

  it('is there in the papers and the tasks too', async () => {
    await writes('write', { file: 'tasks.md', old: '- [ ] 2.2 Round once, to cents\n', text: '- [ ] 2.2 Round once, on the total\n- [ ] 2.3 Show both sums\n' })
    expect(tabs()).toEqual(['Requirements3', 'Proposal', 'Design', 'Tasks0/8'])
    expect($$('.tabs .dot').map((el) => el.parentElement.dataset.tab)).toEqual(['what', 'tasks'])
    await tab('Tasks')
    expect($$('.tasks [data-how]:not([data-how="same"])').map((el) => [el.dataset.how, words($('.aloud', el)), $$('ins', el).map(words)])).toEqual([['other', 'Changed, To do:', ['on the total']], ['new', 'New, To do:', ['Show both sums']]])
    await tab('Design') // nothing is different there, and no choice
    expect(how()).toBe(null)
  })

  it('opens what stands in a line, and turns to the other ways and back', async () => {
    await tab('Requirements')
    press($$('#reading .req-line')[0])
    await drawn()
    expect([lines(), document.activeElement.dataset.requirement, words($('.req[data-requirement="Valid codes"] .note'))]).toEqual([['One code per orderNewas it was'], 'Valid codes', 'as it was'])
    await key(document.body, 'c')
    expect([how().value, lines(), $$('.req').length]).toEqual(['what', [], 3])
    await key(document.body, 'c')
    expect(how().value).toBe('after')
    await key(document.body, 'c')
    expect(how().value).toBe('since')
    await tab('Tasks')
    await key(document.body, 'c')
    expect([how().options.map(({ title }) => title), $$('.tasks ins')]).toEqual([['Since your comments', 'As it is'], []])
  })

  it('holds over a restart, and when somebody else changed the files in between', async () => {
    world.put(`openspec/changes/${NAME}/specs/discounts/spec.md`, world.text(`openspec/changes/${NAME}/specs/discounts/spec.md`).replace('with the reason', 'and say why'))
    await emit('project.changed', null)
    await emit('project.changed', world.project)
    await settled()
    expect([words($('.tabs [aria-selected="true"]')), how().value]).toEqual(['Tasks0/8', 'what']) // where they were, and as they had turned it
    await tab('Requirements')
    await key(document.body, 'c')
    await key(document.body, 'c')
    expect([how().value, $$('.req[data-requirement="Valid codes"] ins').map(words), lines()]).toEqual(['since', ['and say why'], ['One code per orderNewas it was']])
  })

  it('goes once all is done, and the change is ready to build', async () => {
    await writes('answer', { comment: 1, text: 'It is rounded once.' })
    await turn(false)
    expect(rows().find((row) => row.startsWith('Add discount codes'))).toBe('Add discount codes | answered | discounts, orders')
    press('It is ready')
    await until(() => expect(main()).toBe('Build it'))
    expect([how().options.map(({ title }) => title), marks(), inFile()[0].done !== undefined]).toEqual([['What changes', 'As it will read'], [], true])
    expect((await world.bridge.store.get({ key: 'sent', scope: 'project' })).value).toEqual({})
  })
})

describe('a page that only reads', () => {
  it('shows what was said, and takes nothing down', async () => {
    await opens()
    await says('end of its last day', 'Until which hour?')
    window.page.readOnly = true
    try {
      await change('save-several-addresses')
      await change(NAME)
      expect([marks(), $('#main-key').disabled]).toEqual([['1 open end of its last day'], true])
      getSelection().selectAllChildren($('.req p'))
      document.dispatchEvent(new Event('selectionchange'))
      await new Promise((done) => setTimeout(done, 200))
      expect($('#comment-key')).toBe(null)
      await key(document.body, 'm')
      expect($('#comment-card')).toBe(null)
    } finally {
      window.page.readOnly = false
      getSelection().removeAllRanges()
    }
  })
})
