import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { caps, chord, isTyping, pressOnce, steady } from '../../../internal/extensions/kit/controls.js'

let field
let input
const heard = vi.fn()
const type = (text, key = 'Enter') => {
  input.value = text
  input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
}
const number = (attrs) => {
  field = Object.assign(document.createElement('fd-number'), {})
  for (const [name, value] of Object.entries(attrs)) field.setAttribute(name, value)
  document.body.replaceChildren(field)
  input = field.querySelector('input')
  field.addEventListener('change', ({ detail }) => heard(detail.value))
}
beforeEach(() => heard.mockClear())

describe('a number field', () => {
  it('takes a number or a sum, within its limits', () => {
    number({ label: 'W', value: '390', min: '0', max: '500' })
    type('24*2')
    type('9999')
    type('no number')
    expect(heard.mock.calls).toEqual([[48], [500]])
    expect(input.value).toBe('500')
  })

  it('takes its words, and nothing at all where it may be empty', () => {
    number({ label: 'W', value: 'auto', words: 'auto fill', clearable: '' })
    expect(field.querySelector('.fd-unit').textContent).toBe('')
    type('Fill')
    type('')
    expect(heard.mock.calls).toEqual([['fill'], [null]])
  })

  it('keeps another unit that was typed, and steps in it', () => {
    number({ label: 'Max W', unit: 'px', units: '% rem', value: '320' })
    type('50%')
    expect(heard).toHaveBeenLastCalledWith('50%')
    expect(field.querySelector('.fd-unit').textContent).toBe('')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp', bubbles: true }))
    expect(heard).toHaveBeenLastCalledWith('51%')
    type('2.5 rem')
    expect(heard).toHaveBeenLastCalledWith('2.5rem')
    type('24px')
    expect(heard).toHaveBeenLastCalledWith(24)
    // One the field does not name is only the number.
    type('10vw')
    expect(field.value).toBe(24)
  })

  it('turns a length in another unit into its own', () => {
    number({ label: 'Radius', unit: 'm', value: '0.5', step: '0.01', digits: '3' })
    for (const text of ['30 cm', '25mm', '1 m + 20 cm', '2*15cm', '10 in', '0,4']) type(text)
    expect(heard.mock.calls.flat()).toEqual([0.3, 0.025, 1.2, 0.3, 0.254, 0.4])
    // One that has no room to show its unit says which it is.
    number({ label: 'X', in: 'm', value: '0', digits: '3' })
    type('-12 cm')
    expect(heard).toHaveBeenLastCalledWith(-0.12)
    // What is no length has none of them.
    number({ label: 'W', unit: 'px', value: '320' })
    type('30 cm')
    expect(field.value).toBe(320)
  })

  it('shows for a moment that it did not take what was typed', () => {
    vi.useFakeTimers()
    number({ label: 'W', value: '390' })
    type('wide')
    expect([input.value, field.hasAttribute('data-refused'), input.getAttribute('aria-invalid')]).toEqual(['390', true, 'true'])
    vi.advanceTimersByTime(1500)
    expect([field.hasAttribute('data-refused'), input.getAttribute('aria-invalid')]).toEqual([false, null])
    vi.useRealTimers()
  })

  it('has the same limits in any unit', () => {
    number({ label: 'W', unit: 'px', units: '%', value: '320', min: '0' })
    type('-50%')
    expect(heard).toHaveBeenLastCalledWith('0%')
  })

  it('moves by whole steps under the pointer, though the page is scaled', () => {
    number({ label: 'X', value: '10', min: '-100' })
    const told = vi.fn()
    field.addEventListener('input', ({ detail }) => told(detail.value))
    const grip = field.querySelector('.fd-grip')
    grip.setPointerCapture = () => {}
    const at = (type, clientX, more) => grip.dispatchEvent(new MouseEvent(type, { clientX, button: 0, bubbles: true, ...more }))
    at('pointerdown', 100)
    at('pointermove', 102.7)
    at('pointermove', 105.4)
    at('pointermove', 106.3, { shiftKey: true })
    at('pointerup', 106.3)
    expect(told.mock.calls).toEqual([[13], [15], [20]])
    expect(heard.mock.calls).toEqual([[20]])
  })
})

