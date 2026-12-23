// The workbench's keyboard commands, in one table: the handler matches them, and tooltips and menus
// show them. Keys are matched by their position (KeyboardEvent.code), so they are the same on every
// keyboard layout and Option on a Mac does not change them. Alt+Shift is the app's own modifier. The
// areas are on Ctrl 1 to 7, the user's first two views on Ctrl 8 and 9, the sidebar on Ctrl B and the
// drawer on Ctrl J (Ayoub, 2026-12-21); a browser tab keeps Ctrl+1..8 for itself, so each also has an
// Alt Shift chord, which the tooltips show there. Back and Forward are the browser's own (Alt Left and
// Right, Cmd [ and ] on a Mac, the mouse's side buttons): the history handles them in one place (history.ts).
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
  | { kind: 'area'; index: number }
  | { kind: 'view'; index: number }
  | { kind: 'region'; region: 'sidebar' | 'detail' | 'drawer' }
  | { kind: 'back' }
  | { kind: 'forward' }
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

// both binds a command to its Ctrl chord and its Alt Shift one: the Ctrl one first (the one tooltips
// show) in the app's own window, the Alt Shift one in a browser tab, where the browser keeps Ctrl B, J
// and the digits.
const both = (ctrl: Chord, alt: Chord, command: Command, desktop: boolean): [Chord, Command][] =>
  desktop ? [[ctrl, command], [alt, command]] : [[alt, command], [ctrl, command]]

// The areas and views: Ctrl digits in the app's own window, Alt Shift digits in a browser tab (whose
// Ctrl digits switch tabs). The first chord of a command is the one tooltips show.
const numbered = (desktop: boolean): [Chord, Command][] => {
  const ctrl = (code: string): Chord => ({ code, ctrl: true })
  const alt = (code: string): Chord => ({ code, alt: true, shift: true })
  const out: [Chord, Command][] = []
  DIGITS.slice(0, 9).forEach((code, index) => {
    const command: Command = index < 7 ? { kind: 'area', index } : { kind: 'view', index: index - 7 }
    out.push(...both(ctrl(code), alt(code), command, desktop))
  })
  return out
}

export const KEYMAP: [Chord, Command][] = [
  ...numbered(inDesktop()),
  ...both({ code: 'KeyB', ctrl: true }, { code: 'KeyL', alt: true, shift: true }, { kind: 'region', region: 'sidebar' }, inDesktop()),
  ...both({ code: 'KeyJ', ctrl: true }, { code: 'KeyJ', alt: true, shift: true }, { kind: 'region', region: 'drawer' }, inDesktop()),
  [{ code: 'KeyR', alt: true, shift: true }, { kind: 'region', region: 'detail' }],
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
    case 'area':
      return `Area ${command.index + 1} of the bar`
    case 'view':
      return `Your view ${command.index + 1} on the bar`
    case 'region':
      return `Show or hide the ${command.region === 'detail' ? 'detail pane' : command.region}`
    case 'back':
      return 'Back'
    case 'forward':
      return 'Forward'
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
  { title: 'Areas and views', kinds: ['area', 'view'] },
  { title: 'Regions', kinds: ['region'] },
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

// isGlobal: the commands the app keeps while a terminal has the keys: those on the app's own modifier
// (Alt Shift). Every other key goes to the terminal, Ctrl K, Ctrl B, Ctrl J and Ctrl digits too: shells
// and programs use them.
export function isGlobal(command: Command, chord?: Chord): boolean {
  if (chord && !(chord.alt && chord.shift)) return false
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

// written is a chord as an extension's page writes it, "Ctrl Shift G", in the way of describe: "⌘⇧G" on a Mac.
export function written(keys: string, mac = isMac()): string {
  if (!mac) return keys
  return keys.replace(/\bCtrl /, '⌘').replace(/\bAlt /, '⌥').replace(/\bShift /, '⇧').replace(/\b(Delete|Del|Backspace)$/, '⌫')
}

// available says whether command works where the page is: a panel opens in a window of its own only
// in a browser (the desktop window opens no second window: lib/desktop.ts).
export function available(command: Command): boolean {
  return command.kind !== 'popout' || !inDesktop()
}

// historyKeys are the browser's own keys for Back and Forward, as the app shows them: Cmd [ and ] on a
// Mac, where Alt and an arrow move by a word.
export function historyKeys(mac = isMac()): { back: string; forward: string } {
  return mac ? { back: '⌘[', forward: '⌘]' } : { back: 'Alt ←', forward: 'Alt →' }
}

export function shortcut(command: Command): string | undefined {
  const chord = chordFor(command)
  return chord && describe(chord)
}

// freeInField: the commands the app keeps while one writes in a field: those whose keys write nothing there
// and move nothing in its text. "?" is a character. On a Mac so are the Option keys, whose arrows go by
// words, and Control has the line's own editing keys: there it is the Cmd ones.
function freeInField(chord: Chord, event: KeyboardEvent, mac: boolean): boolean {
  if (chord.key) return false
  return mac ? !chord.alt && event.metaKey : true
}

// match is the command a key press means, if any. In a field, what writes or edits is never a command; the
// palette's Ctrl K always is, and in a text with a format of its own (contenteditable) nothing else. In a
// terminal (an element inside [data-terminal]) the global commands are, and nothing else.
export function match(event: KeyboardEvent, mac = isMac()): Command | undefined {
  const ctrl = event.ctrlKey || event.metaKey
  const found = [...KEYMAP, ...ALIASES].find(([chord]) =>
    chord.key
      ? event.key === chord.key && !ctrl && !event.altKey
      : chord.code === event.code && !!chord.ctrl === ctrl && !!chord.alt === event.altKey && !!chord.shift === event.shiftKey,
  )
  if (!found) return undefined
  const target = event.target as HTMLElement | null
  if (typeof target?.closest === 'function' && target.closest('[data-terminal]')) return isGlobal(found[1], found[0]) ? found[1] : undefined
  const [chord, command] = found
  if (command.kind === 'palette' || !target) return command
  if (target.isContentEditable) return undefined
  return !['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || freeInField(chord, event, mac) ? command : undefined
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
