// The page of the OpenSpec extension while somebody changes a change by hand: a requirement in fields, with the keys alone,
// what stays of it when they go away or when somebody else writes in the same file, one that is new, the papers as text, the
// boxes of the tasks, and the file itself beside the page.
import { describe, expect, it, vi } from 'vitest'
import { FileBeside } from '../../../extensions/openspec/view/file.js'
import { again, asked, besides, change, heading, mark, onShop, open, settled, show, tab, tabs, world } from './openspec-hands.js'
import { $, $$, app, button, drawn, emit, forge, item, key, nameless, press, type, until, words } from './page-app.js'

vi.mock('../../../internal/extensions/kit/forge-kit.js', async () => ({ forge: (await import('./page-app.js')).forge }))
onShop()

const NAME = 'add-discount-codes'
const AT = `openspec/changes/${NAME}`
const CODES = `${AT}/specs/discounts/spec.md`
const form = () => $('#by-hand')
const now = () => document.activeElement
const at = () => now().dataset.field ?? now().getAttribute('aria-label') ?? words(now())
// fields are what stands in the form, each with the word before it.
const fields = () => $$('textarea', form()).map((el) => [words($('.word', el.closest('.line') ?? document.createElement('i'))), el.value].filter(Boolean).join(': '))
const field = (label) => $$('textarea', form()).find((el) => el.getAttribute('aria-label').startsWith(label))
const begins = async (name) => {
  press(`Change “${name}” by hand`)
  await drawn()
}
const ends = async (name) => {
  press(name, form())
  await until(() => expect(form()).toBe(null))
  await settled()
}
// keys presses some on what has the keyboard: 'Enter', 'Ctrl+z', 'Alt+ArrowUp'.
const keys = async (...all) => {
  for (const one of all) {
    const [name, ...held] = one.split('+').reverse()
    await key(now(), name, { ctrlKey: held.includes('Ctrl'), shiftKey: held.includes('Shift'), altKey: held.includes('Alt') })
  }
}
const opens = async (name = NAME, options = {}) => {
  await open(options)
  await change(name)
}
const putIn = async (path, was, text) => {
  world.put(path, world.text(path).replace(was, text))
  await again()
}
const news = () => words($('.news', form()))?.replace(/\.(?=[A-Z])/g, '. ') // the key stands right after the words
const hint = () => words($('.says .hint', form()))
const foot = () => words($('footer .hint', form()))

