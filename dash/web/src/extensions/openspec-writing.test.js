// The page of the OpenSpec extension while its Writer writes: a new change from the person's words, the questions that it
// waits with, what goes along to the chat, and what was written taken back. The tools are the Writer's own.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Desks } from '../../../extensions/openspec/ai/desks.js'
import { writingOf } from '../../../extensions/openspec/ai/writing.js'
import { again, change, column, groups, heading, onShop, open, rows, settled, show, tabs, world } from './openspec-hands.js'
import { $, $$, app, button, drawn, emit, forge, item, key, nameless, press, type, until, words } from './page-app.js'

vi.mock('../../../internal/extensions/kit/forge-kit.js', async () => ({ forge: (await import('./page-app.js')).forge }))
onShop()

let tools
beforeEach(() => (tools = writingOf(new Desks())))

const said = (what) => forge.chat[what].mock.calls.map(([fields]) => fields)
const dialog = () => $('dialog.new-change')
// turn is the app saying that the agent of a talk began to answer there, or ended.
const turn = async (talk, running = true, at = Date.now() + 1000) => {
  await emit('chat.changed', { chat: 'writer', talk, running, at, project: world.root })
  await settled()
}
// writes has the Writer use a tool in a talk. The page hears of it as the app tells it: the store first, then the files.
const writes = async (tool, input, talk = 't1') => {
  const answer = await tools[tool](input, { ...world.bridge, by: 'Writer', talk })
  for (const name of ['steps', 'writer']) await emit('store.changed', { key: name, scope: 'project' })
  await again()
  return answer
}
const WORDS = 'People ask by mail where their order is.\nThey should get a mail once it is sent.'
const WHY = '# Proposal\n\n## Why\n\nPeople ask by mail where their order is.\n\n## What Changes\n\n- A mail goes out once an order is sent.\n'
const MAIL = { change: 'mail-when-sent', spec: 'mails', name: 'Mail when sent', text: 'The system SHALL send a mail once an order is on its way.', scenarios: [{ name: 'Sent today', when: 'an order is handed to the carrier', then: 'the person gets a mail with its number' }], purpose: 'Which mails go out to the person who ordered.' }
const TO_WHOM = { change: 'mail-when-sent', questions: [{ question: 'Who gets a mail for a gift?', about: 'A gift goes to another address.', spec: 'mails', options: [{ title: 'Who ordered it', about: 'It stays a surprise.' }, { title: 'Who gets it' }] }] }

