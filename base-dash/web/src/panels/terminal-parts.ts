// What the Terminals panel and its views share that is not a component: the colours from the tokens,
// what a key does in a terminal, links, and which terminal a window's drawer shows.
import type { ISearchDecorationOptions } from '@xterm/addon-search'
import type { IDisposable, IParser, ITheme, Terminal } from '@xterm/xterm'
import { useMemo } from 'react'
import { toast } from '@/components/ui/toast'
import { repoOf } from '@/lib/forge'
import { useLaunchDir } from '@/lib/launch'
import { useRuns } from '@/lib/live'
import { openOutside } from '@/lib/outside'
import { usePref } from '@/lib/prefs'
import {
  DEFAULT_FONT_SIZE,
  DEFAULT_SCROLLBACK,
  FONT_SIZE_KEY,
  isFontSize,
  isScreenReader,
  isScrollback,
  SCREEN_READER_KEY,
  SCROLLBACK_KEY,
  type Bytes,
} from '@/lib/terminals'
import { DEFAULT_UI_SCALE, isUIScale, UI_SCALE_KEY, zoomOf } from '@/theme/theme'
import { match, platform, type Platform } from '@/workbench/keys'

const HUES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'] as const

// readTheme is the terminal's colours from the tokens, as the page has them now. While one searches, the match shown,
// which is what is selected then, stands out from the others.
export function readTheme(searching = false): ITheme {
  const style = getComputedStyle(document.documentElement)
  const token = (name: string) => style.getPropertyValue(`--fd-${name}`).trim()
  const theme: Record<string, string> = {
    background: token('glass'),
    foreground: token('glass-ink'),
    cursor: token('glass-ink'),
    cursorAccent: token('glass'),
    selectionBackground: token(searching ? 'term-yellow' : 'term-selection'),
    selectionInactiveBackground: token(searching ? 'term-yellow' : 'term-selection-inactive'),
    selectionForeground: searching ? token('glass') : '',
  }
  for (const hue of HUES) {
    theme[hue] = token(`term-${hue}`)
    theme[`bright${hue[0].toUpperCase()}${hue.slice(1)}`] = token(`term-bright-${hue}`)
  }
  // An empty value is no value: xterm keeps its own (a test page has no tokens).
  return Object.fromEntries(Object.entries(theme).filter(([, value]) => value)) as ITheme
}

export function monoFont(): string {
  return getComputedStyle(document.documentElement).getPropertyValue('--fd-font-mono').trim() || 'monospace'
}