describe('a requirement by hand', () => {
  it('opens in fields where it stood, with the keyboard in its name', async () => {
    await opens()
    const was = world.text(CODES)
    await begins('Valid codes')
    expect([now().id, form().getAttribute('aria-label'), form().dataset.requirement]).toEqual(['hand-name', 'Change “Valid codes” by hand', 'Valid codes'])
    expect(fields()).toEqual([
      'Valid codes',
      'The system SHALL accept a code up to the end of its last day, and refuse it afterwards with the reason.',
      'Scenario: Code in time', 'When: SPRING10 is entered on its last day', 'Then: the order takes 10% off',
      'Scenario: Code too late', 'When: SPRING10 is entered the day after', 'Then: it is refused with “This code has expired”',
    ])
    expect([hint(), foot(), nameless()]).toEqual(['It says what the system SHALL do.', 'OpenSpec finds nothing wrong', []])
    expect(words($('.top-line p'))).toMatch(/ You are changing “Valid codes” by hand\.$/)
    expect([$('#main-key'), $('.how'), button('Add a requirement')]).toEqual([null, null, undefined])
    expect(world.text(CODES)).toBe(was)
  })

  it('writes nothing before it is saved, and then only what says something else', async () => {
    const was = world.text(CODES)
    await type(field('What it says'), 'The shop SHALL accept a code up to the end of its last day.')
    await type(field('Then, in “Code in time”'), 'the order takes its percentage off')
    expect([world.text(CODES), foot()]).toEqual([was, 'OpenSpec finds nothing wrong'])
    await ends('Save')
    expect(world.text(CODES)).toBe(was.replace('The system SHALL accept a code up to the end of its last day, and refuse it afterwards with the reason.', 'The shop SHALL accept a code up to the end of its last day.').replace('the order takes 10% off', 'the order takes its percentage off'))
    expect([words($('#aloud')), now().dataset.requirement, $('.how').value]).toEqual(['Saved', 'Valid codes', 'what'])
    expect(window.desk.drafts.all.size).toBe(0)
    await key(document.body, 'z', { ctrlKey: true })
    await until(() => expect(world.text(CODES)).toBe(was))
  })

  it('is written with the keys alone', async () => {
    await opens()
    $('.req[data-requirement="Valid codes"]').focus()
    await keys('e')
    expect(at()).toBe('name')
    await keys('Enter')
    expect(at()).toBe('text') // where Enter is a new line
    field('The name of “Code too late”').focus()
    await keys('Enter')
    expect(now().value).toBe('SPRING10 is entered the day after')
    await keys('Enter') // one more after it, as the next has words already
    expect([now().value, now().getAttribute('aria-label')]).toEqual(['', 'And, in “Code too late”'])
    await keys('Backspace')
    expect(now().value).toBe('SPRING10 is entered the day after')
    field('Then, in “Code too late”').focus()
    await keys('Enter')
    await type(now(), 'the order stays as it was')
    await keys('Alt+ArrowUp')
    expect([now().value, fields().slice(-3)]).toEqual(['the order stays as it was', ['When: SPRING10 is entered the day after', 'And: the order stays as it was', 'Then: it is refused with “This code has expired”']])
    await keys('Alt+ArrowDown', 'Enter')
    await type(now(), 'but ')
    expect([now().value, fields().at(-1)]).toEqual(['', 'But'])
    await keys('Enter') // an empty one at the end is where the next scenario begins
    expect([now().getAttribute('aria-label'), fields().slice(-3)]).toEqual(['The name of scenario 3', ['Scenario', 'When', 'Then']])
    await type(now(), 'Code of another shop')
    await keys('Enter')
    await type(now(), 'a code is not known')
    await keys('Enter')
    await type(now(), 'it says so')
    await keys('Ctrl+Enter')
    await until(() => expect(form()).toBe(null))
    expect(world.text(CODES)).toContain(`- **THEN** it is refused with “This code has expired”
- **AND** the order stays as it was

#### Scenario: Code of another shop
- **WHEN** a code is not known
- **THEN** it says so

### Requirement: One code per order
`)
    await settled()
  })

  it('gives Tab the fields in their order, and then the keys that end it', async () => {
    await begins('One code per order')
    const stops = $$('textarea, button', form()).filter((el) => el.tabIndex >= 0).map((el) => el.dataset.field ?? el.getAttribute('aria-label') ?? words(el))
    expect(stops).toEqual(['name', 'text', 's0', 's0.0', 's0.1', 'Add a step', 'Add a scenario', 'Save', 'Cancel', 'The file, beside this', 'Take it out of this change'])
    await keys('Escape')
    expect(form()).toBe(null)
  })

  it('has its own way back, over fields and steps', async () => {
    await begins('One code per order')
    const was = fields()
    await type(field('What it says'), 'The system SHALL keep one.')
    await type(field('What it says'), 'The system SHALL keep one code.')
    field('Then').focus()
    await keys('Enter')
    await type(now(), 'it says so')
    press('Take this scenario out')
    await drawn()
    expect([fields().length, at(), foot()]).toEqual([2, 'text', 'It still needs a scenario'])
    await keys('Ctrl+z')
    expect([fields().at(-1), at()]).toEqual(['And: it says so', 's0'])
    await keys('Ctrl+z', 'Ctrl+z', 'Ctrl+z') // the letters, the step, and all that was typed into the text in one go
    expect([fields(), at()]).toEqual([was, 'text'])
    await keys('Ctrl+Shift+z', 'Ctrl+y')
    expect([fields()[1], fields().at(-1)]).toEqual(['The system SHALL keep one code.', 'And'])
    await keys('Ctrl+z', 'Ctrl+z', 'Escape')
    expect(form()).toBe(null)
  })

  it('has a menu for the word of a step', async () => {
    await begins('One code per order')
    field('When').focus()
    await keys('Alt+Enter')
    expect(app.menu.filter(Boolean).map(({ title, checked, disabled }) => [title, checked && '✓', disabled && 'off'].filter(Boolean).join(' '))).toEqual(['Given', 'When ✓', 'Then', 'And', 'But', 'Move up off', 'Move down', 'A step after it', 'Take it out'])
    item('Given').run()
    await drawn()
    expect([fields().slice(3), at()]).toEqual([['Given: an order with SPRING10 gets SUMMER15', 'Then: SUMMER15 takes its place'], 's0.0'])
    field('The name of').focus()
    await keys('Alt+Enter')
    expect(app.menu.filter(Boolean).map(({ title }) => title)).toEqual(['Move up', 'Move down', 'Take it out'])
    await ends('Cancel')
  })

  // The browser says for five seconds that somebody pressed in the page. What an AI opens has the keyboard of nobody.
  it('has the keyboard where a menu leads, however long that stood open', async () => {
    await begins('One code per order')
    const step = field('Then')
    step.focus()
    await keys('Alt+Enter')
    Object.defineProperty(navigator, 'userActivation', { value: { isActive: false }, configurable: true })
    const later = vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 60_000)
    try {
      press('Add a scenario', form())
      await drawn()
      expect(now()).toBe(step)
      item('A step after it').run()
      await drawn()
      expect([fields().at(5), now().value, now() === step]).toEqual(['And', '', false])
    } finally {
      later.mockRestore()
      delete navigator.userActivation
    }
    await ends('Cancel')
  })

  it('says what OpenSpec wants of it, while it is written', async () => {
    await begins('One code per order')
    await type(field('What it says'), 'One code is enough.')
    expect([hint(), foot()]).toEqual(['OpenSpec wants a SHALL or a MUST in it.', 'OpenSpec takes it, with a warning'])
    await type(field('What it says'), '')
    expect([hint(), foot()]).toEqual(['Say what the system SHALL do, in one to three sentences.', 'It still has to say what the system does'])
    await type(field('What it says'), 'A person MUST take one code.')
    expect([hint(), foot()]).toEqual(['It says what MUST be.', 'OpenSpec finds nothing wrong'])
    await type(field('Its name'), ' ')
    await keys('Ctrl+Enter')
    expect([news(), at(), field('Its name').getAttribute('aria-invalid'), !!form()]).toEqual(['It needs a name first.', 'name', 'true', true])
    await type(field('Its name'), 'Valid codes')
    expect(foot()).toBe('OpenSpec would refuse it')
    await ends('Cancel')
  })

  it('may drop no scenario of the spec, and puts it back', async () => {
    await begins('Order total')
    press('Take this scenario out')
    await drawn()
    expect(words($('.wrong', form()))).toMatch(/Put it back$/)
    press('Put it back')
    await drawn()
    expect([$('.wrong', form()), fields()[2]]).toEqual([null, `Scenario: ${window.desk.spec('orders').requirements[0].scenarios[0].name}`])
    await ends('Cancel')
  })
})

