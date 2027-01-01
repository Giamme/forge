import { afterEach, describe, expect, it, vi } from 'vitest'
import { chordFor, commandsHere, describe as describeChord, frameChords, goesOn, heldByDialog, KEY_GROUPS, KEYMAP, macKeys, match, sameCommand, shortcut, words, written, type Command } from './keys'

function press(code: string, mods: { alt?: boolean; shift?: boolean; ctrl?: boolean; meta?: boolean; key?: string } = {}, target?: HTMLElement | null, mac = false) {
  const event = new KeyboardEvent('keydown', {
    code,
    key: mods.key ?? '',
    altKey: !!mods.alt,
    shiftKey: !!mods.shift,
    ctrlKey: !!mods.ctrl,
    metaKey: !!mods.meta,
    bubbles: true,
  })
  if (target) Object.defineProperty(event, 'target', { value: target })
  return match(event, mac)
}

describe('the keymap', () => {
  it('has one command per chord, and at most two chords per command: a Ctrl one and an Alt Shift one', () => {
    const chords = KEYMAP.map(([chord]) => JSON.stringify(chord))
    expect(new Set(chords).size).toBe(chords.length)
    const count = new Map<string, number>()
    for (const [, command] of KEYMAP) count.set(JSON.stringify(command), (count.get(JSON.stringify(command)) ?? 0) + 1)
    for (const [command, n] of count) {
      if (n === 1) continue
      expect(n, command).toBe(2)
      const pair = KEYMAP.filter(([, c]) => JSON.stringify(c) === command).map(([chord]) => chord)
      expect(pair.some((c) => c.ctrl && !c.alt) && pair.some((c) => c.alt && c.shift && !c.ctrl), command).toBe(true)
    }
  })

  it('goes on while a key is held down only with what goes a step at a time', () => {
    const on = KEYMAP.map(([, command]) => command).filter(goesOn)
    expect([...new Set(on.map(({ kind }) => kind))].sort()).toEqual(['focus', 'move', 'next-tab', 'previous-tab', 'redo', 'undo', 'zoom'])
  })

  it('goes to the seven areas and the first two views on Ctrl 1 to 9, and on Alt Shift 1 to 9', () => {
    for (let i = 0; i < 9; i++) {
      const command: Command = i < 7 ? { kind: 'area', index: i } : { kind: 'view', index: i - 7 }
      expect(press(`Digit${i + 1}`, { ctrl: true })).toEqual(command)
      expect(press(`Digit${i + 1}`, { alt: true, shift: true })).toEqual(command)
    }
    expect(press('KeyB', { ctrl: true })).toEqual({ kind: 'region', region: 'sidebar' })
    expect(press('KeyJ', { ctrl: true })).toEqual({ kind: 'region', region: 'drawer' })
  })

  it('has a key for every region and docking action', () => {
    const docking: Command[] = [
      { kind: 'region', region: 'sidebar' },
      { kind: 'region', region: 'detail' },
      { kind: 'region', region: 'drawer' },
      ...(['left', 'right', 'up', 'down'] as const).flatMap((direction): Command[] => [
        { kind: 'focus', direction },
        { kind: 'move', direction },
      ]),
      { kind: 'maximize' },
      { kind: 'float' },
      { kind: 'popout' },
      { kind: 'close' },
      { kind: 'next-tab' },
      { kind: 'previous-tab' },
    ]
    for (const command of docking) expect(chordFor(command), JSON.stringify(command)).toBeDefined()
  })

  it('leaves the browser its own keys', () => {
    for (const code of ['KeyW', 'KeyT', 'KeyN', 'Tab', 'KeyL']) {
      expect(press(code, { ctrl: true })).toBeUndefined()
      expect(press(code, { meta: true })).toBeUndefined()
    }
  })
})