describe('a new change', () => {
  // asks for one with the page's own dialog. The talk begins while the words are on their way, as it does in the app.
  const asksFor = async (text, talk = 't1') => {
    press('New change')
    await type($('#new-words'), text)
    await key($('#new-words'), 'Enter', { ctrlKey: true })
    await until(() => expect(forge.chat.send).toHaveBeenCalled())
    await turn(talk)
    await until(() => expect(dialog()).toBe(null))
  }

  it('begins with the words of the person. What was open has nothing to do with it', async () => {
    await open({ context: { change: 'add-discount-codes' } })
    await until(() => expect(app.about).toMatchObject({ items: [{ id: 'open', title: 'Add discount codes' }], talk: null }))
    press('New change')
    expect([button('Write it with AI').disabled, nameless(), $$('.new-change label').map(words)]).toEqual([true, [], ['What should be different, and why?', 'Its name, which is its folder too']])
    expect(document.activeElement.id).toBe('new-words')
    press('Close', dialog())
    let sent = null
    forge.chat.send.mockImplementationOnce(async () => void (sent = app.about))
    await asksFor(WORDS)
    expect(said('send')).toEqual([{ chat: 'writer', text: WORDS, talk: null }])
    expect(sent).toEqual({ chat: 'writer', items: [], asks: [], talk: null })
    expect(document.activeElement.id).toBe('main-key') // the way to the chat, where the answer comes
  })

  it('stands there without a name while the Writer reads, in the list too', async () => {
    expect([heading(), words($('.head-row .mono')), words($('.pill')), column()]).toEqual(['A new change', 'no name yet', 'Being written', 'In your wordsPeople ask by mail where their order is. They should get a mail once it is sent.'])
    expect(rows().at(-2)).toBe('People ask by mail where their order is. | at work | no name yet')
    expect(words($('.steps [aria-current]'))).toBe('Writeat work')
    press($('#main-key'))
    expect(said('open')).toEqual([{ chat: 'writer', talk: 't1' }])
    await until(() => expect(app.about).toMatchObject({ items: [], talk: 't1' }))
  })

  it('is the same page under its name, once that is there, and grows with each thing that is written', async () => {
    $('#main-key').focus()
    await writes('write', { change: 'mail-when-sent', file: 'proposal.md', text: WHY })
    expect([heading(), words($('.head-row .mono')), words($('.top-line p'))]).toEqual(['Mail when sent', 'mail-when-sent', 'The proposal is there. Still to come: what it does to the specs and its tasks. Written today.'])
    expect([document.activeElement.id, words($('#main-key')), window.page.trail.some(({ shown }) => shown.kind === 'begun')]).toEqual(['main-key', 'Open the chat', false])
    expect(rows().filter((row) => /Mail when sent|no name yet/.test(row))).toEqual(['Mail when sent | at work | no spec yet'])
    expect(words($('#reading [data-works]'))).toBe('The Writer is at work on it. Still to come: what it does to the specs and its tasks.')
    await writes('requirement', MAIL)
    expect($$('.req').map((el) => [el.dataset.requirement, el.hasAttribute('data-found')])).toEqual([['Mail when sent', true]])
    expect(app.about).toMatchObject({ items: [{ id: 'open', title: 'Mail when sent' }], talk: 't1' })
  })

  it('is told to the chat as it stands', async () => {
    await until(() => expect(app.about.items[0].text).toMatch(/^The OpenSpec change “Mail when sent”, in openspec\/changes\/mail-when-sent\. Being written, at work\.[^]*mails[^]*Mail when sent/))
  })

  it('can be another one at the same time, and they do not mix', async () => {
    await turn('t1')
    await asksFor('A receipt as a file', 't2')
    await writes('write', { change: 'receipt-as-a-file', file: 'proposal.md', text: '## Why\n\nA receipt is needed for taxes.\n' }, 't2')
    expect(heading()).toBe('Receipt as a file')
    await writes('write', { change: 'mail-when-sent', file: 'tasks.md', text: '- [ ] 1.1 Send the mail\n' }, 't1')
    expect(heading()).toBe('Receipt as a file')
    expect(rows().filter((row) => /at work/.test(row)).toSorted()).toEqual(['Mail when sent | at work | mails', 'Receipt as a file | at work | no spec yet'])
    await turn('t2', false)
    expect([words($('#main-key')), words($('.steps [aria-current]'))]).toEqual(['Go on with the Writer', 'Writeto go on'])
    await until(() => expect(app.about.talk).toBe('t2'))
    await change('mail-when-sent')
    await until(() => expect(app.about.talk).toBe('t1'))
  })

  it('waits in the list for who went elsewhere meanwhile, and a talk about nothing is none', async () => {
    await open()
    press('New change')
    await type($('#new-words'), 'Gifts have a card')
    press('Write it with AI')
    await until(() => expect(forge.chat.send).toHaveBeenCalled())
    window.page.open({ kind: 'spec', id: 'cart' })
    await turn('t3')
    expect(heading()).toBe('cart')
    await key(document.body, '1')
    expect(rows().filter((row) => /no name yet/.test(row))).toEqual(['Gifts have a card | at work | no name yet'])
    await turn('t3', false)
    await turn('t9') // of somebody who wrote in the chat with a spec before them
    expect(rows().filter((row) => /no name yet/.test(row))).toEqual([])
  })

  it('can wait for an answer before it has a name', async () => {
    await open()
    await asksFor('Gifts have a card')
    await writes('ask', { questions: [{ question: 'Who writes what it says?', options: [{ title: 'Who orders' }, { title: 'The shop' }] }] })
    await turn('t1', false)
    expect([groups()[0], rows()[0], words($('#main-key')), words($('#reading .asks'))]).toEqual(['Waits for you3', 'Gifts have a card | asks you | no name yet', 'Answer it', 'This waits for your answer: who writes what it says?'])
    expect(app.about.asks).toEqual([{ talk: 't1', title: 'Who writes what it says?', options: [{ title: 'Who orders' }, { title: 'The shop' }] }])
    await turn('t1')
    expect([rows().at(-2), $('#reading .asks')]).toEqual(['Gifts have a card | at work | no name yet', null])
  })

  it('is there all the same where the app saw the talk only once the Writer had ended, with what it asks', async () => {
    const at = Date.now() - 1000
    await open({ context: { change: 'add-discount-codes' } })
    press('New change')
    await type($('#new-words'), WORDS)
    press('Write it with AI')
    await until(() => expect(forge.chat.send).toHaveBeenCalled())
    await writes('write', { change: 'mail-when-sent', file: 'proposal.md', text: WHY })
    await writes('ask', TO_WHOM)
    expect(heading()).toBe('Add discount codes')
    await Promise.all([turn('t1', true, at), turn('t1', false)])
    await until(() => expect(dialog()).toBe(null))
    expect([heading(), words($('#main-key')), words($('.steps [aria-current]'))]).toEqual(['Mail when sent', 'Answer it', 'Writeasks you'])
    await until(() => expect(app.about).toMatchObject({ talk: 't1', asks: [{ talk: 't1', title: 'Who gets a mail for a gift?' }] }))
  })

  it('stays in the dialog where the words did not go out', async () => {
    await open()
    forge.chat.send.mockRejectedValueOnce(Object.assign(new Error('the app is closing'), { kind: 'unavailable' }))
    press('New change')
    await type($('#new-words'), WORDS)
    press('Write it with AI')
    await until(() => expect(world.bridge.ui.toast).toHaveBeenCalled())
    expect([world.bridge.ui.toast.mock.calls[0][0].title, $('#new-words').value, button('Write it with AI').disabled]).toEqual(['The Writer did not get it', WORDS, false])
    press('Close', dialog())
    expect(dialog()).toBe(null)
  })
})