describe('what somebody typed and did not save', () => {
  const unsaved = () => $$('#reading .note').map(words)

  it('is kept with Escape, and there again the next time', async () => {
    await opens()
    await begins('Valid codes')
    await type(field('What it says'), 'The shop SHALL take it.')
    await keys('Escape')
    expect([form(), now().dataset.requirement, unsaved(), $$('.tabs [data-typed]').length]).toEqual([null, 'Valid codes', ['not saved yet'], 1])
    const key = `${NAME}\nspecs/discounts/spec.md\nrequirement Valid codes`
    expect((await world.bridge.store.get({ key: 'drafts', scope: 'project' })).value[key].draft.form.text).toBe('The shop SHALL take it.')
    expect(button('Change “Valid codes” by hand').dataset.tip).toBe('Go on with what you typed')
    await begins('Valid codes')
    expect([field('What it says').value, news()]).toEqual(['The shop SHALL take it.', 'You typed this before, and did not save it. Begin anew'])
    press('Begin anew')
    await drawn()
    expect([field('What it says').value.slice(0, 10), news()]).toEqual(['The system', 'What you typed here before can come back. Bring it back'])
    press('Bring it back')
    await drawn()
    expect([field('What it says').value, news()]).toEqual(['The shop SHALL take it.', undefined])
  })

  it('goes with Cancel, and can come back', async () => {
    await ends('Cancel')
    expect([unsaved(), window.desk.drafts.all.size]).toEqual([[], 0])
    await begins('Valid codes')
    expect([field('What it says').value.slice(0, 10), news()]).toEqual(['The system', 'What you typed here before can come back. Bring it back'])
    await keys('Escape')
  })

  it('is open again when the page is, where the page was closed over it', async () => {
    await begins('Valid codes')
    await type(field('What it says'), 'The shop SHALL take it.')
    await window.desk.drafts.save()
    await emit('project.changed', null)
    expect(window.page.typing).toBe(null)
    await emit('project.changed', world.project)
    await settled()
    await until(() => expect(field('What it says')?.value).toBe('The shop SHALL take it.'))
    expect([heading(), news()]).toEqual(['Add discount codes', 'You typed this before, and did not save it. Begin anew'])
    await ends('Cancel')
  })

  it('stays while they go to another change, and waits there', async () => {
    await begins('Valid codes')
    await type(field('What it says'), 'The shop SHALL take it.')
    await change('add-gift-cards')
    expect([form(), heading()]).toEqual([null, 'Add gift cards'])
    await change(NAME)
    expect(field('What it says').value).toBe('The shop SHALL take it.')
    await tab('Proposal') // and on another of its tabs
    expect([form(), $('.tabs [data-typed]')?.closest('button').dataset.tab]).toEqual([null, 'what'])
    await tab('Requirements')
    expect(field('What it says').value).toBe('The shop SHALL take it.')
    await ends('Cancel')
  })
})