describe('match', () => {
  it('finds areas, regions and panel commands by key position', () => {
    expect(press('Digit1', { alt: true, shift: true })).toEqual({ kind: 'area', index: 0 })
    expect(press('Digit0', { ctrl: true, alt: true })).toBeUndefined()
    expect(press('KeyJ', { alt: true, shift: true })).toEqual({ kind: 'region', region: 'drawer' })
    expect(press('ArrowLeft', { alt: true, shift: true })).toEqual({ kind: 'focus', direction: 'left' })
    expect(press('ArrowUp', { ctrl: true, alt: true, shift: true })).toEqual({ kind: 'move', direction: 'up' })
    expect(press('KeyM', { alt: true, shift: true })).toEqual({ kind: 'maximize' })
    expect(press('KeyK', { meta: true })).toEqual({ kind: 'palette' }) // Cmd on a Mac
  })

  it('knows a key that a program presses without its place by what it types', () => {
    expect(press('', { ctrl: true, key: 'j' })).toEqual({ kind: 'region', region: 'drawer' })
    expect(press('', { ctrl: true, key: '2' })).toEqual({ kind: 'area', index: 1 })
    expect(press('', { alt: true, shift: true, key: 'M' })).toEqual({ kind: 'maximize' })
    expect(press('', { alt: true, shift: true, key: 'ArrowLeft' })).toEqual({ kind: 'focus', direction: 'left' })
    expect(press('', { ctrl: true })).toBeUndefined()
  })

  it('wants the exact modifiers', () => {
    expect(press('KeyM', { alt: true })).toBeUndefined()
    expect(press('KeyM', { alt: true, shift: true, ctrl: true })).toBeUndefined()
    expect(press('KeyM')).toBeUndefined()
  })

  it('keeps its keys while one writes in a field, those that write nothing there', () => {
    const field = document.createElement('textarea')
    expect(press('KeyK', { ctrl: true }, field)).toEqual({ kind: 'palette' })
    expect(press('Digit2', { ctrl: true }, field)).toEqual({ kind: 'area', index: 1 })
    expect(press('Equal', { ctrl: true }, field)).toEqual({ kind: 'zoom', by: 1 })
    expect(press('KeyB', { ctrl: true }, field)).toEqual({ kind: 'region', region: 'sidebar' })
    expect(press('KeyM', { alt: true, shift: true }, field)).toEqual({ kind: 'maximize' })
    expect(press('Digit2', {}, field)).toBeUndefined()
  })

  it('leaves a field on a Mac what Option and Control write and edit there', () => {
    const field = document.createElement('textarea')
    expect(press('Digit2', { meta: true }, field, true)).toEqual({ kind: 'area', index: 1 })
    expect(press('KeyB', { ctrl: true }, field, true)).toBeUndefined() // one character back
    expect(press('KeyM', { alt: true, shift: true }, field, true)).toBeUndefined() // a letter with an accent
    expect(press('ArrowLeft', { alt: true, shift: true }, field, true)).toBeUndefined() // a word more is selected
    expect(press('ArrowLeft', { alt: true, shift: true }, null, true)).toEqual({ kind: 'focus', direction: 'left' })
    expect(press('KeyK', { ctrl: true }, field, true)).toEqual({ kind: 'palette' })
  })

  it('leaves a text whose words can be bold the keys for that, and is a field to it otherwise', () => {
    const editor = document.createElement('div')
    editor.contentEditable = 'true'
    Object.defineProperty(editor, 'isContentEditable', { value: true })
    expect(press('KeyB', { ctrl: true }, editor)).toBeUndefined() // bold
    expect(press('KeyZ', { ctrl: true }, editor)).toBeUndefined()
    expect(press('KeyK', { ctrl: true }, editor)).toEqual({ kind: 'palette' })
    expect(press('Digit2', { ctrl: true }, editor)).toEqual({ kind: 'area', index: 1 })
    expect(press('KeyB', { ctrl: true }, editor, true)).toBeUndefined() // on a Mac, one character back
    editor.contentEditable = 'plaintext-only'
    expect(press('KeyB', { ctrl: true }, editor)).toEqual({ kind: 'region', region: 'sidebar' })
  })

  it('gives a terminal every key but the app-wide ones', () => {
    // xterm takes its keys in a textarea inside the terminal's box.
    const box = document.createElement('div')
    box.setAttribute('data-terminal', '')
    const textarea = document.createElement('textarea')
    box.append(textarea)
    expect(press('KeyM', { alt: true, shift: true }, textarea)).toEqual({ kind: 'maximize' })
    expect(press('ArrowLeft', { alt: true, shift: true }, textarea)).toEqual({ kind: 'focus', direction: 'left' })
    expect(press('Digit2', { alt: true, shift: true }, textarea)).toEqual({ kind: 'area', index: 1 })
    expect(press('Digit2', { ctrl: true }, textarea)).toBeUndefined() // the Ctrl chords are the terminal's
    expect(press('KeyB', { ctrl: true }, textarea)).toBeUndefined() // tmux's prefix
    expect(press('KeyJ', { ctrl: true }, textarea)).toBeUndefined()
    expect(press('KeyK', { ctrl: true }, textarea)).toBeUndefined() // readline's kill-line
    expect(press('KeyK', { meta: true }, textarea)).toBeUndefined()
    expect(press('KeyC', { ctrl: true }, textarea)).toBeUndefined()
  })
})