describe('a control that cannot be used', () => {
  it.each(['fd-number', 'fd-slider', 'fd-switch', 'fd-select', 'fd-segmented', 'fd-color'])('%s is so by its attribute and by its property', (tag) => {
    const one = document.createElement(tag)
    one.setAttribute('disabled', '')
    one.options = [{ value: 'a', title: 'A' }]
    document.body.replaceChildren(one)
    const usable = () => [...one.querySelectorAll('button, input, select')].some((part) => !part.disabled)
    expect([one.disabled, usable()]).toEqual([true, false])
    one.disabled = false
    expect([one.hasAttribute('disabled'), usable()]).toEqual([false, true])
    one.disabled = true
    expect([one.hasAttribute('disabled'), usable()]).toEqual([true, false])
  })
})

describe('a few choices in a row', () => {
  it('say what stands behind each, such as how many there are', () => {
    document.body.innerHTML = '<fd-segmented label="What to list"></fd-segmented>'
    const one = document.querySelector('fd-segmented')
    const read = () => [...one.querySelectorAll('button')].map((button) => button.textContent)
    one.options = [{ value: 'open', title: 'Open', note: '6' }, { value: 'old', title: 'Archive', note: 0 }, { value: 'specs', title: 'Specs' }]
    expect(read()).toEqual(['Open 6', 'Archive 0', 'Specs'])
    one.options = [{ value: 'open', title: 'Open', note: '5' }, { value: 'old', title: 'Archive', note: 1 }, { value: 'specs', title: 'Specs' }]
    expect(read()).toEqual(['Open 5', 'Archive 1', 'Specs'])
  })
})

describe('a list of choices', () => {
  const choices = (attributes, options = [{ value: 'a', title: 'A' }, { value: 'b', title: 'B' }]) => {
    document.body.innerHTML = `<fd-select ${attributes}></fd-select>`
    const one = document.querySelector('fd-select')
    one.options = options
    return [...one.querySelectorAll('option')].map((option) => [option.textContent, option.disabled])
  }
  it('says how things are where that is none of them, and does not offer it', () => {
    expect(choices('value="" placeholder="Mixed"')).toEqual([['Mixed', true], ['A', false], ['B', false]])
    expect(document.querySelector('select').value).toBe('')
  })
})