// openLink is a press on a link: with Ctrl or Cmd held it opens, in a new tab that cannot reach back into the app, or
// from the app's own window in the user's browser (openOutside). Alone, a press is for the terminal: a notice says how,
// and has a key that opens it.
export function openLink(event: MouseEvent, uri: string) {
  if (!/^https?:\/\//i.test(uri)) return
  if (event.ctrlKey || event.metaKey) return openOutside(uri)
  toast.add({
    id: 'terminal-link',
    title: `${KEYS_HERE().link} opens a link`,
    description: uri.length > 80 ? `${uri.slice(0, 79)}…` : uri,
    actionProps: { children: 'Open it', onClick: () => openOutside(uri) },
  })
}

// keyAction is what the view does itself with a key, before the terminal sees it.
export type KeyAction = 'app' | 'copy' | 'paste' | 'find' | 'select-all' | 'new-line' | 'bigger' | 'smaller' | 'usual' | null

// NEW_LINE is what a harness takes for a new line in its message: Escape and Enter, as a terminal set up for one
// sends for Shift Enter. A terminal's own code for Shift Enter is Enter, which would send the message.
export const NEW_LINE = '\x1b\r'

// KEYS_HERE are the keys of the terminal's own, as its menu and the keys sheet show them.
export const KEYS_HERE = (os: Platform = platform()) =>
  os === 'mac'
    ? { copy: '⌘C', paste: '⌘V', find: '⌘F', link: '⌘ click', bigger: '⌘+', smaller: '⌘−', line: '⇧Enter' }
    : { copy: 'Ctrl Shift C', paste: os === 'windows' ? 'Ctrl V' : 'Ctrl Shift V', find: 'Ctrl Shift F', link: 'Ctrl click', bigger: 'Ctrl +', smaller: 'Ctrl −', line: 'Shift Enter' }

export function keyAction(event: KeyboardEvent, { selected = false, harness = false } = {}, os: Platform = platform()): KeyAction {
  if (match(event)) return 'app'
  const { code, ctrlKey, metaKey, shiftKey, altKey } = event
  if (altKey) return null
  if (shiftKey && !ctrlKey && !metaKey && (code === 'Enter' || code === 'NumpadEnter')) return harness && !event.isComposing ? 'new-line' : null
  const size = os === 'mac' ? metaKey && !ctrlKey : ctrlKey && !metaKey
  // Shift belongs to some keyboards' "+"; with it "-" is another character, which programs use.
  if (size && (event.key === '+' || event.key === '=' || code === 'Equal')) return 'bigger'
  if (size && !shiftKey && (event.key === '-' || code === 'Minus')) return 'smaller'
  if (size && !shiftKey && event.key === '0') return 'usual'
  if (os === 'mac') {
    if (!metaKey || ctrlKey) return null
    if (code === 'KeyC') return selected ? 'copy' : null
    if (code === 'KeyV') return 'paste'
    if (code === 'KeyF') return 'find'
    if (code === 'KeyA') return 'select-all'
    return null
  }
  if (shiftKey && code === 'Insert' && !ctrlKey) return 'paste'
  if (!ctrlKey || metaKey) return null
  if (code === 'Insert') return selected ? 'copy' : null
  if (code === 'KeyC' && (shiftKey || selected)) return selected ? 'copy' : null
  if (code === 'KeyV' && (shiftKey || os === 'windows')) return 'paste'
  if (code === 'KeyF' && shiftKey) return 'find'
  return null
}

// textSize is the next size of a terminal's text: a pixel bigger or smaller, or the usual one.
export function textSize(now: number, by: -1 | 0 | 1): number {
  const next = by ? now + by : DEFAULT_FONT_SIZE
  return isFontSize(next) ? next : now
}

// useTerminalLook is how the settings have terminals look, and the keys that change their text's size.
export function useTerminalLook() {
  const [fontSize, setFontSize] = usePref(FONT_SIZE_KEY, DEFAULT_FONT_SIZE, isFontSize)
  const [scrollback] = usePref(SCROLLBACK_KEY, DEFAULT_SCROLLBACK, isScrollback)
  const [screenReader] = usePref(SCREEN_READER_KEY, false, isScreenReader)
  const [scale] = usePref(UI_SCALE_KEY, DEFAULT_UI_SCALE, isUIScale)
  return { fontSize, scrollback, screenReader, zoom: zoomOf(scale), onZoom: (by: -1 | 0 | 1) => setFontSize(textSize(fontSize, by)) }
}

// MOST_COPIED is how much a program may put on the clipboard at once, in characters of base64.
const MOST_COPIED = 1 << 20

// copiedText is the text a program copies for the user (OSC 52: "c;" and the text in base64), or null: for one
// that asks what the clipboard holds (never told), sends too much, or no text.
export function copiedText(data: string): string | null {
  const body = data.slice(data.indexOf(';') + 1)
  if (!data.includes(';') || body === '?' || !body || body.length > MOST_COPIED) return null
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(binaryBytes(atob(body))) || null
  } catch {
    return null
  }
}

// The window reports a program can ask for with CSI t (xterm.js answers those its options allow).
const WINDOW_REPORTS = new Set([11, 13, 14, 15, 16, 18, 19, 20, 21])

// holdAnswers keeps xterm.js from answering a program's questions while answering() is false: device
// attributes (CSI c, CSI > c), status and cursor reports (CSI n, CSI ? n), mode reports (CSI $ p,
// CSI ? $ p), window reports (CSI t), settings (DCS $ q) and colour queries (OSC 4, 10, 11, 12 with
// "?"). Those are every answer xterm.js gives (its InputHandler); setting a colour still works.
export function holdAnswers(parser: IParser, answering: () => boolean): IDisposable[] {
  const hold = () => !answering()
  return [
    parser.registerCsiHandler({ final: 'c' }, hold),
    parser.registerCsiHandler({ prefix: '>', final: 'c' }, hold),
    parser.registerCsiHandler({ final: 'n' }, hold),
    parser.registerCsiHandler({ prefix: '?', final: 'n' }, hold),
    parser.registerCsiHandler({ intermediates: '$', final: 'p' }, hold),
    parser.registerCsiHandler({ prefix: '?', intermediates: '$', final: 'p' }, hold),
    parser.registerCsiHandler({ final: 't' }, (params) => hold() && WINDOW_REPORTS.has(Number(params[0] ?? 0))),
    parser.registerDcsHandler({ intermediates: '$', final: 'q' }, hold),
    ...[4, 10, 11, 12].map((id) => parser.registerOscHandler(id, (data) => hold() && data.includes('?'))),
  ]
}

// letGo has a terminal know that its keys are gone. As an element that has them is taken out of the page (a tile covered
// by another one), no browser says so: its cursor went on blinking, and its program was told of no change.
export function letGo({ element, textarea }: Pick<Terminal, 'element' | 'textarea'>) {
  if (!textarea || !element?.classList.contains('focus') || textarea.ownerDocument.activeElement === textarea) return
  textarea.dispatchEvent(new FocusEvent('blur'))
}

export function binaryBytes(data: string): Bytes {
  const bytes = new Uint8Array(data.length)
  for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i) & 0xff
  return bytes
}