describe('a requirement of a spec', () => {
  const ORDERS = `${AT}/specs/orders/spec.md`
  const CARDS = `${AT}/specs/gift-cards/spec.md`
  const dialog = () => $('dialog.adding')
  const inDialog = () => $$('.row', dialog()).map(words)
  const wrong = () => words($('[role="alert"]', dialog()))
  const adds = async () => {
    press('Add a requirement')
    await drawn()
  }
  const inNew = async (name) => {
    await type($('#new-spec'), name)
    press('Go on', dialog())
    await drawn()
  }
  const deltas = (spec) => window.desk.changes.get(NAME).specs.find((one) => one.spec === spec)?.deltas.map(({ kind, was, name }) => [kind, was, name].filter(Boolean).join(' '))

  it('is found in the dialog, with the keys too, and says something else from then on', async () => {
    await opens()
    await adds()
    expect([words($('#adding-title')), now().closest('fd-search')?.getAttribute('label'), nameless()]).toEqual(['Add a requirement', 'Find a requirement or a spec', []])
    expect(inDialog().slice(0, 3)).toEqual(['in discountsa new spec of this change', 'in orders', 'in accounts'])
    await type(now(), 'cancel')
    await drawn()
    expect(inDialog()).toEqual(['in a spec that is new too', 'Cancelling an orderorders'])
    await keys('ArrowDown', 'ArrowDown')
    expect(words(now())).toBe('Cancelling an orderorders')
    now().click()
    await drawn()
    expect([dialog(), form().getAttribute('aria-label'), field('What it says').value, foot()]).toEqual([null, 'Change “Cancelling an order” by hand', 'The system SHALL let a person cancel an order until it is sent.', 'OpenSpec finds nothing wrong'])
    await type(field('What it says'), 'The system SHALL let a person cancel an order until it is packed.')
    await ends('Save')
    expect(deltas('orders')).toEqual(['modified Order total', 'modified Cancelling an order'])
    expect(window.desk.changes.get(NAME).specs.find(({ spec }) => spec === 'orders').deltas[1].scenarios).toHaveLength(1)
  })

  it('goes with a reason, and is as it was when that is taken out of the change', async () => {
    await begins('Cancelling an order')
    press('It goes', form())
    await drawn()
    expect([at(), $$('textarea', form()).map((el) => el.getAttribute('aria-label')), foot()]).toEqual(['It goes', ['Why it goes', 'What those who relied on it do instead'], expect.stringMatching(/^OpenSpec /)])
    await type(field('Why it goes'), 'Nobody did')
    await ends('Save')
    expect([deltas('orders'), world.text(ORDERS).includes('**Reason**: Nobody did')]).toEqual([['modified Order total', 'removed Cancelling an order'], true])
    await begins('Cancelling an order')
    await ends('Take it out of this change')
    expect(deltas('orders')).toEqual(['modified Order total'])
  })

  it('has another name, and is renamed by that alone', async () => {
    await adds()
    await type(now(), 'order number')
    await drawn()
    press('Order number', dialog())
    await drawn()
    await type(field('Its name'), 'Number of an order')
    await ends('Save')
    expect([deltas('orders'), now().dataset.requirement]).toEqual([['modified Order total', 'renamed Order number Number of an order'], 'Number of an order'])
  })

  it('is new in a spec that is new, which says what it is for', async () => {
    await adds()
    press('in a spec that is new too', dialog())
    await drawn()
    await inNew('Gift Cards')
    expect([now().id, wrong()]).toEqual(['new-spec', 'A name has small letters and figures, with single dashes between them.'])
    await inNew('orders')
    expect(wrong()).toBe('There is a spec with this name.')
    await inNew('gift-cards')
    expect([dialog(), at(), form().getAttribute('aria-label'), foot()]).toEqual([null, 'purpose', 'A new requirement', 'Nothing is written yet'])
    expect(words($('.top-line p'))).toMatch(/You are writing a new requirement\.$/)
    await type(now(), 'How gift cards')
    expect(words($('.for-spec .hint', form()))).toBe('OpenSpec wants 50 letters at least. It has 14.')
    await type(now(), 'How gift cards are sold, what they are worth, and how somebody pays with one.')
    await type(field('Its name'), 'Selling a card')
    await type(field('What it says'), 'The shop SHALL sell cards.')
    await keys('Escape')
    expect(words($('.kept'))).toMatch(/^You began a new requirement .*did not save it\./)
    press('Go on with it')
    await drawn()
    expect([field('Its name').value, foot()]).toEqual(['Selling a card', 'It still needs a scenario'])
    await type(field('The name of scenario 1'), 'At the till')
    await type(field('When'), 'somebody buys a card')
    await type(field('Then'), 'they get it on paper')
    await ends('Save')
    expect(world.text(CARDS)).toBe(`# Spec Delta

## Purpose

How gift cards are sold, what they are worth, and how somebody pays with one.

## ADDED Requirements

### Requirement: Selling a card
The shop SHALL sell cards.

#### Scenario: At the till
- **WHEN** somebody buys a card
- **THEN** they get it on paper
`)
    press('Change what gift-cards is for by hand')
    await drawn()
    await type(now(), 'How gift cards are sold, and how somebody pays with one of them.')
    await ends('Save')
    expect(world.text(CARDS)).toContain('## Purpose\n\nHow gift cards are sold, and how somebody pays with one of them.\n\n## ADDED')
  })

  it('is let go of, where nothing came of it', async () => {
    await adds()
    press('in accounts', dialog())
    await drawn()
    await type(field('Its name'), 'Two accounts')
    await keys('Escape')
    press('Let go of it')
    await drawn()
    expect([$('.kept'), window.desk.drafts.all.size]).toEqual([null, 0])
  })
})