describe('a colour field', () => {
  it('says that it has none, or that several have not the same', () => {
    document.body.innerHTML = '<fd-color label="Fill"></fd-color>'
    const color = document.querySelector('fd-color')
    const chip = color.querySelector('.fd-chip')
    expect([chip.hasAttribute('data-none'), chip.hasAttribute('data-mixed')]).toEqual([true, false])
    color.setAttribute('placeholder', 'Mixed')
    expect(chip.hasAttribute('data-mixed')).toBe(true)
    color.value = '#ff0000'
    expect([chip.hasAttribute('data-none'), chip.hasAttribute('data-mixed')]).toEqual([false, false])
  })

  const tokens = { '--accent': '#2e6b4f', '--ink': '#21201c' }
  const colored = (names) => {
    document.body.innerHTML = '<fd-color label="Fill" value="#ffffff"></fd-color>'
    const color = document.querySelector('fd-color')
    color.resolve = (value) => value.replace(/var\((--[\w-]+)\)/, (whole, name) => tokens[name] ?? whole)
    color.swatches = names.map((name) => ({ value: `var(${name})`, title: name.slice(2), token: name, shows: tokens[name] }))
    color.addEventListener('change', ({ detail }) => heard(detail.value, detail.token))
    input = color.querySelector('input')
    return color
  }

  it('takes one of the document’s colours by its name, and no token that is not there', () => {
    colored(['--accent', '--ink'])
    type('Accent')
    expect(heard).toHaveBeenLastCalledWith('var(--accent)', '--accent')
    type('--ink')
    expect(heard).toHaveBeenLastCalledWith('var(--ink)', '--ink')
    type('var(--accent)')
    expect(heard).toHaveBeenLastCalledWith('var(--accent)', undefined)
    type('var(--nothing)')
    type('nothing')
    expect(heard).toHaveBeenCalledTimes(3)
    expect(input.value).toBe('accent')
  })

  it('names a token that holds the numbers of a colour, where a function stands around it', () => {
    const color = colored(['--accent'])
    color.swatches = [{ value: 'hsl(var(--bare))', title: 'bare', token: '--bare' }]
    color.value = 'hsl(var(--bare))'
    expect(input.value).toBe('bare')
  })

  it('shows what a token stands for by now', () => {
    const color = colored(['--accent'])
    color.value = 'var(--accent)'
    const chip = color.querySelector('button')
    expect(chip.style.getPropertyValue('--of')).toBe('#2e6b4f')
    color.resolve = () => '#88ddaa' // in the dark
    expect(chip.style.getPropertyValue('--of')).toBe('#88ddaa')
  })

  it('lists the tokens with their names, and finds one where they are many', () => {
    const many = Array.from({ length: 9 }, (_, n) => `--gray-${n + 1}`)
    const color = colored(['--accent', ...many])
    const picker = document.createElement('div')
    const list = color.listed(picker)
    expect(list.querySelector('button').textContent).toBe('accent')
    const find = picker.querySelector('fd-search')
    document.body.append(picker)
    const look = find.querySelector('input')
    look.value = 'gray-7'
    look.dispatchEvent(new Event('input', { bubbles: true }))
    expect([...list.children].filter((row) => !row.hidden).map((row) => row.textContent)).toEqual(['gray-7'])
    picker.close = vi.fn()
    look.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(heard).toHaveBeenLastCalledWith('var(--gray-7)', '--gray-7')
    expect(picker.close).toHaveBeenCalled()
    // Colours without a name are chips.
    color.swatches = [{ value: '#ff0000' }]
    expect(color.listed(document.createElement('div')).textContent).toBe('')
    // Those of another document stand under a word that says so, once.
    color.swatches = [{ value: '#ff0000' }, { value: '#00ff00', group: 'In its folder' }, { value: '#0000ff', group: 'In its folder' }, { value: '#ffffff', group: 'In the project' }]
    expect([...color.listed(document.createElement('div')).children].map((one) => one.textContent || one.tagName)).toEqual(['BUTTON', 'In its folder', 'BUTTON', 'BUTTON', 'In the project', 'BUTTON'])
  })
})

describe('a popover', () => {
  const opened = vi.fn() // jsdom does not know :popover-open
  const toggled = (popover, newState) => {
    opened.mockReturnValue(newState === 'open')
    Object.defineProperty(popover, 'opened', { get: opened, configurable: true })
    popover.dispatchEvent(Object.assign(new Event('toggle'), { newState }))
  }
  const press = (target, key) => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  it('has the Escape key to itself while it is open, but what stands in it hears of it', () => {
    document.body.innerHTML = '<button>Behind</button><fd-popover><input /></fd-popover>'
    const popover = document.querySelector('fd-popover')
    const heard = vi.fn()
    document.body.addEventListener('keydown', ({ key }) => heard(key))
    const behind = document.querySelector('button')
    toggled(popover, 'open')
    expect(press(behind, 'Escape')).toBe(true) // the browser is the one that closes it
    expect(heard).not.toHaveBeenCalled()
    press(behind, 'Delete')
    press(document.querySelector('input'), 'Escape')
    expect(heard.mock.calls).toEqual([['Delete'], ['Escape']])
    toggled(popover, 'closed')
    press(behind, 'Escape')
    expect(heard).toHaveBeenCalledTimes(3)
  })
  it('leaves the Escape key to the page again when it is taken away while it is open', () => {
    document.body.innerHTML = '<button>Behind</button><fd-popover></fd-popover>'
    const popover = document.querySelector('fd-popover')
    const heard = vi.fn()
    toggled(popover, 'open')
    popover.remove()
    opened.mockReturnValue(false) // the browser closes it and tells nobody
    document.querySelector('button').addEventListener('keydown', heard)
    press(document.querySelector('button'), 'Escape')
    expect(heard).toHaveBeenCalledOnce()
  })
  it('is not taken for closed when something in it is', () => {
    document.body.innerHTML = '<fd-popover><fd-popover></fd-popover></fd-popover>'
    const [outer, inner] = document.querySelectorAll('fd-popover')
    const closed = vi.fn()
    outer.addEventListener('close', closed)
    inner.dispatchEvent(Object.assign(new Event('toggle', { bubbles: true }), { newState: 'closed' }))
    expect(closed).not.toHaveBeenCalled()
  })
})