describe('Back and Forward', () => {
  it('are on the keys that every browser has them on, in a field too', () => {
    const field = document.createElement('input')
    for (const at of [null, field]) {
      expect(press('ArrowLeft', { alt: true }, at)).toEqual({ kind: 'back' })
      expect(press('ArrowRight', { alt: true }, at)).toEqual({ kind: 'forward' })
      expect(press('BracketLeft', { meta: true }, at, true)).toEqual({ kind: 'back' })
      expect(press('BracketRight', { meta: true }, at, true)).toEqual({ kind: 'forward' })
    }
    expect(press('ArrowLeft', { alt: true }, null, true)).toBeUndefined() // a word to the left, on a Mac
    expect(press('BracketLeft', { ctrl: true }, null, true)).toBeUndefined()
    expect(press('BracketLeft', { ctrl: true })).toBeUndefined()
  })

  it('leave a terminal its word to the left', () => {
    const box = document.createElement('div')
    box.setAttribute('data-terminal', '')
    expect(press('ArrowLeft', { alt: true }, box)).toBeUndefined()
    expect(press('BracketLeft', { meta: true }, box, true)).toEqual({ kind: 'back' })
  })
})

describe('the keys that an extension’s page hands on', () => {
  it('are all with Ctrl, Alt or Cmd that the app has a use for there, and no other', () => {
    for (const mac of [false, true]) {
      const chords = frameChords(mac)
      for (const [chord] of [...KEYMAP, ...(mac ? macKeys(false) : [])]) expect(chords.includes(chord), JSON.stringify(chord)).toBe(!chord.key)
      for (const { code, letter = '', ctrl, alt, shift } of chords) {
        expect(!!ctrl || !!alt, code).toBe(true)
        expect(press(code, { ctrl: ctrl && !mac, meta: ctrl && mac, alt, shift, key: letter }, null, mac), code).toBeDefined()
      }
    }
    expect(frameChords(false)).toContainEqual({ code: 'ArrowLeft', alt: true })
    expect(frameChords(true)).toContainEqual({ code: 'BracketLeft', ctrl: true })
    expect(frameChords(true)).not.toContainEqual({ code: 'ArrowLeft', alt: true })
  })
})

