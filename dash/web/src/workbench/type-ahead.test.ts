// What one types while a terminal starts goes into that terminal, in order, and not to what had the keys before.
import { fireEvent } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TerminalInfo } from '@/lib/terminals'
import { startToType, takesTyped, textOf } from './type-ahead'

const starts = vi.hoisted(() => [] as { resolve: (info: { id: string }) => void; reject: (error: Error) => void }[])
vi.mock('./tiles', () => ({ startTerminal: () => new Promise((resolve, reject) => starts.push({ resolve, reject })) }))

let id = 0
let came: HTMLTextAreaElement // the terminal that has the keys
let went: string[] // what it got

// terminal is one on the page, which notes the keys that come to it.
function terminal(got: string[]): HTMLTextAreaElement {
  const element = document.createElement('div')
  element.dataset.terminal = ''
  const field = element.appendChild(document.createElement('textarea'))
  field.addEventListener('keydown', (event) => got.push(event.key))
  field.addEventListener('paste', () => got.push('a paste'))
  document.body.append(element)
  return field
}

// start starts a terminal as a key does; shows has it on the page, and answers what is typed into it.
function start() {
  const name = `t${++id}`
  const started = startToType({})
  const { resolve, reject } = starts.pop()!
  return {
    name,
    fails: async () => {
      reject(new Error('no'))
      await expect(started).rejects.toThrow('no')
    },
    comes: async () => {
      resolve({ id: name } as TerminalInfo)
      await started
    },
    shows: () => {
      const keys: string[] = []
      const typed: string[] = []
      const field = terminal(keys)
      const leave = takesTyped(name, field.parentElement!, (text, pasted) => typed.push(pasted ? `pasted ${text}` : text))
      return { field, keys, typed, leave }
    },
  }
}

const type = (keys: string, at: Element = document.activeElement!) => [...keys].forEach((key) => fireEvent.keyDown(at, { key }))

beforeEach(() => {
  vi.useFakeTimers()
  went = []
  came = terminal(went)
  came.focus()
})