describe('the bar between two panes', () => {
  const bar = (attributes) => {
    document.body.innerHTML = `<div class="fd-columns"><fd-handle for="left" ${attributes}></fd-handle></div>`
    return document.querySelector('fd-handle')
  }
  const left = () => document.querySelector('.fd-columns').style.getPropertyValue('--left')

  it('has the size it is given, within its limits, and its first one again at a double click', () => {
    const handle = bar('size="240" min="200" max="400"')
    expect(left()).toBe('240px')
    handle.value = 900
    expect([left(), handle.value]).toEqual(['400px', 400])
    handle.addEventListener('change', ({ detail }) => heard(detail.value))
    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))
    handle.dispatchEvent(new MouseEvent('dblclick'))
    expect(heard.mock.calls).toEqual([[392], [240]])
    handle.value = 312
    handle.value = null
    expect(left()).toBe('240px')
  })

  it('leaves the size to the page until there is one', () => {
    const handle = bar('')
    expect([left(), handle.getAttribute('aria-valuenow')]).toEqual(['', '240'])
    handle.setAttribute('size', '300')
    expect(left()).toBe('300px')
    // One that somebody chose stays.
    handle.value = 320
    handle.setAttribute('size', '260')
    expect(left()).toBe('320px')
  })
})

describe('the key of a side pane', () => {
  const sized = [] // what the browser calls when the columns get another size
  const wide = (width) => sized.forEach((run) => run([{ contentRect: { width } }]))
  const key = (side) => document.querySelector(`fd-pane-key[for="${side}"]`)
  const pane = (side) => document.querySelector(`#${side}`)
  const state = (side) => ['data-over', 'data-away'].filter((name) => pane(side).hasAttribute(name)).join(' ')
  beforeEach(() => {
    sized.length = 0
    vi.stubGlobal('ResizeObserver', class {
      constructor(run) {
        sized.push(run)
      }
      observe() {}
    })
    document.body.innerHTML = `<div class="fd-columns" style="--left: 240px; --right: 260px">
      <aside class="fd-pane" id="left"><button>In it</button><input /></aside>
      <main><fd-pane-key for="left" room="400"></fd-pane-key><fd-pane-key for="right" room="400" label="the styles" closed></fd-pane-key></main>
      <aside class="fd-pane" id="right" data-side="right"></aside>
    </div>`
    document.body.addEventListener('change', heard)
  })
  afterEach(() => {
    document.body.removeEventListener('change', heard)
    vi.unstubAllGlobals()
  })

  it('puts it away and brings it back, and says what it will do', () => {
    wide(1200)
    expect([state('left'), state('right')]).toEqual(['', 'data-away'])
    expect(key('left').button.getAttribute('aria-label')).toBe('Hide the left pane')
    expect(key('right').button.getAttribute('aria-label')).toBe('Show the styles')
    key('left').button.click()
    expect(state('left')).toBe('data-away')
    expect(key('left').hasAttribute('closed')).toBe(true)
    expect(heard.mock.lastCall[0].detail.value).toBe(false)
    key('left').button.click()
    expect([state('left'), key('left').hasAttribute('closed')]).toEqual(['', false])
  })
  it('lays it over the middle where that gets too little room, away until it is asked for', () => {
    key('right').open = true
    wide(899)
    expect([state('left'), state('right')]).toEqual(['data-over data-away', ''])
    wide(659)
    expect([state('left'), state('right')]).toEqual(['data-over data-away', 'data-over data-away'])
    key('left').button.click()
    expect([state('left'), key('left').hasAttribute('closed')]).toEqual(['data-over', false])
    wide(900)
    expect([state('left'), state('right')]).toEqual(['', ''])
    wide(700)
    expect(state('left')).toBe('data-over data-away')
  })
  it('goes away with Escape when it lies over the page, but not from a field', () => {
    wide(700)
    key('left').button.click()
    const escape = (target) => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    escape(pane('left').querySelector('input'))
    expect(key('left').open).toBe(true)
    escape(pane('left').querySelector('button'))
    expect(key('left').open).toBe(false)
    expect(document.activeElement).toBe(key('left').button)
  })
})