describe('a requirement by hand, while somebody else writes in its file', () => {
  const TEXT = 'The shop SHALL accept a code up to the end of its last day.'
  const typesIn = async () => {
    await opens()
    await begins('Valid codes')
    await type(field('What it says'), TEXT)
  }

  it('hears nothing of what they wrote elsewhere, and keeps it', async () => {
    await typesIn()
    await putIn(CODES, 'SUMMER15 takes its place', 'SUMMER15 takes its place at once')
    expect(news()).toBe(undefined)
    await ends('Save')
    expect(world.text(CODES)).toContain('SUMMER15 takes its place at once')
    expect(world.text(CODES)).toContain(TEXT)
  })

  it('says that both changed it, and keeps both', async () => {
    await typesIn()
    await putIn(CODES, 'the order takes 10% off', 'the order takes a tenth off')
    expect(news()).toBe('Somebody changed it too meanwhile. Saving keeps both.')
    await ends('Save')
    expect(world.text(CODES)).toContain('the order takes a tenth off')
    expect(world.text(CODES)).toContain(TEXT)
  })

  it('shows theirs where both changed the same words, and takes the one that the person says', async () => {
    await typesIn()
    await putIn(CODES, 'The system SHALL accept a code up', 'A till SHALL accept a code up')
    expect([news(), words($('.theirs', form()))]).toEqual(['Somebody changed the same words meanwhile. Saving puts yours in their place. Take theirs', expect.stringMatching(/^As it stands now Valid codes.*The system A till SHALL/)])
    press('Take theirs')
    await drawn()
    expect([field('What it says').value.slice(0, 7), $('.theirs', form())]).toEqual(['A till ', null])
    press('Bring it back')
    await drawn()
    expect(field('What it says').value).toBe(TEXT)
    await ends('Save')
    expect(world.text(CODES)).toContain(TEXT)
    expect(world.text(CODES)).not.toContain('A till')
  })

  it('puts back what they took out, or lets it go', async () => {
    await typesIn()
    const was = world.text(CODES)
    world.put(CODES, was.replace(/### Requirement: Valid codes[^]*?(?=### Requirement: One)/, ''))
    await again()
    expect(news()).toBe('Somebody took it out of the change meanwhile. Saving puts it back. Let it go')
    await ends('Save')
    expect(window.desk.changes.get(NAME).specs.find(({ spec }) => spec === 'discounts').deltas.map(({ name }) => name).toSorted()).toEqual(['One code per order', 'Valid codes'])
  })

  it('writes nothing over words that came a moment ago, and says so first', async () => {
    await typesIn()
    world.put(CODES, world.text(CODES).replace('The system SHALL accept a code up', 'A till SHALL accept a code up')) // the page has not heard of it
    press('Save', form())
    await settled()
    await until(() => expect(news()).toMatch(/^Somebody changed the same words meanwhile/))
    expect(world.text(CODES)).toContain('A till SHALL')
    await ends('Save')
    expect(world.text(CODES)).toContain(TEXT)
  })

  it('has the file as it is by now in a form that nobody touched', async () => {
    await opens()
    await begins('Valid codes')
    await putIn(CODES, 'the order takes 10% off', 'the order takes a tenth off')
    expect([field('Then, in “Code in time”').value, news()]).toEqual(['the order takes a tenth off', undefined])
    await keys('Escape')
  })

  it('stays open and keeps the words when the file cannot be written', async () => {
    await typesIn()
    const { write } = world.bridge.files
    world.bridge.files.write = async () => { throw new Error('the disk is full') }
    const update = world.bridge.files.update
    world.bridge.files.update = async () => { throw new Error('the disk is full') }
    press('Save', form())
    await until(() => expect(asked('toast').at(-1)).toMatchObject({ title: 'It was not saved', lamp: 'red' }))
    Object.assign(world.bridge.files, { write, update })
    expect(field('What it says').value).toBe(TEXT)
    await ends('Save')
    expect(world.text(CODES)).toContain(TEXT)
  })
})

describe('a paper by hand', () => {
  const PROPOSAL = `${AT}/proposal.md`

  it('is open as text, and says something else once it is saved', async () => {
    await opens()
    await tab('Proposal')
    const was = world.text(PROPOSAL)
    await keys('e')
    expect([at(), form().getAttribute('aria-label'), now().value, foot(), words($('.top-line p'))]).toEqual(['text', 'Proposal as text', was, 'proposal.md', expect.stringMatching(/You are changing proposal\.md by hand\.$/)])
    await type(now(), was.replace('Codes already go out', 'Codes go out'))
    await keys('Ctrl+s')
    await until(() => expect(form()).toBe(null))
    expect([world.text(PROPOSAL), words($('.tabs [aria-selected="true"]'))]).toEqual([was.replace('Codes already go out', 'Codes go out'), 'Proposal'])
    await settled()
  })

  it('begins at the words that are marked', async () => {
    await mark('A code has a percentage')
    press('Change Proposal by hand')
    await drawn()
    expect(now().value.slice(now().selectionStart, now().selectionEnd)).toBe('A code has a percentage')
    await keys('Escape')
  })

  it('opens where it was read, as high on the screen, and closes there too', async () => {
    const DESIGN = `${AT}/design.md`
    const was = world.text(DESIGN)
    const parts = Array.from({ length: 30 }, (_, i) => `## Part ${i}\n\nWhat it says.\n${'And more.\n'.repeat(i % 4)}`)
    world.put(DESIGN, `# Design\n\n${parts.join('\n')}`)
    await again()
    await tab('Design')
    // The page is 500 px high. In it a heading stands 100 px under the one before, and a line of the text 20 under its own.
    const root = $('#reading')
    const box = (top, height = 20) => ({ top, bottom: top + height, left: 0, right: 100, width: 100, height })
    const laid = [
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
        return this === root ? box(0, 500) : box(-root.scrollTop)
      }),
      vi.spyOn(HTMLHeadingElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
        return box($$('.paper h3, .paper h4').indexOf(this) * 100 - root.scrollTop)
      }),
      vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function () {
        return ([...this.parentNode.childNodes].slice(0, [...this.parentNode.childNodes].indexOf(this)).map((el) => el.textContent).join('').split('\n').length - 1) * 20
      }),
    ]
    const shown = () => now().value.slice(now().selectionStart).split('\n')[0]
    const line = (words) => now().value.split('\n').indexOf(words) * 20
    try {
      root.scrollTop = 1230
      await keys('e')
      await drawn()
      expect([shown(), line('## Part 13') - root.scrollTop]).toEqual(['## Part 13', 70])
      await keys('Escape')
      await until(() => expect(form()).toBe(null))
      await drawn()
      expect(root.scrollTop).toBe(1230)
      // Somebody who goes on in the text, and then looks at another part of it, is there in the paper too.
      await keys('e')
      await drawn()
      root.scrollTop = line('## Part 20') - 40
      await keys('Escape')
      await until(() => expect(form()).toBe(null))
      await drawn()
      expect(root.scrollTop).toBe(20 * 100 - 40)
    } finally {
      for (const one of laid) one.mockRestore()
      root.scrollTop = 0
      world.put(DESIGN, was)
      await again()
    }
    await tab('Proposal')
  })

  it('goes together with what somebody else writes in it', async () => {
    press('Change Proposal by hand')
    await drawn()
    const was = now().value
    await type(now(), was.replace('a code.', 'a code, and a key.'))
    await putIn(PROPOSAL, 'Codes for one customer only', 'Codes for one person only')
    expect(news()).toBe('Somebody changed this file too meanwhile. Saving keeps both.')
    await putIn(PROPOSAL, 'a code.', 'a code of 8 letters.')
    expect(news()).toBe('Somebody changed the same words meanwhile. Saving puts yours in their place. Take theirs')
    expect(words($('.theirs', form()))).toMatch(/of 8 letters/)
    await ends('Save')
    const text = world.text(PROPOSAL)
    expect([text.includes('a code, and a key.'), text.includes('one person only'), text.includes('8 letters')]).toEqual([true, true, false])
  })

  it('is begun where the change does not have it yet, and is no file before it is saved', async () => {
    await opens('add-gift-cards')
    const DESIGN = 'openspec/changes/add-gift-cards/design.md'
    expect([world.text(DESIGN), tabs()]).toEqual([null, ['Requirements1', 'Proposal']])
    press('Write another of its files')
    expect(app.menu.map(({ title }) => title)).toEqual(['Design', 'Tasks'])
    await item('Design').run()
    await drawn()
    expect([tabs(), now().value.slice(now().selectionStart, now().selectionEnd), words($('.top-line p'))]).toEqual([['Requirements1', 'Proposal', 'Design'], expect.stringMatching(/^<!--[^]*-->$/), expect.stringMatching(/You are writing design\.md\.$/)])
    await type(now(), '# Design\n\n## Context\n\nA card is a code with money on it.\n')
    await keys('Escape')
    expect([world.text(DESIGN), words($('.kept p'))]).toEqual([null, 'You began to write this file, and did not save it.'])
    press('Go on with it')
    await drawn()
    await ends('Save')
    expect([world.text(DESIGN), $('.kept'), words($('.tabs [aria-selected="true"]'))]).toEqual(['# Design\n\n## Context\n\nA card is a code with money on it.\n', null, 'Design'])
  })

  it('counts its tasks as OpenSpec does, while they are written', async () => {
    press('Write another of its files')
    await item('Tasks').run()
    await drawn()
    await type(now(), '## 1. Cards\n\n1.1 Sell one\n')
    expect(foot()).toBe('A task is a line with a box: - [ ] 1.1 What is done')
    await type(now(), '## 1. Cards\n\n- [ ] 1.1 Sell one\n- [x] 1.2 Print it\n')
    expect(foot()).toBe('2 tasks, 1 ticked')
    await ends('Save')
    expect(tabs()).toEqual(['Requirements1', 'Proposal', 'Design', 'Tasks1/2', 'Tests1/2'])
  })

  it('is let go of without a file', async () => {
    await opens('add-gift-cards')
    press('Write another of its files')
    await item('Tasks').run()
    await drawn()
    await type(now(), '- [ ] 1.1 Sell one\n')
    await ends('Cancel')
    expect([tabs(), words($('.tabs [aria-selected="true"]')), world.text('openspec/changes/add-gift-cards/tasks.md')]).toEqual([['Requirements1', 'Proposal'], 'Requirements1', null])
  })
})

