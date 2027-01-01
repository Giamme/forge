// The workbench's keyboard commands, in one table: the handler matches them, and tooltips and menus
// show them. Keys are matched by their position (KeyboardEvent.code), so they are the same on every
// keyboard layout and Option on a Mac does not change them; those that every program has on a letter or a
// sign (undo, zoom) by what they type. Alt+Shift is the app's own modifier. The
// areas are on Ctrl 1 to 7, the user's first two views on Ctrl 8 and 9, the sidebar on Ctrl B and the
// drawer on Ctrl J (Ayoub, 2026-12-21); a browser tab keeps Ctrl+1..8 for itself, so each also has an
// Alt Shift chord, which the tooltips show there. Back and Forward are on the browser's own keys (Alt Left and
// Right, Cmd [ and ] on a Mac), as are the mouse's side buttons: the history handles them in one place (history.ts).
import { inDesktop } from '@/lib/desktop'

export interface Chord {
  code: string // KeyboardEvent.code
  alt?: boolean
  shift?: boolean
  ctrl?: boolean // Ctrl, or Cmd on a Mac
  key?: string // matched by the character it types instead (KeyboardEvent.key): "?" is not on one key everywhere
  letter?: string // matched by the letter it types, whatever its place: Z is another key on a German keyboard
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
  | { kind: 'terminal' }
  | { kind: 'waiting' }
  | { kind: 'split'; to: 'right' | 'below' }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'new-chat' }
  | { kind: 'open-folder' }
  | { kind: 'palette' }
  | { kind: 'keys' }
  | { kind: 'zoom'; by: -1 | 0 | 1 }
  | { kind: 'settings' }
  | { kind: 'updates' }
  | { kind: 'close-front' }
  | { kind: 'find' }
  | { kind: 'find-next' }
  | { kind: 'find-previous' }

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
  [{ code: 'KeyT', alt: true, shift: true }, { kind: 'terminal' }],
  [{ code: 'KeyD', alt: true, shift: true }, { kind: 'split', to: 'right' }],
  [{ code: 'KeyE', alt: true, shift: true }, { kind: 'split', to: 'below' }],
  [{ code: 'KeyZ', letter: 'z', ctrl: true }, { kind: 'undo' }],
  [{ code: 'KeyZ', alt: true, shift: true }, { kind: 'undo' }],
  [{ code: 'KeyZ', letter: 'z', ctrl: true, shift: true }, { kind: 'redo' }],
  [{ code: 'KeyY', alt: true, shift: true }, { kind: 'redo' }],
  [{ code: 'KeyN', alt: true, shift: true }, { kind: 'new-chat' }],
  [{ code: 'KeyA', alt: true, shift: true }, { kind: 'waiting' }],
  [{ code: 'KeyK', ctrl: true }, { kind: 'palette' }],
  [{ code: 'KeyK', alt: true, shift: true }, { kind: 'palette' }],
  [{ code: 'Slash', key: '?' }, { kind: 'keys' }],
  [{ code: 'Equal', ctrl: true }, { kind: 'zoom', by: 1 }],
  [{ code: 'Minus', ctrl: true }, { kind: 'zoom', by: -1 }],
  [{ code: 'Digit0', ctrl: true }, { kind: 'zoom', by: 0 }],
]

// SETTINGS opens the settings, as in many programs. In a browser on a Mac the key is the browser's.
const SETTINGS: [Chord, Command] = [{ code: 'Comma', letter: ',', ctrl: true }, { kind: 'settings' }]

// OPEN is on the key that opens something in every program, in the app's own window: a browser opens a file with it.
const OPEN: [Chord, Command] = [{ code: 'KeyO', ctrl: true }, { kind: 'open-folder' }]

// findKeys are those of the search within the page, in the app's own window: a browser's tab has the browser's, on the same
// keys. They are where each system has them.
export const findKeys = (desktop: boolean, mac: boolean): [Chord, Command][] =>
  desktop
    ? [
        [{ code: 'KeyF', letter: 'f', ctrl: true }, { kind: 'find' }],
        [mac ? { code: 'KeyG', letter: 'g', ctrl: true } : { code: 'F3' }, { kind: 'find-next' }],
        [mac ? { code: 'KeyG', letter: 'g', ctrl: true, shift: true } : { code: 'F3', shift: true }, { kind: 'find-previous' }],
      ]
    : []