afterEach(() => {
  vi.runAllTimers() // the wait is over
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

describe('what is typed while a terminal starts', () => {
  it('goes into it once it shows, and until it has the keys', async () => {
    const one = start()
    type('ls')
    fireEvent.keyDown(came, { key: 'Enter' })
    await one.comes()
    type('p')
    const { field, keys, typed } = one.shows()
    expect(typed).toEqual(['l', 's', '\r', 'p'])
    type('w')
    expect(typed.at(-1)).toBe('w')
    expect(went).toEqual([])
    field.focus()
    type('d')
    expect(keys).toEqual(['d'])
    expect(typed).toHaveLength(5)
    // From then on a key goes where the keys are.
    came.focus()
    type('x')
    expect(went).toEqual(['x'])
  })

  it('goes into one that shows before the app has answered', async () => {
    const one = start()
    type('l')
    const { typed } = one.shows()
    type('s')
    expect(typed).toEqual([])
    await one.comes()
    expect(typed).toEqual(['l', 's'])
  })

  it('goes on to the next one when two are started', async () => {
    const first = start()
    type('a')
    const next = start()
    type('b')
    await first.comes()
    await next.comes()
    expect(first.shows().typed).toEqual(['a'])
    expect(next.shows().typed).toEqual(['b'])
  })

  it('is over at a press of the pointer, or a key for something else', async () => {
    const next = { key: 'ArrowRight', code: 'ArrowRight', altKey: true, shiftKey: true }
    for (const away of [() => fireEvent.pointerDown(document.body), () => fireEvent.keyDown(came, { key: 'F5' }), () => fireEvent.keyDown(came, next)]) {
      went.length = 0
      const one = start()
      type('ls')
      away()
      type('x')
      expect(went.at(-1)).toBe('x')
      await one.comes()
      expect(one.shows().typed).toEqual(['l', 's'])
    }
  })

  it('leaves a dialog that opens meanwhile its keys', () => {
    start()
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    const field = dialog.appendChild(document.createElement('input'))
    document.body.append(dialog)
    const heard = vi.fn()
    field.addEventListener('keydown', heard)
    // One that fades has no use for them.
    type('a', field)
    expect(heard).not.toHaveBeenCalled()
    dialog.dataset.open = ''
    type('b', field)
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it('is nothing when it does not start, and the keys go on', async () => {
    const one = start()
    type('ls')
    await one.fails()
    type('x')
    expect(went).toEqual(['x'])
    expect(one.shows().typed).toEqual([])
  })

  it('leaves out the key that started it, still held down', async () => {
    const one = start()
    fireEvent.keyDown(came, { key: 'Enter', repeat: true })
    fireEvent.keyDown(came, { key: 'Enter', repeat: true })
    type('l')
    fireEvent.keyDown(came, { key: 'l', repeat: true })
    await one.comes()
    expect(one.shows().typed).toEqual(['l', 'l'])
    expect(went).toEqual([])
  })

  it('has a paste as one', async () => {
    const one = start()
    type('a')
    fireEvent.keyDown(came, { key: 'V', code: 'KeyV', ctrlKey: true, shiftKey: true })
    fireEvent.paste(came, { clipboardData: { getData: () => 'some\nwords' } })
    await one.comes()
    expect(one.shows().typed).toEqual(['a', 'pasted some\nwords'])
    expect(went).toEqual(['V']) // the browser's to act on: it pastes
  })

  it('waits five seconds at most, and runs nothing in a terminal that one opens later', async () => {
    const one = start()
    type('ls')
    await one.comes()
    vi.advanceTimersByTime(5_000)
    type('x')
    expect(went).toEqual(['x'])
    expect(one.shows().typed).toEqual([])
  })

  it('comes from an extension’s page too, which has the keys again when none starts', async () => {
    const page = document.body.appendChild(document.createElement('iframe'))
    page.focus()
    expect(document.activeElement).toBe(page)
    // As a browser does it: jsdom leaves the page the keys.
    page.blur = () => {
      came.focus()
      came.blur()
    }
    const one = start()
    expect(document.activeElement).toBe(document.body)
    type('l')
    await one.fails()
    expect(document.activeElement).toBe(page)
  })
})

describe('what a key types into a terminal', () => {
  const of = (key: string, more: KeyboardEventInit = {}) => textOf(new KeyboardEvent('keydown', { key, ...more }))

  it('is its sign, or the code of a key that writes none', () => {
    expect([of('a'), of('È', { shiftKey: true }), of(' '), of('?', { shiftKey: true })]).toEqual(['a', 'È', ' ', '?'])
    expect([of('Enter'), of('Tab'), of('Backspace'), of('Escape')]).toEqual(['\r', '\t', '\x7f', '\x1b'])
    expect([of('ArrowUp'), of('ArrowLeft')]).toEqual(['\x1b[A', '\x1b[D'])
    expect([of('r', { ctrlKey: true }), of('v', { ctrlKey: true, code: 'KeyV' })]).toEqual(['\x12', '\x16'])
    expect(of('@', { ctrlKey: true, altKey: true, modifierAltGraph: true })).toBe('@')
  })

  it('is not said yet by what others follow', () => {
    for (const key of ['Shift', 'Control', 'Alt', 'Meta', 'Dead', 'Process']) expect(of(key)).toBeUndefined()
    expect(of('a', { isComposing: true })).toBeUndefined()
    expect(of('V', { ctrlKey: true, shiftKey: true, code: 'KeyV' })).toBeUndefined()
    expect(of('Insert', { shiftKey: true, code: 'Insert' })).toBeUndefined()
  })

  it('is nothing for the app’s keys, and for what a terminal is not sent', () => {
    expect(of('T', { altKey: true, shiftKey: true, code: 'KeyT' })).toBeNull()
    expect([of('F5'), of('ArrowLeft', { altKey: true }), of('Tab', { ctrlKey: true })]).toEqual([null, null, null])
  })

  it('is a sign with Option on a Mac, where Cmd V pastes', () => {
    expect(of('@', { altKey: true })).toBeNull()
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
    expect(of('@', { altKey: true, code: 'Semicolon' })).toBe('@')
    expect(of('v', { metaKey: true, code: 'KeyV' })).toBeUndefined()
    expect(of('t', { metaKey: true, code: 'KeyT' })).toBeNull()
    expect(of('c', { ctrlKey: true, code: 'KeyC' })).toBe('\x03')
  })
})