describe('the tasks', () => {
  const TASKS = `${AT}/tasks.md`
  const box = (name) => $$('#reading .tick').find((el) => el.getAttribute('aria-label').startsWith(name))

  it('are ticked with a press, and that can be taken back', async () => {
    await opens()
    await tab('Tasks')
    const was = world.text(TASKS)
    expect([$$('#reading .tick').filter((el) => el.tabIndex === 0).length, box('1.1').getAttribute('role'), box('1.1').getAttribute('aria-checked'), nameless()]).toEqual([1, 'checkbox', 'false', []])
    box('1.1').focus()
    await keys('ArrowDown')
    expect(now()).toBe(box('1.2'))
    press(now())
    await until(() => expect(box('1.2').getAttribute('aria-checked')).toBe('true'))
    await settled()
    expect([world.text(TASKS), tabs().find((one) => one.startsWith('Tasks')), now()]).toEqual([was.replace('- [ ] 1.2', '- [x] 1.2'), 'Tasks1/7', box('1.2')])
    press(box('1.2'))
    await until(() => expect(world.text(TASKS)).toBe(was))
    await settled()
    press('Undo')
    await until(() => expect(world.text(TASKS)).toBe(was.replace('- [ ] 1.2', '- [x] 1.2')))
    await settled()
  })

  it('are to read, and not to tick, while a run ticks them on its branch', async () => {
    await opens('search-while-typing')
    await tab('Tasks')
    await until(() => expect(words($('#reading'))).toMatch(/Ask from the third letter on/))
    expect($$('#reading .tick')).toEqual([])
  })
})

