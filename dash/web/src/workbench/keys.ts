// The workbench's keyboard commands, in one table: the handler matches them, and tooltips and menus
// show them. Keys are matched by their position (KeyboardEvent.code), so they are the same on every
// keyboard layout and Option on a Mac does not change them. Alt+Shift is the app's own modifier: the
// browser keeps Ctrl+1..8, Ctrl+W, Ctrl+T and Ctrl+N for itself.
import { inDesktop } from '@/lib/desktop'

export interface Chord {
  code: string // KeyboardEvent.code
  alt?: boolean
  shift?: boolean
  ctrl?: boolean // Ctrl, or Cmd on a Mac
  key?: string // matched by the character it types instead (KeyboardEvent.key): "?" is not on one key everywhere
}

export type Direction = 'left' | 'right' | 'up' | 'down'

export type Command =
  | { kind: 'layout'; index: number }
  | { kind: 'panel'; index: number }
  | { kind: 'dock'; side: 'left' | 'bottom' | 'right' }
  | { kind: 'focus'; direction: Direction }
  | { kind: 'move'; direction: Direction }
  | { kind: 'maximize' }
  | { kind: 'float' }
  | { kind: 'popout' }
  | { kind: 'close' }
  | { kind: 'next-tab' }
  | { kind: 'previous-tab' }
  | { kind: 'new-run' }
  | { kind: 'palette' }
  | { kind: 'keys' }
  | { kind: 'zoom'; by: -1 | 0 | 1 }

const ARROWS: [string, Direction][] = [
  ['ArrowLeft', 'left'],
  ['ArrowRight', 'right'],
  ['ArrowUp', 'up'],
  ['ArrowDown', 'down'],
]

const DIGITS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0']

export const KEYMAP: [Chord, Command][] = [
  ...DIGITS.slice(0, 9).map((code, index): [Chord, Command] => [{ code, alt: true, shift: true }, { kind: 'layout', index }]),
  ...DIGITS.map((code, index): [Chord, Command] => [{ code, ctrl: true, alt: true }, { kind: 'panel', index }]),
  [{ code: 'KeyL', alt: true, shift: true }, { kind: 'dock', side: 'left' }],
  [{ code: 'KeyJ', alt: true, shift: true }, { kind: 'dock', side: 'bottom' }],
  [{ code: 'KeyR', alt: true, shift: true }, { kind: 'dock', side: 'right' }],
  ...ARROWS.map(([code, direction]): [Chord, Command] => [{ code, alt: true, shift: true }, { kind: 'focus', direction }]),
  ...ARROWS.map(([code, direction]): [Chord, Command] => [{ code, ctrl: true, alt: true, shift: true }, { kind: 'move', direction }]),
  [{ code: 'KeyM', alt: true, shift: true }, { kind: 'maximize' }],
  [{ code: 'KeyF', alt: true, shift: true }, { kind: 'float' }],
  [{ code: 'KeyO', alt: true, shift: true }, { kind: 'popout' }],
  [{ code: 'KeyW', alt: true, shift: true }, { kind: 'close' }],
  [{ code: 'PageDown', alt: true, shift: true }, { kind: 'next-tab' }],
  [{ code: 'PageUp', alt: true, shift: true }, { kind: 'previous-tab' }],
  [{ code: 'KeyN', alt: true, shift: true }, { kind: 'new-run' }],
  [{ code: 'KeyK', ctrl: true }, { kind: 'palette' }],
  [{ code: 'Slash', key: '?' }, { kind: 'keys' }],
  [{ code: 'Equal', ctrl: true }, { kind: 'zoom', by: 1 }],
  [{ code: 'Minus', ctrl: true }, { kind: 'zoom', by: -1 }],
  [{ code: 'Digit0', ctrl: true }, { kind: 'zoom', by: 0 }],
]

// ALIASES are second chords for a command, which match takes and the keys sheet does not show: Ctrl + is
// Ctrl Shift = on many keyboards, and the number pad has its own keys.
const ALIASES: [Chord, Command][] = [
  [{ code: 'Equal', ctrl: true, shift: true }, { kind: 'zoom', by: 1 }],
  [{ code: 'NumpadAdd', ctrl: true }, { kind: 'zoom', by: 1 }],
  [{ code: 'NumpadSubtract', ctrl: true }, { kind: 'zoom', by: -1 }],
  [{ code: 'Numpad0', ctrl: true }, { kind: 'zoom', by: 0 }],
]

const DIRECTION_WORDS: Record<Direction, string> = { left: 'to the left', right: 'to the right', up: 'above', down: 'below' }

// words name a command as the palette, the keys sheet and Settings show it: one table for the app.
export function words(command: Command): string {
  switch (command.kind) {
    case 'layout':
      return `Layout ${command.index + 1} of the bank`
    case 'panel':
      return `Panel ${command.index + 1} of the rail`
    case 'dock':
      return `Show or hide the ${command.side} dock`
    case 'focus':
      return `Go to the panel ${DIRECTION_WORDS[command.direction]}`
    case 'move':
      return `Move the panel ${DIRECTION_WORDS[command.direction]}`
    case 'maximize':
      return 'Maximise the panel, or restore it'
    case 'float':
      return 'Float the panel, or dock it in the centre'
    case 'popout':
      return 'Open the panel in its own window'
    case 'close':
      return 'Close the panel'
    case 'next-tab':
      return 'Next tab'
    case 'previous-tab':
      return 'Previous tab'
    case 'new-run':
      return 'Start a new run'
    case 'palette':
      return 'Search or run a command'
    case 'keys':
      return 'Show the keyboard keys'
    case 'zoom':
      return command.by > 0 ? 'Make the interface bigger' : command.by < 0 ? 'Make the interface smaller' : 'Interface back to its default size'
  }
}