describe('a change that somebody asks for in the chat itself', () => {
  const PROPOSAL = { change: 'mail-when-sent', file: 'proposal.md', text: WHY }

  it('comes onto the page in place of what was open, and the chat stays in the talk', async () => {
    await open({ context: { change: 'add-discount-codes' } })
    await turn('t1')
    await until(() => expect(app.about.talk).toBe('t1'))
    const tells = vi.spyOn(forge.chat, 'context')
    await writes('write', PROPOSAL)
    await until(() => expect(app.about).toMatchObject({ items: [{ id: 'open', title: 'Mail when sent' }], talk: 't1' }))
    expect([heading(), new Set(tells.mock.calls.map(([{ talk }]) => talk))]).toEqual(['Mail when sent', new Set(['t1'])])
    tells.mockRestore()
    press('Back')
    await drawn()
    expect(heading()).toBe('Add discount codes')
    await writes('requirement', MAIL)
    expect(heading()).toBe('Add discount codes') // it goes along once
    await until(() => expect(app.about.talk).toBe(null))
  })

  it('does so in place of a spec too, and where nothing was there', async () => {
    await open()
    await show({ kind: 'spec', id: 'cart' })
    await turn('t1')
    await writes('write', PROPOSAL)
    expect([heading(), $('#rows [aria-selected="true"]') && words($('#rows [aria-selected="true"] .row-title b'))]).toEqual(['Mail when sent', 'Mail when sent'])
  })

  it('can be one that was there: the talk was about none before', async () => {
    await open({ context: { change: 'add-discount-codes' } })
    await turn('t1')
    await writes('write', { change: 'add-gift-cards', file: 'tasks.md', text: '- [ ] 1.1 Sell a card\n' })
    expect(heading()).toBe('Add gift cards')
    // In a talk about a change, another that was there is only mended along the way, and a new one is what they asked for.
    await turn('t1')
    await writes('write', { change: 'save-several-addresses', file: 'design.md', text: '# Design\n\nAs it is.\n' })
    expect(heading()).toBe('Add gift cards')
    await writes('write', PROPOSAL)
    expect(heading()).toBe('Mail when sent')
  })

  it('does not take the page from who writes on it, and the chat stays in the talk all the same', async () => {
    await open({ context: { change: 'add-discount-codes' } })
    await turn('t1')
    press('Change “One code per order” by hand')
    await drawn()
    await writes('write', PROPOSAL)
    expect([heading(), !!$('#by-hand'), rows().some((row) => row.startsWith('Mail when sent | at work'))]).toEqual(['Add discount codes', true, true])
    press('Cancel')
    await drawn()
    await writes('requirement', MAIL)
    expect(heading()).toBe('Add discount codes')
    await until(() => expect(app.about).toMatchObject({ items: [{ title: 'Add discount codes' }], talk: 't1' }))
  })

  it('waits in the list for who went elsewhere since', async () => {
    await open({ context: { change: 'add-discount-codes' } })
    await turn('t1')
    await change('add-gift-cards')
    await writes('write', PROPOSAL)
    expect(heading()).toBe('Add gift cards')
    await until(() => expect(app.about.talk).toBe(null))
  })
})