describe('what goes along, and what the keys and the palette have', () => {
  it('tells the Writer and other agents what is being written', async () => {
    await opens()
    await until(() => expect(app.chat.map(({ title }) => title)).toEqual(['Add discount codes'])) // told a moment after the page is drawn
    await begins('Valid codes')
    await type(field('What it says'), 'The shop SHALL take it.')
    await until(() => expect(app.chat.map(({ title }) => title)).toEqual(['Add discount codes', 'What you write now']))
    expect(app.chat[1].text).toMatch(/^The person wants to change “Valid codes” by hand, in openspec\/changes\/add-discount-codes\/specs\/discounts\/spec\.md, and has not saved it\.[^]*The shop SHALL take it\./)
    await ends('Cancel')
    await until(() => expect(app.chat.map(({ title }) => title)).toEqual(['Add discount codes']))
  })

  it('has it in the palette', async () => {
    await until(() => expect(app.commands.map(({ title }) => title)).toEqual(expect.arrayContaining(['Change it by hand', 'Add a requirement', 'Show the file itself'])))
    const { id } = app.commands.find(({ title }) => title === 'Change it by hand')
    await emit('command.run', { id })
    await drawn()
    expect(at()).toBe('name')
    await until(() => expect(app.commands.map(({ title }) => title)).not.toContain('Change it by hand'))
    await keys('Escape')
  })

  it('leaves letters to the fields', async () => {
    await begins('Valid codes')
    for (const one of ['w', 'e', 'm', 'c', 'n']) await keys(one)
    expect([!!form(), $('dialog[open]'), $('#comment-card')]).toEqual([true, null, null])
    await ends('Cancel')
  })

  it('does not change what is in the archive, or in a spec', async () => {
    await show({ kind: 'spec', id: 'orders' })
    expect($$('#reading .pencil')).toEqual([])
    await keys('e')
    expect(form()).toBe(null)
  })
})