// macKeys are more keys on a Mac, in the app's own window: a browser keeps Cmd T and the like for itself. They are where
// every program of a Mac has them, and stand in the window's menu bar too (dash/window/menu.json). A terminal has those of
// other terminals, and what waits is gone to from a field too, where Option writes.
export const macKeys = (desktop: boolean): [Chord, Command][] =>
  desktop
    ? [
        [{ code: 'KeyN', ctrl: true }, { kind: 'new-chat' }],
        [{ code: 'KeyT', ctrl: true }, { kind: 'terminal' }],
        OPEN,
        [{ code: 'KeyD', ctrl: true }, { kind: 'split', to: 'right' }],
        [{ code: 'KeyD', ctrl: true, shift: true }, { kind: 'split', to: 'below' }],
        [{ code: 'KeyW', ctrl: true }, { kind: 'close-front' }],
        [{ code: 'KeyA', ctrl: true, shift: true }, { kind: 'waiting' }],
        SETTINGS,
        ...findKeys(desktop, true),
      ]
    : []

const MAC_KEYS = macKeys(inDesktop())
const OTHER_KEYS: [Chord, Command][] = inDesktop() ? [OPEN, SETTINGS, ...findKeys(true, false)] : [SETTINGS]

// keysOf are the keys of one kind of computer that the table of all does not have.
const keysOf = (mac: boolean) => (mac ? MAC_KEYS : OTHER_KEYS)

// commandsHere are the commands that have a key on this computer, in the order of the tables.
export const commandsHere = (mac = isMac()): Command[] => [...KEYMAP, ...keysOf(mac)].map(([, command]) => command)

// HISTORY are Back and Forward where every browser has them; on a Mac, Alt and an arrow go by words. A browser's tab goes
// back by itself, but not from an extension's page, whose keys come here, and the app's own window does on Windows only.
const HISTORY: Record<'mac' | 'other', [Chord, Command][]> = {
  mac: [
    [{ code: 'BracketLeft', ctrl: true }, { kind: 'back' }],
    [{ code: 'BracketRight', ctrl: true }, { kind: 'forward' }],
  ],
  other: [
    [{ code: 'ArrowLeft', alt: true }, { kind: 'back' }],
    [{ code: 'ArrowRight', alt: true }, { kind: 'forward' }],
  ],
}

// chordsFor are the keys of a command, the one tooltips show first.
export function chordsFor(command: Command, mac = isMac()): Chord[] {
  return [...keysOf(mac), ...KEYMAP].filter(([, c]) => sameCommand(c, command)).map(([chord]) => chord)
}

// ALIASES are more chords for a command, which match takes and the keys sheet does not show: Ctrl + is
// Ctrl Shift = on many keyboards, "+" and "-" have keys of their own on others, the number pad has its keys, and
// Windows redoes with Ctrl Y.
const ALIASES: [Chord, Command][] = [
  [{ code: 'Equal', ctrl: true, shift: true }, { kind: 'zoom', by: 1 }],
  [{ code: 'Equal', letter: '+', ctrl: true }, { kind: 'zoom', by: 1 }],
  [{ code: 'Minus', letter: '-', ctrl: true }, { kind: 'zoom', by: -1 }],
  [{ code: 'NumpadAdd', ctrl: true }, { kind: 'zoom', by: 1 }],
  [{ code: 'NumpadSubtract', ctrl: true }, { kind: 'zoom', by: -1 }],
  [{ code: 'Numpad0', ctrl: true }, { kind: 'zoom', by: 0 }],
  [{ code: 'KeyY', letter: 'y', ctrl: true }, { kind: 'redo' }],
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
    case 'terminal':
      return 'Open a new terminal'
    case 'waiting':
      return 'Go to what waits for you, one after the other'
    case 'split':
      return command.to === 'right' ? 'Split the terminal to the right' : 'Split the terminal down'
    case 'undo':
      return 'Undo the last change to the page'
    case 'redo':
      return 'Redo what was undone'
    case 'new-chat':
      return 'Start a new chat'
    case 'open-folder':
      return 'Open a folder as a project'
    case 'palette':
      return 'Search or run a command'
    case 'keys':
      return 'Show the keyboard keys'
    case 'zoom':
      return command.by > 0 ? 'Make the interface bigger' : command.by < 0 ? 'Make the interface smaller' : 'Interface back to its default size'
    case 'settings':
      return 'Open the settings'
    case 'updates':
      return 'Look for a newer Forge'
    case 'close-front':
      return 'Close the terminal in front, then the drawer, or else the window'
    case 'find':
      return 'Find words on the page'
    case 'find-next':
      return 'Go to the next place that has them'
    case 'find-previous':
      return 'Go to the place before'
  }
}

// IN_TERMINAL is the group that has the keys a terminal takes for itself too (KeysSheet.tsx).
export const IN_TERMINAL = 'In a terminal'