describe('undo and redo', () => {
  const at = (tag: string) => document.createElement(tag)

  it('are on the keys that every program has them on, and on Alt Shift Z and Y', () => {
    expect(press('KeyZ', { ctrl: true, key: 'z' })).toEqual({ kind: 'undo' })
    expect(press('KeyZ', { ctrl: true, shift: true, key: 'Z' })).toEqual({ kind: 'redo' })
    expect(press('KeyY', { ctrl: true, key: 'y' })).toEqual({ kind: 'redo' })
    expect(press('KeyZ', { alt: true, shift: true, key: 'Z' })).toEqual({ kind: 'undo' })
    expect(press('KeyY', { alt: true, shift: true, key: 'Y' })).toEqual({ kind: 'redo' })
  })

  it('go by the letter that is typed, by its place where the keyboard writes another alphabet', () => {
    // A German keyboard has Z where others have Y.
    expect(press('KeyY', { ctrl: true, key: 'z' })).toEqual({ kind: 'undo' })
    expect(press('KeyZ', { ctrl: true, key: 'y' })).toEqual({ kind: 'redo' })
    expect(press('KeyZ', { ctrl: true, key: 'я' })).toEqual({ kind: 'undo' }) // a Russian one
    expect(press('KeyW', { ctrl: true, key: 'z' })).toEqual({ kind: 'undo' }) // a French one
  })

  it('are a field’s and an extension’s own while one is in it; the Alt Shift ones are the app’s', () => {
    for (const tag of ['input', 'textarea', 'iframe']) {
      expect(press('KeyZ', { ctrl: true, key: 'z' }, at(tag)), tag).toBeUndefined()
      expect(press('KeyY', { ctrl: true, key: 'y' }, at(tag)), tag).toBeUndefined()
      expect(press('KeyZ', { alt: true, shift: true, key: 'Z' }, at(tag)), tag).toEqual({ kind: 'undo' })
    }
    expect(press('KeyZ', { ctrl: true, key: 'z' }, at('button'))).toEqual({ kind: 'undo' })
  })
})

describe('a terminal on a Mac', () => {
  const inTerminal = () => {
    const box = document.createElement('div')
    box.setAttribute('data-terminal', '')
    return box.appendChild(document.createElement('textarea'))
  }

  it('leaves the app its keys on Cmd, which no program in it gets, but those of its own text size', () => {
    const on = (code: string, mods: object = {}) => press(code, { meta: true, ...mods }, inTerminal(), true)
    expect(on('KeyK')).toEqual({ kind: 'palette' })
    expect(on('Digit2')).toEqual({ kind: 'area', index: 1 })
    expect(on('KeyJ')).toEqual({ kind: 'region', region: 'drawer' })
    expect(on('Equal')).toBeUndefined()
    expect(on('Minus')).toBeUndefined()
    // Control and a letter are the program's, on a Mac as anywhere.
    expect(press('KeyK', { ctrl: true }, inTerminal(), true)).toBeUndefined()
    expect(press('KeyJ', { ctrl: true }, inTerminal(), true)).toBeUndefined()
  })

  it('has the keys of a Mac’s programs in the app’s own window, where the browser keeps none of them', () => {
    expect(macKeys(true).map(([chord, command]) => [describeChord(chord, true), command])).toEqual([
      ['⌘N', { kind: 'new-chat' }],
      ['⌘T', { kind: 'terminal' }],
      ['⌘O', { kind: 'open-folder' }],
      ['⌘D', { kind: 'split', to: 'right' }],
      ['⇧⌘D', { kind: 'split', to: 'below' }],
      ['⌘W', { kind: 'close-front' }],
      ['⇧⌘A', { kind: 'waiting' }], // in a field too, where Option writes
      ['⌘,', { kind: 'settings' }],
      ['⌘F', { kind: 'find' }],
      ['⌘G', { kind: 'find-next' }],
      ['⇧⌘G', { kind: 'find-previous' }],
    ])
    expect(macKeys(false)).toEqual([])
    expect(press('KeyT', { meta: true }, null, true)).toBeUndefined() // this is a browser
  })
})