// searchDecorations has the add-on count the matches and put an element over each, which index.css washes; the text under
// it keeps the colours of its program.
export function searchDecorations(): ISearchDecorationOptions {
  const match = getComputedStyle(document.documentElement).getPropertyValue('--fd-term-yellow').trim()
  return { matchOverviewRuler: match, activeMatchColorOverviewRuler: match }
}

// Search is what the search in a terminal's text looks for (terminal-search.tsx).
export interface Search {
  text: string
  matchCase: boolean
}

export interface Matches {
  index: number // of the one shown, counted from the oldest; -1 when it is none of those counted
  count: number
}

// MOST_MATCHES are counted and marked: the search add-on stops there.
export const MOST_MATCHES = 1000

export function countOf({ index, count }: Matches): string {
  if (count === 0) return 'No match'
  if (index >= 0) return `${index + 1} of ${count}`
  return count < MOST_MATCHES ? String(count) : `${MOST_MATCHES}+`
}

const LONGEST_WORD = 200

// wordIn is the selected text as a word to look for, or null: not when it is long, or on more lines than one.
export function wordIn(selected: string): string | null {
  return selected.trim() && selected.length <= LONGEST_WORD && !/[\r\n]/.test(selected) ? selected : null
}

// typedPaths are the paths of dropped files as a person would type them for the shell that program is, so that no sign in a
// name means anything to it. A space after each, so that another can follow. A name with a line break in it, or with another
// key that the shell would take for one, is left out: `left` says how many.
export function typedPaths(paths: string[], program = '', os: Platform = platform()): { text: string; left: number } {
  const shell = program.replace(/^.*[\\/]|\.exe$/gi, '').toLowerCase()
  const good = paths.filter((path) => !/\p{Cc}/u.test(path))
  return { text: good.map((path) => `${typedPath(path, shell, os)} `).join(''), left: paths.length - good.length }
}

const PLAIN = /^[\p{L}\p{M}\p{N}_.:\\/-]+$/u
function typedPath(path: string, shell: string, os: Platform): string {
  // PowerShell reads a $ between double quotes too, and takes curly quotes for straight ones.
  if (/^(pwsh|powershell)$/.test(shell)) return PLAIN.test(path) ? path : `'${path.replace(/['‘’‚‛]/g, '$&$&')}'`
  if (shell === 'nu') return PLAIN.test(path) ? path : JSON.stringify(path) // which has no sign for a quote between single ones
  if (os !== 'windows') return path.replace(/[^\w@%+=:,./\u0080-\u{10ffff}-]/gu, '\\$&')
  if (/^(ba|z)?sh$/.test(shell)) return `'${path.replaceAll("'", "'\\''")}'` // Git's, to which a backslash is a sign
  return PLAIN.test(path) ? path : `"${path}"`
}

// SHOWN_KEY keeps, for a reload, the terminal that this window's drawer shows.
export const SHOWN_KEY = 'forge-dash.terminals.shown'

export function loadShown(): string | null {
  try {
    return sessionStorage.getItem(SHOWN_KEY)
  } catch {
    return null // storage refused
  }
}

// projectFolders are the repositories forge's runs worked in, the most recent first.
export function projectFolders(runs: { repo_root?: string | null; repo: string | null; updated: number | null }[] | undefined): string[] {
  const latest = new Map<string, number>()
  for (const run of runs ?? []) {
    const repo = repoOf(run)
    if (!repo) continue
    latest.set(repo, Math.max(latest.get(repo) ?? 0, run.updated ?? 0))
  }
  return [...latest.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([repo]) => repo)
}

export interface LaunchFolder {
  path: string
  name: string
}

// folderNames names each folder by its last part, and by the part above it too where two end the same.
export function folderNames(paths: string[]): LaunchFolder[] {
  const parts = paths.map((path) => path.replace(/[/\\]+$/, '').split(/[/\\]/))
  const last = parts.map((part) => part.at(-1) ?? '')
  return paths.map((path, i) => {
    const twice = last.filter((name) => name === last[i]).length > 1
    return { path, name: (twice ? parts[i].slice(-2).join(path.includes('\\') ? '\\' : '/') : last[i]) || path }
  })
}

// useLaunchFolder is the folder a new session opens in ('' is the home folder), and the folders to choose from: those
// forge's runs worked in, the latest first, after the one picked last when it is none of them.
export function useLaunchFolder(): { dir: string; setDir: (dir: string) => void; folders: LaunchFolder[] } {
  const runs = useRuns()
  const [dir, setDir] = useLaunchDir()
  const folders = useMemo(() => {
    const known = projectFolders(runs.value?.runs)
    return folderNames(dir && !known.includes(dir) ? [dir, ...known] : known)
  }, [runs.value, dir])
  return { dir, setDir, folders }
}