// KEY_GROUPS is the keyboard map in the order the keys sheet and Settings show it.
export const KEY_GROUPS: { title: string; kinds: Command['kind'][] }[] = [
  { title: 'The app', kinds: ['palette', 'find', 'find-next', 'find-previous', 'new-chat', 'terminal', 'open-folder', 'waiting', 'settings', 'close-front', 'undo', 'redo', 'keys', 'zoom'] },
  { title: 'Areas and views', kinds: ['area', 'view'] },
  { title: 'Regions', kinds: ['region'] },
  { title: 'The active panel', kinds: ['focus', 'move', 'maximize', 'float', 'popout', 'close', 'next-tab', 'previous-tab'] },
  { title: IN_TERMINAL, kinds: ['split'] },
]

// aboutPanel says whether a command acts on the panel in use, so that it does the same from a window of the panel's own.
// What any other brings shows in the app's window.
export function aboutPanel({ kind }: Command): boolean {
  return ['undo', 'redo', 'zoom', 'split'].includes(kind) || KEY_GROUPS.some((group) => group.title === 'The active panel' && group.kinds.includes(kind))
}

// finds says whether a command is one of the search within the page.
const finds = ({ kind }: Command) => kind === 'find' || kind === 'find-next' || kind === 'find-previous'

// toNoPanel says whether a command leaves the panels as they are: it opens something over the page that takes the keys, or
// sizes the whole app. Then no panel shows the ring that says where the next key goes (App.tsx).
export function toNoPanel(command: Command): boolean {
  return ['palette', 'keys', 'zoom', 'open-folder'].includes(command.kind) || finds(command)
}

// ON_PAGE are the keys that read on, for the keys sheet (lib/page-keys.ts).
export const ON_PAGE: [string, string][] = [
  ['Space or PgDn', 'Read on'],
  ['Shift Space or PgUp', 'Read back'],
  ['Home End', 'Go to its start or its end'],
]

// IN_PALETTE are the palette's own keys, for the keys sheet.
export const IN_PALETTE: [string, string][] = [
  ['↑ ↓', 'Move through the results'],
  ['Enter', 'Open the result'],
  ['Ctrl Enter', 'Open it beside what the page shows, or do what the foot of the list says'],
  ['Esc', 'Close the palette'],
]

// IN_LIST are the keys of what is one stop of Tab (lib/one-stop.ts) and of the tables, for the keys sheet.
export const IN_LIST: [string, string][] = [
  ['↑ ↓', 'Go from row to row'],
  ['Home End', 'Go to the first or the last'],
  ['← →', 'Fold or open a group; in the heads of a table, go from column to column'],
  ['Enter', 'Open what is picked'],
]

export function sameCommand(a: Command, b: Command): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

export function chordFor(command: Command): Chord | undefined {
  return chordsFor(command)[0]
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
// (Alt Shift), and on a Mac those on Cmd, which no program in a terminal gets. Every other key goes to the
// terminal, Ctrl K, Ctrl B, Ctrl J and Ctrl digits too: shells and programs use them. Cmd + and − there are the
// terminal's own, and so is its search (panels/terminal-parts.ts).
function isGlobal(command: Command, chord: Chord, event: KeyboardEvent, mac: boolean): boolean {
  if (chord.alt && chord.shift) return true
  return mac && !!chord.ctrl && event.metaKey && !event.ctrlKey && command.kind !== 'zoom' && !finds(command)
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
  Comma: ',',
}

// SIGNS are the keys that are held with another as a Mac writes them, in its order: its menu bar shows the same keys.
const SIGNS = [
  ['Alt', '⌥'],
  ['Shift', '⇧'],
  ['Ctrl', '⌘'],
]

// describe writes a chord the way the tooltip shows it: "Alt Shift M", or "⌥⇧M" on a Mac.
export function describe(chord: Chord, mac = isMac()): string {
  if (chord.key) return chord.key
  const key = KEY_NAMES[chord.code] ?? chord.code.replace(/^Key|^Digit/, '')
  return written([chord.ctrl && 'Ctrl', chord.alt && 'Alt', chord.shift && 'Shift', key].filter(Boolean).join(' '), mac)
}

// written is a chord as an extension's page writes it, "Ctrl Shift G", in the way of describe: "⇧⌘G" on a Mac. A sentence that
// names chords is written the same way.
export function written(keys: string, mac = isMac()): string {
  if (!mac) return keys
  const signs = (held: string) => SIGNS.flatMap(([name, sign]) => (held.includes(name) ? sign : [])).join('')
  return keys.replace(/\b(?:(?:Ctrl|Alt|Shift) )+/g, signs).replace(/\b(Delete|Del|Backspace)$/, '⌫')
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

// Undo and redo on the keys that every program has them on belong to what one is in: a field has its own, and so
// may the page of an extension, whether it had something to undo or not. Alt Shift Z and Y are the app's anywhere.
const editsHere = ({ letter }: Chord, { kind }: Command, target: HTMLElement) =>
  !!letter && (kind === 'undo' || kind === 'redo') && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'IFRAME'].includes(target.tagName))