// The tables are made as the page's first lines run, and the window's bridge comes once the page has loaded.
describe('the keys that the app’s own window shows', () => {
  const inWindow = async (webview: object, platform: string) => {
    vi.resetModules()
    for (const [name, value] of Object.entries(webview)) vi.stubGlobal(name, value)
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
    const { shortcut: shown } = await import('./keys')
    return [{ kind: 'area', index: 1 }, { kind: 'region', region: 'drawer' }, { kind: 'new-chat' }, { kind: 'terminal' }, { kind: 'open-folder' }].map((command) => shown(command as Command))
  }
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('are the short ones, which a browser keeps for itself', async () => {
    const webkit = { messageHandlers: { external: {} } }
    expect(await inWindow({ webkit }, 'MacIntel')).toEqual(['⌘2', '⌘J', '⌘N', '⌘T', '⌘O'])
    expect(await inWindow({ webkit }, 'Linux x86_64')).toEqual(['Ctrl 2', 'Ctrl J', 'Alt Shift N', 'Alt Shift T', 'Ctrl O'])
    vi.unstubAllGlobals()
    expect(await inWindow({ chrome: { webview: {} } }, 'Win32')).toEqual(['Ctrl 2', 'Ctrl J', 'Alt Shift N', 'Alt Shift T', 'Ctrl O'])
    vi.unstubAllGlobals()
    expect(await inWindow({ webkit: {}, chrome: {} }, 'MacIntel')).toEqual(['⌥⇧2', '⌥⇧J', '⌥⇧N', '⌥⇧T', undefined]) // Safari, Chrome
  })
})

describe('the settings key', () => {
  it('is Ctrl and a comma, wherever the keyboard has it, but in a browser on a Mac, whose key it is', () => {
    expect(press('Comma', { ctrl: true, key: ',' })).toEqual({ kind: 'settings' })
    expect(press('KeyM', { ctrl: true, key: ',' })).toEqual({ kind: 'settings' }) // a French keyboard
    expect(press('Comma', { ctrl: true, key: ',' }, document.createElement('textarea'))).toEqual({ kind: 'settings' })
    expect(press('Comma', { key: ',' })).toBeUndefined()
    expect(press('Comma', { ctrl: true, alt: true, key: ',' })).toBeUndefined()
    expect(press('Comma', { meta: true, key: ',' }, null, true)).toBeUndefined()
    expect(press('Comma', { ctrl: true, key: ',' }, null, true)).toBeUndefined()
    expect(shortcut({ kind: 'settings' })).toBe('Ctrl ,')
    expect(commandsHere(false)).toContainEqual({ kind: 'settings' })
    expect(commandsHere(true)).not.toContainEqual({ kind: 'settings' })
  })
})

describe('the keys sheet key', () => {
  it('is ?, wherever the layout puts it, and never while typing or in a terminal', () => {
    expect(press('Slash', { shift: true, key: '?' })).toEqual({ kind: 'keys' })
    expect(press('Minus', { shift: true, key: '?' })).toEqual({ kind: 'keys' }) // an AZERTY keyboard
    expect(press('Slash', { key: '/' })).toBeUndefined()
    expect(press('Slash', { shift: true, ctrl: true, key: '?' })).toBeUndefined()
    expect(press('Slash', { shift: true, key: '?' }, document.createElement('input'))).toBeUndefined()
    const box = document.createElement('div')
    box.setAttribute('data-terminal', '')
    const textarea = document.createElement('textarea')
    box.append(textarea)
    expect(press('Slash', { shift: true, key: '?' }, textarea)).toBeUndefined()
    expect(describeChord(chordFor({ kind: 'keys' })!)).toBe('?')
  })
})

describe('the keyboard map', () => {
  it('names every command, and shows every kind in a group', () => {
    const all = [...commandsHere(false), ...macKeys(true).map(([, command]) => command)]
    for (const command of all) expect(words(command), JSON.stringify(command)).toMatch(/^[A-Z]/)
    const grouped = new Set(KEY_GROUPS.flatMap((g) => g.kinds))
    for (const command of all) expect(grouped.has(command.kind), command.kind).toBe(true)
  })
})