describe('the file itself, beside the page', () => {
  const lines = (el) => $$('.l', el).map((one) => [one.dataset.is ?? '', words(one)].filter(Boolean).join(' ')).filter(Boolean)

  it('is the one that is open, and says with each letter how it becomes', async () => {
    await opens()
    const { el, pane, close } = await besides(FileBeside)
    await until(() => expect(words($('.path', el))).toBe('specs/discounts/spec.md'))
    expect([lines(el).some((one) => /^(?:came|went|other)/.test(one)), words($('footer', el))]).toEqual([false, 'This is the file itself. Your editor, your agents and OpenSpec read the same.'])
    await begins('Valid codes')
    await type(field('What it says'), 'The system SHALL accept a code up to the end of its first day, and refuse it afterwards with the reason.')
    field('Then, in “Code too late”').focus()
    await keys('Enter')
    await type(now(), 'the order stays as it was')
    await until(() => expect(lines(el).filter((one) => /^(?:came|went|other)/.test(one))).toEqual(['other The system SHALL accept a code up to the end of its lastfirst day, and refuse it afterwards with the reason.', 'came - **AND** the order stays as it was']))
    expect([$$('.l[data-aside]', el).length > 0, words($('.l[data-head]:not([data-aside])', el)), words($('footer', el))]).toEqual([true, '### Requirement: Valid codes', 'This is how the file will be. Nothing of it is written before you save.'])
    await ends('Save')
    await until(() => expect([lines(el).some((one) => /^(?:came|went|other)/.test(one)), pane.told.own]).toEqual([false, undefined]))
    expect(lines(el)).toContain('- **AND** the order stays as it was')
    close()
  })

  it('is another one of the change for who picks it, until they go elsewhere', async () => {
    const { el, close } = await besides(FileBeside)
    press($('.path', el))
    expect(app.menu.map(({ title, checked }) => [title, checked])).toEqual([['proposal.md', false], ['specs/discounts/spec.md', true], ['specs/orders/spec.md', false], ['design.md', false], ['tasks.md', false]])
    item('design.md').run()
    await until(() => expect(words($('.path', el))).toBe('design.md'))
    await tab('Tasks')
    await until(() => expect(words($('.path', el))).toBe('tasks.md'))
    press('Copy all of it', el)
    await until(() => expect(asked('copy').at(-1)).toEqual({ text: world.text(`${AT}/tasks.md`) }))
    await show({ kind: 'spec', id: 'orders' })
    await until(() => expect(words($('.nothing', el))).toBe('A change is a folder of plain files. Open one to see them here as they are.'))
    close()
  })

  it('keeps what one writes in sight as the panel opens to its width, until somebody moves in it', async () => {
    await opens()
    const { el, close } = await besides(FileBeside)
    await until(() => expect(words($('.path', el))).toBe('specs/discounts/spec.md'))
    const seen = []
    const into = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function () {
      if (this.matches('.l')) seen.push(words(this.nextElementSibling.nextElementSibling))
    })
    const wider = () => (seen.splice(0), dispatchEvent(new Event('resize')), [...seen])
    expect(wider()).toEqual([])
    await begins('Valid codes')
    await until(() => expect(seen).toEqual(['### Requirement: Valid codes']))
    expect([wider(), wider()]).toEqual([['### Requirement: Valid codes'], ['### Requirement: Valid codes']])
    el.dispatchEvent(new WheelEvent('wheel', { bubbles: true }))
    expect(wider()).toEqual([])
    into.mockRestore()
    await ends('Cancel')
    close()
  })

  it('comes to the front with the key in the form', async () => {
    await opens()
    await begins('Valid codes')
    press('The file, beside this', form())
    expect(asked('open').at(-1)).toEqual({ panel: 'file' })
    await ends('Cancel')
  })
})
