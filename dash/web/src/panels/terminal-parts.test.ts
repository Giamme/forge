import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import tokens from '@/theme/tokens.json'
import type { IParser } from '@xterm/xterm'
import { DEFAULT_FONT_SIZE } from '@/lib/terminals'
import { binaryBytes, copiedText, countOf, folderNames, holdAnswers, keyAction, letGo, loadShown, openLink, readTheme, searchDecorations, SHOWN_KEY, textSize, typedPaths, wordIn } from './terminal-parts'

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
    expect(keyAction(key('KeyM', { alt: true, shift: true }), {}, 'other')).toBe('app')
    expect(keyAction(key('KeyM', { alt: true, shift: true }), {}, 'mac')).toBe('app')
  })

  it('copies, pastes and finds with Ctrl Shift off a Mac, and leaves Ctrl C to the program', () => {
    expect(keyAction(key('KeyC', { ctrl: true }), {}, 'other')).toBeNull() // the interrupt
    expect(keyAction(key('KeyC', { ctrl: true }), { selected: true }, 'other')).toBe('copy') // with text selected
    expect(keyAction(key('KeyC', { ctrl: true, shift: true }), { selected: true }, 'other')).toBe('copy')
    expect(keyAction(key('KeyC', { ctrl: true, shift: true }), {}, 'other')).toBeNull()
    expect(keyAction(key('KeyV', { ctrl: true, shift: true }), {}, 'other')).toBe('paste')
    expect(keyAction(key('KeyV', { ctrl: true }), {}, 'other')).toBeNull() // readline's quoted insert
    expect(keyAction(key('KeyV', { ctrl: true }), {}, 'windows')).toBe('paste')
    expect(keyAction(key('Insert', { shift: true }), {}, 'other')).toBe('paste')
    expect(keyAction(key('Insert', { ctrl: true }), { selected: true }, 'other')).toBe('copy')
    expect(keyAction(key('KeyF', { ctrl: true, shift: true }), {}, 'other')).toBe('find')
    expect(keyAction(key('KeyF', { ctrl: true }), {}, 'other')).toBeNull() // forward a character
    expect(keyAction(key('KeyD', { ctrl: true }), {}, 'other')).toBeNull()
    expect(keyAction(key('KeyA', { ctrl: true }), {}, 'other')).toBeNull()
  })

  it('uses Cmd on a Mac, and leaves Ctrl to the program', () => {
    expect(keyAction(key('KeyC', { meta: true }), { selected: true }, 'mac')).toBe('copy')
    expect(keyAction(key('KeyC', { meta: true }), {}, 'mac')).toBeNull()
    expect(keyAction(key('KeyV', { meta: true }), {}, 'mac')).toBe('paste')
    expect(keyAction(key('KeyF', { meta: true }), {}, 'mac')).toBe('find')
    expect(keyAction(key('KeyA', { meta: true }), {}, 'mac')).toBe('select-all')
    expect(keyAction(key('KeyC', { ctrl: true }), { selected: true }, 'mac')).toBeNull()
    expect(keyAction(key('KeyV', { ctrl: true, shift: true }), {}, 'mac')).toBeNull()
  })

  it('starts a new line in a harness with Shift Enter, and leaves it to any other program', () => {
    expect(keyAction(key('Enter', { shift: true }), { harness: true }, 'other')).toBe('new-line')
    expect(keyAction(key('NumpadEnter', { shift: true }), { harness: true }, 'mac')).toBe('new-line')
    expect(keyAction(key('Enter', { shift: true }), {}, 'other')).toBeNull()
    expect(keyAction(key('Enter'), { harness: true }, 'other')).toBeNull()
    expect(keyAction(key('Enter', { shift: true, ctrl: true }), { harness: true }, 'other')).toBeNull()
    // While an input method composes, Enter is its own.
    expect(keyAction(new KeyboardEvent('keydown', { code: 'Enter', shiftKey: true, isComposing: true }), { harness: true }, 'other')).toBeNull()
  })

  it('makes the text bigger and smaller by the sign that is typed, wherever the keyboard has it', () => {
    const terminal = document.createElement('div')
    terminal.dataset.terminal = ''
    document.body.append(terminal)
    const press = (init: KeyboardEventInit, os: 'mac' | 'other') => {
      let action: ReturnType<typeof keyAction> | undefined
      terminal.addEventListener('keydown', (event) => (action = keyAction(event, {}, os)), { once: true })
      terminal.dispatchEvent(new KeyboardEvent('keydown', init))
      return action
    }
    expect(press({ key: '=', code: 'Equal', ctrlKey: true }, 'other')).toBe('bigger')
    expect(press({ key: '+', code: 'BracketRight', ctrlKey: true }, 'other')).toBe('bigger') // an Italian keyboard
    expect(press({ key: '-', code: 'Slash', ctrlKey: true }, 'other')).toBe('smaller')
    expect(press({ key: '0', code: 'Digit0', ctrlKey: true }, 'other')).toBe('usual')
    expect(press({ key: '_', code: 'Minus', ctrlKey: true, shiftKey: true }, 'other')).toBeNull() // Emacs and readline undo
    expect(press({ key: '+', code: 'BracketRight', metaKey: true }, 'mac')).toBe('bigger')
    expect(press({ key: '-', code: 'Slash', ctrlKey: true }, 'mac')).toBeNull()
    terminal.remove()
  })

  it('leaves Alt (Option) to the program', () => {
    expect(keyAction(key('KeyF', { alt: true }), {}, 'other')).toBeNull()
    expect(keyAction(key('KeyB', { alt: true }), {}, 'mac')).toBeNull()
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

  it('make the match that a search shows stand out, which is what is selected then', () => {
    setTokens('glass', 'glass-ink', 'term-yellow', 'term-selection', 'term-selection-inactive')
    expect(readTheme(true)).toMatchObject({ selectionBackground: token('term-yellow'), selectionInactiveBackground: token('term-yellow'), selectionForeground: token('glass') })
    expect('selectionForeground' in readTheme()).toBe(false) // what one selects keeps its program's colours
  })

  it('leave the text of the other matches as it is: the add-on only marks where they are', () => {
    setTokens('term-yellow')
    expect(searchDecorations()).toEqual({ matchOverviewRuler: token('term-yellow'), activeMatchColorOverviewRuler: token('term-yellow') })
  })
})