// So are bold, italics and underline where words can be that.
const FORMATS = ['KeyB', 'KeyI', 'KeyU']
const formatsHere = (chord: Chord, target: HTMLElement) =>
  target.isContentEditable && target.contentEditable !== 'plaintext-only' && !!chord.ctrl && !chord.alt && FORMATS.includes(chord.code)

// placeOf is the place of a key. One that a program presses (a macro pad, a control by voice) can come without it: then it is
// where a keyboard has what the key types.
const placeOf = ({ code, key }: KeyboardEvent) => code || key.replace(/^[a-z]$/i, (letter) => `Key${letter.toUpperCase()}`).replace(/^\d$/, 'Digit$&')

// typed says whether a key press types a letter or a sign: by its place where the keyboard writes another alphabet.
function typed(event: KeyboardEvent, chord: Chord): boolean {
  return /^[!-~]$/.test(event.key) ? event.key.toLowerCase() === chord.letter : placeOf(event) === chord.code
}

// match is the command a key press means, if any. In a field, what writes or edits is never a command; the
// palette's keys always are. In a terminal (an element inside [data-terminal]) the global commands are, and
// nothing else.
export function match(event: KeyboardEvent, mac = isMac()): Command | undefined {
  const ctrl = event.ctrlKey || event.metaKey
  const cmd = mac && event.metaKey && !event.ctrlKey
  const found = [...(cmd ? [...MAC_KEYS, ...HISTORY.mac] : mac ? [] : [...OTHER_KEYS, ...HISTORY.other]), ...KEYMAP, ...ALIASES].find(([chord]) =>
    chord.key
      ? event.key === chord.key && !ctrl && !event.altKey
      : (chord.letter ? typed(event, chord) : chord.code === placeOf(event)) &&
        !!chord.ctrl === ctrl &&
        !!chord.alt === event.altKey &&
        // A sign may want Shift, on some keyboards: "+" is a sign with it or without.
        (!!chord.shift === event.shiftKey || chord.letter === '+'),
  )
  if (!found) return undefined
  const target = event.target as HTMLElement | null
  const [chord, command] = found
  if (typeof target?.closest === 'function' && target.closest('[data-terminal]')) return isGlobal(command, chord, event, mac) ? command : undefined
  if (command.kind === 'palette' || !target) return command
  if (editsHere(chord, command, target) || formatsHere(chord, target)) return undefined
  const field = target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
  return !field || freeInField(chord, event, mac) ? command : undefined
}

// goesOn says whether a command goes on while its key is held down: one that goes a step at a time. The others open,
// close or switch something, once for each press.
export function goesOn({ kind }: Command): boolean {
  return ['zoom', 'undo', 'redo', 'focus', 'move', 'next-tab', 'previous-tab', 'find-next', 'find-previous'].includes(kind)
}

// frameChords are the chords the app has a use for while an extension's page has the keyboard. The page hands on these and
// leaves every other to the browser, which reloads and finds with them and, on a Mac, quits.
export function frameChords(mac = isMac()): Chord[] {
  return [...keysOf(mac), ...HISTORY[mac ? 'mac' : 'other'], ...KEYMAP, ...ALIASES].map(([chord]) => chord).filter((chord) => !chord.key)
}

// takenByApp says whether a chord is one of the app's own (or a second chord of one): an extension's
// key never takes it.
export function takenByApp(chord: Chord): boolean {
  return [...KEYMAP, ...ALIASES].some(([c]) => !c.key && c.code === chord.code && !!c.ctrl === !!chord.ctrl && !!c.alt === !!chord.alt && !!c.shift === !!chord.shift)
}

// pressed says whether a key press is the chord.
export function pressed(event: KeyboardEvent, chord: Chord): boolean {
  return chord.code === placeOf(event) && !!chord.ctrl === (event.ctrlKey || event.metaKey) && !!chord.alt === event.altKey && !!chord.shift === event.shiftKey
}

// heldByDialog says whether a key pressed on target belongs to a dialog that keeps the keys to itself.
// A floating group of the workbench is a dialog to dockview (role="dialog", aria-modal="false"), but it
// is part of the workbench: its keys are the workbench's, Float to dock it again included.
export function heldByDialog(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('[role="dialog"]:not(.dv-resize-container), [role="alertdialog"]')
}