describe('a key press', () => {
  const event = (key, more = {}) => ({ key, code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : '', ...more })
  it('is written as data-keys and the menus have it', () => {
    expect(chord(event('g', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl Shift G')
    expect(chord(event('å', { code: 'KeyA', altKey: true }))).toBe('Alt A')
    expect(chord(event('!', { code: 'Digit1', shiftKey: true }))).toBe('Shift 1')
    expect(chord(event('}', { code: 'BracketRight', ctrlKey: true, shiftKey: true }))).toBe('Ctrl Shift ]')
    expect(chord(event('?', { shiftKey: true }))).toBe('?')
    expect(chord(event('Escape'))).toBe('Escape')
    expect(chord(event('End', { code: 'Numpad1' })), 'the number pad without its numbers').toBe('End')
  })
  it('is the same wherever the keyboard has its letters and signs', () => {
    // a sign that needs Shift, or a digit that does not
    expect(chord(event('/', { code: 'Digit7', shiftKey: true })), 'German').toBe('/')
    expect(chord(event('&', { code: 'Digit1' })), 'French').toBe('1')
    expect(chord(event('-', { code: 'Digit6' })), 'French').toBe('-')
    expect(chord(event('+', { code: 'BracketRight', ctrlKey: true })), 'German').toBe('Ctrl +')
    expect(chord(event('+', { code: 'Digit1', shiftKey: true })), 'Swiss').toBe('Shift 1')
    expect(chord(event('a', { code: 'KeyQ', altKey: true })), 'French').toBe('Alt A')
    // another alphabet, or a letter that is still to come
    expect(chord(event('\u044f', { code: 'KeyZ', ctrlKey: true })), 'Russian').toBe('Ctrl Z')
    expect(chord(event('\u0445', { code: 'BracketLeft', ctrlKey: true })), 'Russian').toBe('Ctrl [')
    expect(chord(event('\u0644\u0627', { code: 'KeyB' })), 'Arabic').toBe('B')
    expect(chord(event('Dead', { code: 'Semicolon' })), 'Greek').toBe(';')
    // AltGr, which the browser says apart from Ctrl and Alt, and Option on a Mac
    expect(chord(event('[', { code: 'Digit8' })), 'German').toBe('[')
    expect(chord(event('{', { code: 'Digit7', ctrlKey: true })), 'German').toBe('Ctrl Shift [')
    const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
    expect(chord(event('[', { code: 'Digit5', altKey: true })), 'German').toBe('[')
    expect(chord(event('[', { code: 'Digit5', altKey: true, shiftKey: true, metaKey: true })), 'French').toBe('Ctrl [')
    expect(chord(event('\u201c', { code: 'BracketLeft', altKey: true })), 'English').toBe('Alt [')
    expect(chord(event('@', { code: 'KeyL', altKey: true })), 'German').toBe('Alt L')
    expect(chord(event('Dead', { code: 'KeyE', altKey: true })), 'English').toBe('Alt E')
    platform.mockRestore()
  })
  it('stands in a tip and in a list of keys as this computer’s keyboard has it', () => {
    expect(caps('Ctrl Shift G', false)).toEqual(['Ctrl', 'Shift', 'G'])
    expect(caps('Ctrl Alt Shift G', true)).toEqual(['⌥', '⇧', '⌘', 'G']) // the order of a Mac's menus
    expect(caps('Ctrl Z or Ctrl Shift Z', true)).toEqual(['⌘', 'Z', 'or', '⇧', '⌘', 'Z'])
    expect(caps('Ctrl click', true)).toEqual(['⌘', 'click'])
    expect(caps('F2', true)).toEqual(['F2'])
    expect(caps('Ctrl Backspace', true)).toEqual(['⌘', '⌫'])
    expect(caps('')).toEqual([])
  })
  it('a tip has the words and each chord of its keys, and a plain title is one', () => {
    vi.useFakeTimers()
    const tipOf = (html) => {
      document.body.replaceChildren(...document.querySelectorAll('.fd-tip'))
      document.body.insertAdjacentHTML('beforeend', html)
      document.body.lastChild.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, composed: true }))
      vi.advanceTimersByTime(400)
      const said = [...document.querySelectorAll('.fd-tip > *')].map((one) => one.textContent)
      window.dispatchEvent(new Event('pointerdown'))
      document.querySelector('.fd-tip').replaceChildren()
      return said
    }
    expect(tipOf('<button data-tip="Group" data-keys="Ctrl G">Group</button>')).toEqual(['Group', 'Ctrl G'])
    expect(tipOf('<button data-tip="Redo" data-keys="Ctrl Y or Ctrl Shift Z"></button>')).toEqual(['Redo', 'Ctrl Y', 'Ctrl Shift Z'])
    expect(tipOf('<b title="The whole path">path</b>')).toEqual(['The whole path'])
    vi.useRealTimers()
  })
  it('is text in a field, and in what is written over', () => {
    const area = Object.assign(document.createElement('textarea'), {})
    expect([isTyping(area), isTyping(document.createElement('button')), isTyping(document)]).toEqual([true, false, false])
  })
})