// KEY_GROUPS is the keyboard map in the order the keys sheet and Settings show it.
export const KEY_GROUPS: { title: string; kinds: Command['kind'][] }[] = [
  { title: 'The app', kinds: ['palette', 'new-run', 'keys', 'zoom'] },
  { title: 'Layouts and panels', kinds: ['layout', 'panel'] },
  { title: 'Docks', kinds: ['dock'] },
  { title: 'The active panel', kinds: ['focus', 'move', 'maximize', 'float', 'popout', 'close', 'next-tab', 'previous-tab'] },
]

// IN_PALETTE are the palette's own keys, for the keys sheet.
export const IN_PALETTE: [string, string][] = [
  ['↑ ↓', 'Move through the results'],
  ['Enter', 'Open the result'],
  ['Ctrl Enter', 'Open it beside: a panel next to the active one, a run or task without leaving the layout'],
  ['Esc', 'Close the palette'],
]

export function sameCommand(a: Command, b: Command): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

export function chordFor(command: Command): Chord | undefined {
  return KEYMAP.find(([, c]) => sameCommand(c, command))?.[0]
}

export type Platform = 'mac' | 'windows' | 'other'

export function platform(): Platform {
  if (typeof navigator === 'undefined') return 'other'
  const name = navigator.platform || navigator.userAgent
  if (/Mac|iPhone|iPad/.test(name)) return 'mac'
  return /Win/.test(name) ? 'windows' : 'other'
}

function isMac(): boolean {
  return platform() === 'mac'
}

// isGlobal: the commands the app keeps while a terminal has the keys. Every other key goes to the
// terminal, Ctrl K too: shells use it (it cuts the line after the cursor).
export function isGlobal(command: Command): boolean {
  return command.kind !== 'palette' && command.kind !== 'keys' && command.kind !== 'zoom'
}

const KEY_NAMES: Record<string, string> = {
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  PageDown: 'PgDn',
  PageUp: 'PgUp',
  Equal: '+',
  Minus: '−',
}

// describe writes a chord the way the tooltip shows it: "Alt Shift M", or "⌥⇧M" on a Mac.
export function describe(chord: Chord, mac = isMac()): string {
  if (chord.key) return chord.key
  const key = KEY_NAMES[chord.code] ?? chord.code.replace(/^Key|^Digit/, '')
  if (mac) return `${chord.ctrl ? '⌘' : ''}${chord.alt ? '⌥' : ''}${chord.shift ? '⇧' : ''}${key}`
  return [chord.ctrl && 'Ctrl', chord.alt && 'Alt', chord.shift && 'Shift', key].filter(Boolean).join(' ')
}

// available says whether command works where the page is: a panel opens in a window of its own only
// in a browser (the desktop window opens no second window: lib/desktop.ts).
export function available(command: Command): boolean {
  return command.kind !== 'popout' || !inDesktop()
}

export function shortcut(command: Command): string | undefined {
  const chord = chordFor(command)
  return chord && describe(chord)
}

// match is the command a key press means, if any. Typing in a field is never a command, except the
// palette's Ctrl K; in a terminal (an element inside [data-terminal]) the global commands are, and
// nothing else.
export function match(event: KeyboardEvent): Command | undefined {
  const ctrl = event.ctrlKey || event.metaKey
  const found = [...KEYMAP, ...ALIASES].find(([chord]) =>
    chord.key
      ? event.key === chord.key && !ctrl && !event.altKey
      : chord.code === event.code && !!chord.ctrl === ctrl && !!chord.alt === event.altKey && !!chord.shift === event.shiftKey,
  )
  if (!found) return undefined
  const target = event.target as HTMLElement | null
  if (typeof target?.closest === 'function' && target.closest('[data-terminal]')) return isGlobal(found[1]) ? found[1] : undefined
  const typing = !!target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  if (typing && found[1].kind !== 'palette') return undefined
  return found[1]
}

// takenByApp says whether a chord is one of the app's own (or a second chord of one): an extension's
// key never takes it.
export function takenByApp(chord: Chord): boolean {
  return [...KEYMAP, ...ALIASES].some(([c]) => !c.key && c.code === chord.code && !!c.ctrl === !!chord.ctrl && !!c.alt === !!chord.alt && !!c.shift === !!chord.shift)
}

// pressed says whether a key press is the chord.
export function pressed(event: KeyboardEvent, chord: Chord): boolean {
  return chord.code === event.code && !!chord.ctrl === (event.ctrlKey || event.metaKey) && !!chord.alt === event.altKey && !!chord.shift === event.shiftKey
}

// heldByDialog says whether a key pressed on target belongs to a dialog that keeps the keys to itself.
// A floating group of the workbench is a dialog to dockview (role="dialog", aria-modal="false"), but it
// is part of the workbench: its keys are the workbench's, Float to dock it again included.
export function heldByDialog(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('[role="dialog"]:not(.dv-resize-container), [role="alertdialog"]')
}
