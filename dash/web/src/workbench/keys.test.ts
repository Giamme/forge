import { describe, expect, it } from 'vitest'
import { chordFor, describe as describeChord, heldByDialog, KEY_GROUPS, KEYMAP, match, sameCommand, words, written, type Command } from './keys'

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

  it('leaves a text with a format of its own every key but the palette’s', () => {
    const editor = document.createElement('div')
    editor.contentEditable = 'true'
    Object.defineProperty(editor, 'isContentEditable', { value: true })
    expect(press('KeyF', { alt: true, shift: true }, editor)).toBeUndefined()
    expect(press('KeyB', { ctrl: true }, editor)).toBeUndefined() // bold
    expect(press('KeyK', { ctrl: true }, editor)).toEqual({ kind: 'palette' })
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
    for (const [, command] of KEYMAP) expect(words(command), JSON.stringify(command)).toMatch(/^[A-Z]/)
    const grouped = new Set(KEY_GROUPS.flatMap((g) => g.kinds))
    for (const [, command] of KEYMAP) expect(grouped.has(command.kind), command.kind).toBe(true)
  })
})

describe('describe', () => {
  it('writes a chord as the tooltips show it', () => {
    expect(describeChord({ code: 'KeyM', alt: true, shift: true }, false)).toBe('Alt Shift M')
    expect(describeChord({ code: 'Digit3', ctrl: true, alt: true }, false)).toBe('Ctrl Alt 3')
    expect(describeChord({ code: 'ArrowLeft', ctrl: true, alt: true, shift: true }, false)).toBe('Ctrl Alt Shift ←')
    expect(describeChord({ code: 'KeyM', alt: true, shift: true }, true)).toBe('⌥⇧M')
    expect(describeChord({ code: 'KeyK', ctrl: true }, true)).toBe('⌘K')
  })

  it('writes the keys of an extension’s menu in the same way', () => {
    const all = ['Ctrl D', 'Ctrl Alt Shift V', 'Shift F10', 'Del', 'Ctrl Backspace', 'Page up']
    expect(all.map((keys) => written(keys, false))).toEqual(all)
    expect(all.map((keys) => written(keys, true))).toEqual(['⌘D', '⌘⌥⇧V', '⇧F10', '⌫', '⌘⌫', 'Page up'])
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
