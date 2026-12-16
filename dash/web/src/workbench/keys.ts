// The workbench's keyboard commands, in one table: the handler matches them, and tooltips and menus
// show them. Keys are matched by their position (KeyboardEvent.code), so they are the same on every
// keyboard layout and Option on a Mac does not change them. Alt+Shift is the app's own modifier: the
// browser keeps Ctrl+1..8, Ctrl+W, Ctrl+T and Ctrl+N for itself.

export interface Chord {
  code: string // KeyboardEvent.code
  alt?: boolean
  shift?: boolean
  ctrl?: boolean // Ctrl, or Cmd on a Mac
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
  return command.kind !== 'palette'
}

const KEY_NAMES: Record<string, string> = {
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  PageDown: 'PgDn',
  PageUp: 'PgUp',
}

// describe writes a chord the way the tooltip shows it: "Alt Shift M", or "⌥⇧M" on a Mac.
export function describe(chord: Chord, mac = isMac()): string {
  const key = KEY_NAMES[chord.code] ?? chord.code.replace(/^Key|^Digit/, '')
  if (mac) return `${chord.ctrl ? '⌘' : ''}${chord.alt ? '⌥' : ''}${chord.shift ? '⇧' : ''}${key}`
  return [chord.ctrl && 'Ctrl', chord.alt && 'Alt', chord.shift && 'Shift', key].filter(Boolean).join(' ')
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
  const found = KEYMAP.find(
    ([chord]) =>
      chord.code === event.code && !!chord.ctrl === ctrl && !!chord.alt === event.altKey && !!chord.shift === event.shiftKey,
  )
  if (!found) return undefined
  const target = event.target as HTMLElement | null
  if (typeof target?.closest === 'function' && target.closest('[data-terminal]')) return isGlobal(found[1]) ? found[1] : undefined
  const typing = !!target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  if (typing && found[1].kind !== 'palette') return undefined
  return found[1]
}