it('a press that makes something new is one, though it was a double click', () => {
  vi.useFakeTimers()
  const work = vi.fn((name) => name)
  const make = pressOnce(work)
  expect([make('one'), make('two'), make('three')]).toEqual(['one', undefined, undefined])
  vi.advanceTimersByTime(600)
  expect(make('four')).toBe('four')
  expect(work).toHaveBeenCalledTimes(2)
  vi.useRealTimers()
})

describe('a tree', () => {
  const tree = () => {
    const el = document.createElement('fd-tree')
    el.setAttribute('renames', '')
    document.body.replaceChildren(el)
    el.rows = [{ id: 'a', depth: 0, title: 'Card' }, { id: 'b', depth: 0, title: 'Leaf' }]
    return el
  }
  const row = (el, id) => el.querySelector(`[data-id=${id}]`)

  it('keeps the field a name is typed in, whatever is picked, pointed at or put before it meanwhile', () => {
    const el = tree()
    const told = vi.fn()
    el.addEventListener('rename', ({ detail }) => told(detail))
    row(el, 'a').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    const name = el.querySelector('.fd-rename')
    expect(document.activeElement).toBe(name)
    name.value = 'Two dots'
    el.selected = ['a']
    el.hovered = 'a'
    el.rows = [{ id: 'new', depth: 0, title: 'New' }, ...el.rows]
    expect(el.querySelector('.fd-rename')).toBe(name)
    expect(document.activeElement).toBe(name)
    expect(row(el, 'a').style.top).not.toBe('0px')
    name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(told.mock.calls).toEqual([[{ id: 'a', title: 'Two dots' }]])
    expect(el.querySelector('.fd-rename')).toBe(null)
    expect(row(el, 'a').getAttribute('aria-selected')).toBe('true')
  })

  it('has its rows in the page in the order that they show in, whichever of them changes, and leaves the others alone', () => {
    const el = tree()
    const ids = () => [...el.querySelectorAll('[role=treeitem]')].map((one) => one.dataset.id).join()
    const [a, b] = [row(el, 'a'), row(el, 'b')]
    el.rows = [{ id: 'a', depth: 0, title: 'Card', note: 'moves' }, { id: 'b', depth: 0, title: 'Leaf' }]
    expect([ids(), row(el, 'a') === a, row(el, 'b') === b]).toEqual(['a,b', false, true])
    el.rows = [el.rows[1], { id: 'c', depth: 0, title: 'Stem' }, el.rows[0]]
    expect(ids()).toBe('b,c,a')
    el.hovered = 'c'
    expect(ids()).toBe('b,c,a')
  })

  it('shows the pictures of a row in rows that have room for them, and tells which was pressed', () => {
    const el = tree()
    el.setAttribute('tall', '')
    const told = []
    for (const type of ['picture', 'select']) el.addEventListener(type, ({ detail }) => told.push([type, detail.id, detail.picture]))
    el.rows = [{ id: 'a', title: 'Rust', pictures: [{ id: 'layer', src: 'data:,', title: 'Rust' }, { id: 'mask', src: null, title: 'Where it is', on: true }] }, { id: 'b', title: 'Steel' }]
    expect(row(el, 'b').style.top).toBe('40px')
    expect(['a', 'b'].map((id) => row(el, id).getAttribute('aria-label'))).toEqual(['Rust', null])
    const [layer, mask] = row(el, 'a').querySelectorAll('.fd-shot')
    expect([layer.querySelector('img').getAttribute('src'), mask.querySelector('img'), mask.getAttribute('aria-pressed')]).toEqual(['data:,', null, 'true'])
    mask.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true }))
    mask.dispatchEvent(new MouseEvent('click', { button: 0, detail: 1, bubbles: true }))
    expect(told).toEqual([['select', 'a', undefined], ['picture', 'a', 'mask']])
  })

  it('marks where something from another pane would go, and says it as a move does', () => {
    const el = tree()
    el.getBoundingClientRect = () => ({ left: 0, top: 0, right: 200, bottom: 100 })
    expect(el.land(20, 5)).toEqual({ to: 'a', where: 'before' })
    expect(el.land(20, 50)).toEqual({ to: 'b', where: 'after' })
    const [line, ...others] = el.querySelectorAll('.fd-drop')
    expect([others.length, line.style.top]).toEqual([0, '56px'])
    expect([el.land(), el.querySelector('.fd-drop')]).toEqual([null, null])
  })

  it.each([['ContextMenu', false], ['F10', true]])('asks for the menu of the picked row at %s', (key, shiftKey) => {
    const el = tree()
    const told = vi.fn()
    el.addEventListener('menu', ({ detail }) => told(detail.id))
    el.selected = ['b']
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', bubbles: true }))
    expect(told).not.toHaveBeenCalled()
    el.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true }))
    expect(told.mock.calls).toEqual([['b']])
  })

  it('goes on from the row that a key went to, drawn as picked or not, and keeps where a range begins', () => {
    const el = tree()
    el.rows = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, depth: 0, title: id }))
    const told = []
    el.addEventListener('select', ({ detail: { id, range, from } }) => told.push(range ? `${from}-${id}` : id))
    const press = (...keys) => {
      told.length = 0
      for (const key of keys) el.dispatchEvent(new KeyboardEvent('keydown', { key: key.replace('Shift ', ''), shiftKey: key.startsWith('Shift '), bubbles: true }))
      return told.join(' ')
    }
    expect(press('ArrowDown', 'ArrowDown', 'ArrowDown')).toBe('a b c')
    el.selected = ['c']
    expect(press('Shift ArrowUp')).toBe('c-b')
    el.selected = ['b', 'c'] // as an app gives a range back: from the top
    expect(document.getElementById(el.getAttribute('aria-activedescendant')).dataset.id).toBe('b')
    expect(press('Shift ArrowUp')).toBe('c-a')
    el.selected = ['a', 'b', 'c']
    expect(press('Shift ArrowDown', 'Shift ArrowDown', 'Shift ArrowDown')).toBe('c-b c-c c-d')
    // Something else is picked, not from here: the keys go on from that.
    el.selected = ['e']
    expect(press('Shift ArrowUp', 'ArrowUp')).toBe('e-d c')
  })

  it('tells of a picked row, and not of the text that is picked in a name', () => {
    const el = tree()
    const told = vi.fn()
    el.addEventListener('select', ({ detail }) => told(detail))
    el.rename('b')
    el.querySelector('.fd-rename').dispatchEvent(new Event('select', { bubbles: true }))
    expect(told).not.toHaveBeenCalled()
    row(el, 'a').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    expect(told).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }))
  })

  //   card          0..28
  //     head        28..56
  //       title     56..84
  //     body        84..112
  //   foot          112..140
  const nested = () => {
    const el = tree()
    el.setAttribute('moves', '')
    const one = (id, depth, open) => ({ id, depth, title: id, open })
    el.rows = [one('card', 0, true), one('head', 1, true), one('title', 2), one('body', 1), one('foot', 0)]
    return el
  }

  it('has its rows in the page in the order they are seen, each with its place among the ones beside it', () => {
    const el = nested()
    const [card, ...rest] = el.rows
    el.rows = [card, { id: 'new', depth: 1, title: 'new' }, ...rest]
    const said = [...el.querySelectorAll('[role=treeitem]')].map((node) => [node.dataset.id, node.getAttribute('aria-posinset'), node.getAttribute('aria-setsize')].join(' '))
    expect(said).toEqual(['card 1 2', 'new 1 3', 'head 2 3', 'title 1 1', 'body 3 3', 'foot 2 2'])
    el.rows = [el.rows[5], card]
    expect([...el.querySelectorAll('[role=treeitem]')].map((node) => node.dataset.id)).toEqual(['foot', 'card'])
  })

  it('drops where its line shows: in an open row’s first place, or as far out as the pointer is', () => {
    const el = nested()
    const at = (x, y) => {
      const { to, where, top, depth } = el.dropAt(x, y)
      return [where, to, top, depth].join(' ')
    }
    expect(at(60, 14)).toBe('into card 0 0')
    expect(at(60, 3)).toBe('before card 0 0')
    expect(at(60, 26)).toBe('before head 28 1')
    expect(at(60, 54)).toBe('before title 56 2')
    // Below the title comes the body, which is in the card.
    expect(at(60, 80)).toBe('after title 84 2')
    expect(at(21, 80)).toBe('after head 84 1')
    expect(at(0, 80)).toBe('after head 84 1')
    // Below the body comes the foot, beside the card.
    expect(at(60, 108)).toBe('after body 112 1')
    expect(at(0, 108)).toBe('after card 112 0')
    expect(at(0, 900)).toBe('after foot 140 0')
  })

  it('moves a row by a drag, which Escape calls off', () => {
    const el = nested()
    const told = vi.fn()
    el.addEventListener('move', ({ detail }) => told(detail))
    const point = (on, type, clientY) => on.dispatchEvent(new MouseEvent(type, { clientX: 60, clientY, button: 0, bubbles: true }))
    point(row(el, 'foot'), 'pointerdown', 120)
    point(window, 'pointermove', 80)
    const line = el.querySelector('.fd-drop')
    expect(line.style.top).toBe('84px')
    // What draws the rows again meanwhile leaves the line.
    el.hovered = 'body'
    expect(el.querySelector('.fd-drop')).toBe(line)
    const pressed = vi.fn()
    document.body.addEventListener('keydown', pressed, { once: true })
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(pressed).not.toHaveBeenCalled()
    expect(el.querySelector('.fd-drop')).toBe(null)
    point(window, 'pointerup', 80)
    expect(told).not.toHaveBeenCalled()
    point(row(el, 'foot'), 'pointerdown', 120)
    point(window, 'pointermove', 80)
    point(window, 'pointerup', 80)
    expect(told).toHaveBeenCalledExactlyOnceWith({ ids: ['foot'], to: 'title', where: 'after' })
  })
})