describe('describe', () => {
  it('writes a chord as the tooltips show it', () => {
    expect(describeChord({ code: 'KeyM', alt: true, shift: true }, false)).toBe('Alt Shift M')
    expect(describeChord({ code: 'Digit3', ctrl: true, alt: true }, false)).toBe('Ctrl Alt 3')
    expect(describeChord({ code: 'ArrowLeft', ctrl: true, alt: true, shift: true }, false)).toBe('Ctrl Alt Shift ←')
    expect(describeChord({ code: 'KeyM', alt: true, shift: true }, true)).toBe('⌥⇧M')
    expect(describeChord({ code: 'KeyK', ctrl: true }, true)).toBe('⌘K')
    expect(describeChord({ code: 'ArrowLeft', ctrl: true, alt: true, shift: true }, true)).toBe('⌥⇧⌘←') // the order of a Mac
  })

  it('writes the keys of an extension’s menu in the same way', () => {
    const all = ['Ctrl D', 'Ctrl Alt Shift V', 'Shift F10', 'Del', 'Ctrl Backspace', 'Page up']
    expect(all.map((keys) => written(keys, false))).toEqual(all)
    expect(all.map((keys) => written(keys, true))).toEqual(['⌘D', '⌥⇧⌘V', '⇧F10', '⌫', '⌘⌫', 'Page up'])
    expect(written('Ctrl + and Ctrl − step through it, Ctrl 0 resets it.', true)).toBe('⌘+ and ⌘− step through it, ⌘0 resets it.')
  })

  it('names each command the same way the table does', () => {
    expect(sameCommand({ kind: 'area', index: 2 }, { kind: 'area', index: 2 })).toBe(true)
    expect(sameCommand({ kind: 'area', index: 2 }, { kind: 'area', index: 3 })).toBe(false)
    expect(sameCommand({ kind: 'region', region: 'detail' }, { kind: 'region', region: 'drawer' })).toBe(false)
  })
})

describe('the interface size keys', () => {
  it('step it with Ctrl + and Ctrl −, the number pad too, and Ctrl 0 resets it', () => {
    const press = (code: string, shift = false) =>
      match(new KeyboardEvent('keydown', { code, key: code, ctrlKey: true, shiftKey: shift }))
    expect(press('Equal')).toEqual({ kind: 'zoom', by: 1 })
    expect(press('Equal', true)).toEqual({ kind: 'zoom', by: 1 })
    expect(press('NumpadSubtract')).toEqual({ kind: 'zoom', by: -1 })
    expect(press('Minus')).toEqual({ kind: 'zoom', by: -1 })
    expect(press('Digit0')).toEqual({ kind: 'zoom', by: 0 })
  })

  it('go by their signs, wherever a keyboard has them', () => {
    const type = (code: string, key: string, shift = false) => match(new KeyboardEvent('keydown', { code, key, ctrlKey: true, shiftKey: shift }))
    expect(type('BracketRight', '+')).toEqual({ kind: 'zoom', by: 1 }) // an Italian keyboard
    expect(type('Slash', '-')).toEqual({ kind: 'zoom', by: -1 })
    expect(type('Digit1', '+', true)).toEqual({ kind: 'zoom', by: 1 }) // a Swiss one
  })
})

describe('keys in a dialog', () => {
  it('stay in a dialog, but not in a floating panel, which dockview marks as one', () => {
    document.body.innerHTML = `
      <div role="dialog"><button id="in-dialog"></button></div>
      <div role="alertdialog"><button id="in-alert"></button></div>
      <div class="dv-resize-container" role="dialog" aria-modal="false"><div id="floating-tab" class="dv-tab"></div></div>
      <button id="outside"></button>`
    expect(heldByDialog(document.getElementById('in-dialog'))).toBe(true)
    expect(heldByDialog(document.getElementById('in-alert'))).toBe(true)
    expect(heldByDialog(document.getElementById('floating-tab'))).toBe(false)
    expect(heldByDialog(document.getElementById('outside'))).toBe(false)
    expect(heldByDialog(window)).toBe(false)
    document.body.innerHTML = ''
  })
})