describe('the search', () => {
  it('counts the matches, or says that there are more than it counts', () => {
    expect([{ index: 11, count: 12 }, { index: -1, count: 1000 }, { index: 0, count: 0 }, { index: -1, count: 7 }].map(countOf)).toEqual(['12 of 12', '1000+', 'No match', '7'])
  })

  it('takes a word that is selected, not a page of text', () => {
    expect(wordIn('fix-the-login')).toBe('fix-the-login')
    for (const none of ['', '   ', 'two\nlines', 'x'.repeat(201)]) expect(wordIn(none)).toBeNull()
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

  it('say how they open when pressed alone, where they lead, and open from there', () => {
    const open = vi.fn()
    vi.stubGlobal('open', open)
    const add = vi.spyOn(toast, 'add').mockReturnValue('')
    openLink(new MouseEvent('click'), 'file:///etc/passwd')
    expect(add).not.toHaveBeenCalled()
    openLink(new MouseEvent('click'), `https://example.com/${'a'.repeat(100)}`)
    const [notice] = add.mock.calls[0]
    expect(notice).toMatchObject({ title: 'Ctrl click opens a link', description: `https://example.com/${'a'.repeat(59)}…` })
    expect(open).not.toHaveBeenCalled()
    notice.actionProps!.onClick!({} as never)
    expect(open).toHaveBeenCalledWith(`https://example.com/${'a'.repeat(100)}`, '_blank', 'noopener,noreferrer')
  })
})

it('the size of the text goes by a pixel, within what can be read', () => {
  expect([textSize(13, 1), textSize(13, -1), textSize(17, 0)]).toEqual([14, 12, DEFAULT_FONT_SIZE])
  let small = 13
  let big = 13
  for (let n = 0; n < 40; n++) [small, big] = [textSize(small, -1), textSize(big, 1)]
  expect([textSize(small, -1), textSize(big, 1)]).toEqual([small, big])
})

describe('the terminal that the drawer shows', () => {
  it("is the window's own", () => {
    expect(loadShown()).toBeNull()
    sessionStorage.setItem(SHOWN_KEY, 't2')
    expect(loadShown()).toBe('t2')
  })
})

describe('what a program copies for the user', () => {
  const base64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)))

  it('is its text', () => {
    expect(copiedText(`c;${base64('git switch dev ✓')}`)).toBe('git switch dev ✓')
    expect(copiedText(`;${base64('a')}`)).toBe('a')
  })

  it('is nothing for a question, for what is no text, and for more than one would paste', () => {
    for (const data of ['c;?', 'c;', '', 'c', 'c;***', `c;${btoa('\xff\xfe')}`, `c;${'QUFB'.repeat(300_000)}`]) expect(copiedText(data), data.slice(0, 12)).toBeNull()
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

describe('a terminal that loses the keys', () => {
  it('is told so when the page does not say it: its tile was covered by another one', () => {
    const element = document.body.appendChild(document.createElement('div'))
    const textarea = element.appendChild(document.createElement('textarea'))
    const lost = vi.fn(() => element.classList.remove('focus'))
    textarea.addEventListener('focus', () => element.classList.add('focus'))
    textarea.addEventListener('blur', lost)
    textarea.focus()
    letGo({ element, textarea })
    expect(lost).not.toHaveBeenCalled() // it has them
    // What a browser does as the element is taken out: another one has the keys, and no event says so.
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(document.body)
    letGo({ element, textarea })
    letGo({ element, textarea })
    expect(lost).toHaveBeenCalledTimes(1)
    vi.restoreAllMocks()
    element.remove()
  })
})

describe('binary input', () => {
  it('keeps one byte per character, as xterm reports a mouse event', () => {
    expect([...binaryBytes('\x1b[M \xff!')]).toEqual([0x1b, 0x5b, 0x4d, 0x20, 0xff, 0x21])
  })
})

describe('the names of folders', () => {
  it('are their last part, and the part above it where two end the same', () => {
    expect(folderNames(['/src/forge', '/old/forge/', '/src/shop', '/'])).toEqual([
      { path: '/src/forge', name: 'src/forge' },
      { path: '/old/forge/', name: 'old/forge' },
      { path: '/src/shop', name: 'shop' },
      { path: '/', name: '/' },
    ])
    expect(folderNames(['C:\\src\\forge', 'D:\\forge']).map((folder) => folder.name)).toEqual(['src\\forge', 'D:\\forge'])
  })
})

describe('the paths of dropped files', () => {
  it.each([
    ['other', '/bin/bash', '/home/me/a b (1).txt', String.raw`/home/me/a\ b\ \(1\).txt`],
    ['mac', '/bin/zsh', "/Users/me/It's $5 & `more`.png", String.raw`/Users/me/It\'s\ \$5\ \&\ \`more\`.png`],
    ['mac', '/bin/zsh', '/Users/me/~/#1/Perché 三.md', String.raw`/Users/me/\~/\#1/Perché\ 三.md`],
    ['other', '/usr/bin/pwsh', "/home/me/It's $5", "'/home/me/It''s $5'"],
    ['other', '/usr/bin/nu', String.raw`/home/me/It's "5" \ $6`, String.raw`"/home/me/It's \"5\" \\ $6"`],
    ['windows', 'powershell.exe', String.raw`C:\Users\me\plan-2.txt`, String.raw`C:\Users\me\plan-2.txt`],
    ['windows', String.raw`C:\Program Files\PowerShell\7\pwsh.exe`, String.raw`C:\It’s $(calc).txt`, String.raw`'C:\It’’s $(calc).txt'`],
    ['windows', 'cmd.exe', String.raw`C:\Users\me\Q&A.txt`, String.raw`"C:\Users\me\Q&A.txt"`],
    ['windows', String.raw`C:\Program Files\Git\bin\bash.exe`, String.raw`C:\Users\me\It's.txt`, String.raw`'C:\Users\me\It'\''s.txt'`],
  ] as const)('mean to the shell what they are: %s, %s, %s', (os, program, path, typed) => {
    expect(typedPaths([path], program, os)).toEqual({ text: `${typed} `, left: 0 })
  })

  it('stand beside each other, and one that would press a key is left out', () => {
    expect(typedPaths(['/a', '/b c', '/d\nrm -rf x', '/e\x1b[201~'], 'zsh', 'mac')).toEqual({ text: String.raw`/a /b\ c `, left: 2 })
    expect(typedPaths([], 'zsh', 'mac')).toEqual({ text: '', left: 0 })
  })
})