describe('a change without the Writer', () => {
  const empties = async (text, name) => {
    press('New change')
    if (text) await type($('#new-words'), text)
    if (name) await type($('#new-name'), name)
    press('Start empty')
    await drawn()
  }

  it('begins with a name from the words, and the words where it asks why', async () => {
    await open()
    press('New change')
    await type($('#new-words'), 'Gifts have a card with a few words')
    expect($('#new-name').placeholder).toBe('gifts-card-few-words')
    press('Start empty')
    await until(() => expect(dialog()).toBe(null))
    await settled()
    expect([heading(), tabs().find((one) => one === 'Proposal')]).toEqual(['Gifts card few words', 'Proposal'])
    expect(world.text('openspec/changes/gifts-card-few-words/proposal.md')).toMatch(/^# Proposal\n\n## Why\n\nGifts have a card with a few words\n\n## What Changes\n/)
    expect(words($('.tabs [aria-selected="true"]'))).toBe('Proposal')
    const field = document.activeElement // it is open as text, at what it asks for next
    expect([field.id, field.value.slice(field.selectionStart, field.selectionEnd)]).toEqual(['hand-text', '<!-- What will be different, as a list: each thing as somebody notices it. -->'])
  })

  it('says what is wrong with a name, and keeps what was typed', async () => {
    await empties('', 'Gift Cards')
    expect(words($('.by-hand [role="alert"]'))).toBe('A name has small letters and figures, with single dashes between them.')
    expect([document.activeElement.id, $('#new-name').getAttribute('aria-describedby')]).toEqual(['new-name', $('.by-hand [role="alert"]').id])
    await type($('#new-name'), 'add-gift-cards')
    expect($('.by-hand [role="alert"]')).toBe(null)
    press('Start empty')
    await until(() => expect(words($('.by-hand [role="alert"]'))).toBe('There is an open change with this name.'))
    press('Close', dialog())
  })

  it('has the files that the project’s own way of working begins with', async () => {
    await open({ before: ({ put }) => {
      put('openspec/config.yaml', 'schema: short\n')
      put('openspec/schemas/short/schema.yaml', 'name: short\nartifacts:\n  - id: pitch\n    generates: pitch.md\n    description: Why we want it\n    template: pitch.md\n    requires: []\napply:\n  requires: [pitch]\n')
      put('openspec/schemas/short/templates/pitch.md', '# Pitch\n\n## Who wants it\n\n<!-- a name -->\n')
    } })
    await empties('', 'gift-card')
    await until(() => expect(dialog()).toBe(null))
    await settled()
    expect(world.text('openspec/changes/gift-card/pitch.md')).toBe('# Pitch\n\n## Who wants it\n\n<!-- a name -->\n')
    expect(words($('.tabs [aria-selected="true"]'))).toBe('Pitch')
  })
})

describe('what the Writer asks', () => {
  it('stands where the answer matters, and leads to the chat', async () => {
    await open()
    await writes('write', { change: 'mail-when-sent', file: 'proposal.md', text: WHY })
    await writes('requirement', MAIL)
    await writes('ask', { ...TO_WHOM, questions: [...TO_WHOM.questions, { question: 'In which language is it?', options: [{ title: 'That of the order' }, { title: 'English' }] }] })
    await change('mail-when-sent')
    expect(words($('section[aria-label="mails"] .asks'))).toBe('This waits for your answer: who gets a mail for a gift?')
    expect($$('.column > .asks').map(words)).toEqual(['This waits for your answer: in which language is it?'])
    expect([groups()[0], rows()[0], words($('#main-key')), words($('.steps [aria-current]'))]).toEqual(['Waits for you3', 'Mail when sent | asks you | mails', 'Answer it', 'Writeasks you'])
    press('who gets a mail for a gift?')
    press($('#main-key'))
    expect(said('open')).toEqual([{ chat: 'writer', talk: 't1' }, { chat: 'writer', talk: 't1' }])
    await until(() => expect(app.about.asks.map(({ talk, title, text, options }) => [talk, title, text, options.length])).toEqual([['t1', 'Who gets a mail for a gift?', 'A gift goes to another address.', 2], ['t1', 'In which language is it?', undefined, 2]]))
  })

  it('goes once the Writer goes on in that talk, and can be answered anew', async () => {
    await turn('t2')
    expect($$('#reading .asks:not([data-works])')).toHaveLength(2)
    await turn('t1')
    expect($$('#reading .asks:not([data-works])')).toHaveLength(0)
    await turn('t1', false)
    press('More', $('#pane'))
    item('Answer the last question anew').run()
    await until(() => expect(said('open')).toEqual([{ chat: 'writer', talk: 't1' }]))
    expect($$('#reading .asks')).toHaveLength(2)
  })

  it('is taken away by who does not want to answer', async () => {
    press('Take the question away', $('section[aria-label="mails"]'))
    await until(() => expect($$('#reading .asks')).toHaveLength(0)) // the two were asked as one
    await until(() => expect(app.about.asks).toEqual([]))
    expect(words($('#main-key'))).toBe('Go on with the Writer')
  })
})

describe('what was written', () => {
  it('is taken back one step after the other, and done again, for the change that is open alone', async () => {
    await open()
    await writes('write', { change: 'mail-when-sent', file: 'proposal.md', text: WHY })
    await writes('requirement', MAIL)
    await writes('write', { change: 'add-gift-cards', file: 'tasks.md', text: '- [ ] 1.1 Sell a card\n' }, 't2')
    await change('mail-when-sent')
    expect([button('Undo').getAttribute('aria-label'), button('Redo').disabled]).toEqual(['Undo: Add “Mail when sent”, by Writer', true])
    await key(document.body, 'z', { ctrlKey: true })
    await until(() => expect(world.text('openspec/changes/mail-when-sent/specs/mails/spec.md')).toBe(null))
    await until(() => expect(button('Undo').getAttribute('aria-label')).toBe('Undo: Begin “Mail when sent”, by Writer'))
    expect(world.text('openspec/changes/add-gift-cards/tasks.md')).toBe('- [ ] 1.1 Sell a card\n')
    await key(document.body, 'Z', { ctrlKey: true, shiftKey: true })
    await until(() => expect(world.text('openspec/changes/mail-when-sent/specs/mails/spec.md')).toContain('### Requirement: Mail when sent'))
    await until(() => expect(button('Redo').disabled).toBe(true))
    await key(document.body, 'я', { code: 'KeyZ', ctrlKey: true }) // on a Russian keyboard
    await until(() => expect(button('Redo').disabled).toBe(false))
    await key(document.body, 'y', { ctrlKey: true }) // as on Windows
    await until(() => expect(button('Redo').disabled).toBe(true))
    await change('save-several-addresses')
    await until(() => expect([button('Undo', $('#pane')), app.commands.some(({ id }) => id === 'undo')]).toEqual([undefined, false]))
  })

  it('stays where somebody else changed the same place since', async () => {
    const spec = 'openspec/changes/mail-when-sent/specs/mails/spec.md'
    await writes('requirement', { ...MAIL, text: 'The system SHALL send a mail within an hour after an order is on its way.' })
    await change('mail-when-sent')
    world.put(spec, world.text(spec).replace('within an hour', 'within a day'))
    await again()
    press('Undo', $('#pane'))
    await until(() => expect(world.bridge.ui.toast).toHaveBeenCalled())
    expect(world.bridge.ui.toast.mock.calls[0][0]).toMatchObject({ title: 'It was not taken back', description: expect.stringContaining('was changed since at the same place') })
    expect(world.text(spec)).toContain('within a day after')
  })
})

describe('the chat beside the page', () => {
  it('hears of the words that are marked, and in which requirement', async () => {
    await open({ context: { change: 'add-discount-codes' } })
    const text = $('.req[data-requirement="Valid codes"] .req-says, .req[data-requirement="Valid codes"] p')
    getSelection().selectAllChildren(text)
    document.dispatchEvent(new Event('selectionchange'))
    await until(() => expect(app.about.items.map(({ id }) => id)).toEqual(['open', 'marked']))
    expect(app.about.items[1].text).toMatch(/^The person marked these words in “Valid codes”:\nThe system SHALL/)
    getSelection().removeAllRanges()
    document.dispatchEvent(new Event('selectionchange'))
    await until(() => expect(app.about.items).toHaveLength(1))
  })

  it('gets words to send for a change that is not whole, or that OpenSpec would refuse', async () => {
    await change('add-gift-cards')
    press('Go on with the Writer')
    expect(said('open')).toEqual([{ chat: 'writer', talk: null, text: 'Go on with the change “Add gift cards”: write what is still to come.' }])
    await turn('t7') // the person sent them
    expect(window.desk.writer.talkOf('add-gift-cards')).toBe('t7')
    await turn('t7', false)
    world.put('openspec/changes/add-discount-codes/specs/orders/spec.md', '## ADDED Requirements\n\n### Requirement: No such thing\nThe system SHALL do it.\n')
    await again()
    await change('add-discount-codes')
    expect(words($('#main-key'))).toBe('Have it mended')
    forge.chat.open.mockClear()
    press($('#main-key'))
    expect(said('open')).toEqual([{ chat: 'writer', talk: null, text: 'OpenSpec would refuse the change “Add discount codes” as it is. Mend what is wrong, and tell me what you changed.' }])
  })
})