it('a key that is held does no more than gets done, and ends when it is let go', async () => {
  let let_go = null
  let done = 0
  const work = () => new Promise((resolve) => (let_go = () => resolve(++done)))
  const first = steady({ repeat: false }, work)
  expect(await steady({ repeat: true }, work)).toBe(undefined)
  let_go()
  expect(await first).toBe(1)
  // The next repeat goes on, and a press of its own always counts.
  const next = steady({ repeat: true }, work)
  const goOn = let_go
  const own = steady({ repeat: false }, work)
  goOn()
  let_go()
  expect(await Promise.all([next, own])).toEqual([2, 3])
  await expect(steady({ repeat: false }, () => Promise.reject(new Error('no')))).rejects.toThrow('no')
  expect(await steady({ repeat: true }, () => 'again')).toBe('again')
})

describe('choices that are handed over again', () => {
  const given = () => [{ value: 'left', title: 'Left' }, { value: 'right', title: 'Right' }]
  it.each([['fd-segmented', 'button'], ['fd-select', 'option']])('%s keeps what somebody may be pressing', (tag, each) => {
    const one = document.createElement(tag)
    one.options = given()
    one.value = 'left'
    document.body.replaceChildren(one)
    const there = [...one.querySelectorAll(each)]
    one.options = given()
    expect([...one.querySelectorAll(each)]).toEqual(there)
    expect(there.every((el) => el.isConnected)).toBe(true)
    one.options = [...given(), { value: 'middle', title: 'Middle' }]
    expect(one.querySelectorAll(each)).toHaveLength(3)
  })
})
