import { afterEach, describe, expect, it, vi } from 'vitest'
import tokens from '@/theme/tokens.json'
import type { IParser } from '@xterm/xterm'
import { binaryBytes, gridFor, holdAnswers, keyAction, loadView, openLink, readTheme, searchDecorations, VIEW_KEY } from './terminal-parts'

function key(code: string, mods: { alt?: boolean; shift?: boolean; ctrl?: boolean; meta?: boolean } = {}) {
  return new KeyboardEvent('keydown', { code, altKey: !!mods.alt, shiftKey: !!mods.shift, ctrlKey: !!mods.ctrl, metaKey: !!mods.meta })
}

// The dark theme's value of a colour token.
function token(name: string): string {
  const found = tokens.color.tokens.find((entry) => entry.name === name)
  if (!found) throw new Error(`no token ${name}`)
  return found.value.dark
}

// setTokens gives the page these tokens' CSS variables, as tokens.css does.
function setTokens(...names: string[]) {
  for (const name of names) document.documentElement.style.setProperty(`--fd-${name}`, token(name))
}

afterEach(() => {
  document.documentElement.removeAttribute('style')
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

describe('keys in a terminal', () => {
  it('hands the app-wide keys to the workbench', () => {
    expect(keyAction(key('KeyM', { alt: true, shift: true }), false, 'other')).toBe('app')
    expect(keyAction(key('KeyM', { alt: true, shift: true }), false, 'mac')).toBe('app')
  })

  it('copies, pastes and finds with Ctrl Shift off a Mac, and leaves Ctrl C to the program', () => {
    expect(keyAction(key('KeyC', { ctrl: true }), false, 'other')).toBeNull() // the interrupt
    expect(keyAction(key('KeyC', { ctrl: true }), true, 'other')).toBe('copy') // with text selected
    expect(keyAction(key('KeyC', { ctrl: true, shift: true }), true, 'other')).toBe('copy')
    expect(keyAction(key('KeyC', { ctrl: true, shift: true }), false, 'other')).toBeNull()
    expect(keyAction(key('KeyV', { ctrl: true, shift: true }), false, 'other')).toBe('paste')
    expect(keyAction(key('KeyV', { ctrl: true }), false, 'other')).toBeNull() // readline's quoted insert
    expect(keyAction(key('KeyV', { ctrl: true }), false, 'windows')).toBe('paste')
    expect(keyAction(key('Insert', { shift: true }), false, 'other')).toBe('paste')
    expect(keyAction(key('Insert', { ctrl: true }), true, 'other')).toBe('copy')
    expect(keyAction(key('KeyF', { ctrl: true, shift: true }), false, 'other')).toBe('find')
    expect(keyAction(key('KeyF', { ctrl: true }), false, 'other')).toBeNull() // forward a character
    expect(keyAction(key('KeyD', { ctrl: true }), false, 'other')).toBeNull()
    expect(keyAction(key('KeyA', { ctrl: true }), false, 'other')).toBeNull()
  })

  it('uses Cmd on a Mac, and leaves Ctrl to the program', () => {
    expect(keyAction(key('KeyC', { meta: true }), true, 'mac')).toBe('copy')
    expect(keyAction(key('KeyC', { meta: true }), false, 'mac')).toBeNull()
    expect(keyAction(key('KeyV', { meta: true }), false, 'mac')).toBe('paste')
    expect(keyAction(key('KeyF', { meta: true }), false, 'mac')).toBe('find')
    expect(keyAction(key('KeyA', { meta: true }), false, 'mac')).toBe('select-all')
    expect(keyAction(key('KeyC', { ctrl: true }), true, 'mac')).toBeNull()
    expect(keyAction(key('KeyV', { ctrl: true, shift: true }), false, 'mac')).toBeNull()
  })

  it('leaves Alt (Option) to the program', () => {
    expect(keyAction(key('KeyF', { alt: true }), false, 'other')).toBeNull()
    expect(keyAction(key('KeyB', { alt: true }), false, 'mac')).toBeNull()
  })
})

describe('the colours', () => {
  it('come from the tokens, the ANSI ones from term-*', () => {
    setTokens('glass', 'glass-ink', 'term-red', 'term-bright-red', 'term-selection')
    const theme = readTheme()
    expect(theme.background).toBe(token('glass'))
    expect(theme.foreground).toBe(token('glass-ink'))
    expect(theme.cursor).toBe(token('glass-ink'))
    expect(theme.cursorAccent).toBe(token('glass'))
    expect(theme.red).toBe(token('term-red'))
    expect(theme.brightRed).toBe(token('term-bright-red'))
    expect(theme.selectionBackground).toBe(token('term-selection'))
    expect('green' in theme).toBe(false) // no token, no value: xterm keeps its own
  })

  it('mark search matches in the yellows, or not at all without them', () => {
    expect(searchDecorations()).toBeUndefined()
    setTokens('term-yellow', 'term-bright-yellow')
    const decorations = searchDecorations()
    expect(decorations).toMatchObject({ matchBackground: token('term-yellow'), activeMatchBackground: token('term-bright-yellow') })
    // The add-on reads them as #rrggbb.
    expect(decorations?.matchBackground).toMatch(/^#[0-9a-f]{6}$/i)
    expect(decorations?.activeMatchBackground).toMatch(/^#[0-9a-f]{6}$/i)
  })
})

describe('links', () => {
  it('open only with Ctrl or Cmd, only http and https, and without a way back', () => {
    const open = vi.fn()
    vi.stubGlobal('open', open)
    openLink(new MouseEvent('click'), 'https://example.com/a')
    expect(open).not.toHaveBeenCalled()
    openLink(new MouseEvent('click', { ctrlKey: true }), 'javascript:alert(1)')
    openLink(new MouseEvent('click', { metaKey: true }), 'file:///etc/passwd')
    expect(open).not.toHaveBeenCalled()
    openLink(new MouseEvent('click', { metaKey: true }), 'https://example.com/a')
    expect(open).toHaveBeenCalledWith('https://example.com/a', '_blank', 'noopener,noreferrer')
  })
})

describe('the panes', () => {
  it('sit side by side when the panel is wide, stacked when it is tall', () => {
    expect(gridFor(1, true).gridTemplateAreas).toBe('"a"')
    expect(gridFor(2, true)).toMatchObject({ gridTemplateAreas: '"a b"', gridTemplateColumns: '1fr 1fr' })
    expect(gridFor(2, false)).toMatchObject({ gridTemplateAreas: '"a" "b"', gridTemplateRows: '1fr 1fr' })
    expect(gridFor(3, true).gridTemplateAreas).toBe('"a b" "a c"')
    expect(gridFor(4, false).gridTemplateAreas).toBe('"a b" "c d"')
    expect(gridFor(0, true).gridTemplateAreas).toBe('"a"')
    expect(gridFor(9, true).gridTemplateAreas).toBe('"a b" "c d"')
  })

  it("are the window's own, and a damaged entry starts afresh", () => {
    expect(loadView()).toEqual({ panes: [], focus: 0 })
    sessionStorage.setItem(VIEW_KEY, JSON.stringify({ panes: ['t1', 't2', 't3', 't4', 't5'], focus: 1 }))
    expect(loadView()).toEqual({ panes: ['t1', 't2', 't3', 't4'], focus: 1 })
    sessionStorage.setItem(VIEW_KEY, '{"panes": [1], "focus": 0}')
    expect(loadView()).toEqual({ panes: [], focus: 0 })
    sessionStorage.setItem(VIEW_KEY, 'not json')
    expect(loadView()).toEqual({ panes: [], focus: 0 })
  })
})

describe("the program's questions", () => {
  // A parser that keeps the handlers: name → handler, as CSI <prefix><intermediates><final>, DCS …, OSC <id>.
  function parser() {
    const handlers = new Map<string, (...args: never[]) => boolean>()
    const id = (kind: string, { prefix = '', intermediates = '', final }: { prefix?: string; intermediates?: string; final: string }) => `${kind} ${prefix}${intermediates}${final}`
    const disposable = { dispose() {} }
    const fake = {
      registerCsiHandler: (ident: { prefix?: string; intermediates?: string; final: string }, handler: never) => (handlers.set(id('CSI', ident), handler), disposable),
      registerDcsHandler: (ident: { prefix?: string; intermediates?: string; final: string }, handler: never) => (handlers.set(id('DCS', ident), handler), disposable),
      registerOscHandler: (ident: number, handler: never) => (handlers.set(`OSC ${ident}`, handler), disposable),
    }
    return { fake: fake as unknown as IParser, handlers }
  }

  it('are held while the page does not answer, and go to xterm.js when it does', () => {
    const { fake, handlers } = parser()
    let answering = false
    const held = holdAnswers(fake, () => answering)
    expect([...handlers.keys()].sort()).toEqual(['CSI $p', 'CSI >c', 'CSI ?$p', 'CSI ?n', 'CSI c', 'CSI n', 'CSI t', 'DCS $q', 'OSC 10', 'OSC 11', 'OSC 12', 'OSC 4'])
    expect(held).toHaveLength(12)
    const call = (name: string, ...args: unknown[]) => (handlers.get(name) as (...a: unknown[]) => boolean)(...args)
    expect(call('CSI c', [0])).toBe(true) // held: xterm.js does not answer
    expect(call('CSI n', [6])).toBe(true)
    expect(call('DCS $q', 'm', [])).toBe(true)
    expect(call('OSC 11', '?')).toBe(true)
    expect(call('OSC 4', '1;?')).toBe(true)
    expect(call('OSC 11', 'rgb:00/00/00')).toBe(false) // setting a colour is no question
    expect(call('CSI t', [18])).toBe(true)
    expect(call('CSI t', [22, 0])).toBe(false) // the title stack is no question
    answering = true
    for (const name of ['CSI c', 'CSI >c', 'CSI n', 'CSI ?n', 'CSI $p', 'CSI ?$p']) expect(call(name, [0]), name).toBe(false)
    expect(call('OSC 10', '?')).toBe(false)
    expect(call('CSI t', [18])).toBe(false)
  })
})

describe('binary input', () => {
  it('keeps one byte per character, as xterm reports a mouse event', () => {
    expect([...binaryBytes('\x1b[M \xff!')]).toEqual([0x1b, 0x5b, 0x4d, 0x20, 0xff, 0x21])
  })
})
