// What the Terminals panel and its views share that is not a component: the colours from the tokens,
// what a key does in a terminal, links, the panes' grid and which terminals a window shows.
import type { ISearchDecorationOptions } from '@xterm/addon-search'
import type { IDisposable, IParser, ITheme } from '@xterm/xterm'
import { useMemo } from 'react'
import { repoOf } from '@/lib/forge'
import { useLaunchDir } from '@/lib/launch'
import { useRuns } from '@/lib/live'
import { openOutside } from '@/lib/outside'
import type { Bytes } from '@/lib/terminals'
import { match, platform, type Platform } from '@/workbench/keys'

const HUES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'] as const

// readTheme is the terminal's colours from the tokens, as the page has them now.
export function readTheme(): ITheme {
  const style = getComputedStyle(document.documentElement)
  const token = (name: string) => style.getPropertyValue(`--fd-${name}`).trim()
  const theme: Record<string, string> = {
    background: token('glass'),
    foreground: token('glass-ink'),
    cursor: token('glass-ink'),
    cursorAccent: token('glass'),
    selectionBackground: token('term-selection'),
    selectionInactiveBackground: token('term-selection-inactive'),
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

// A link opens with Ctrl or Cmd held, in a new tab that cannot reach back into the app, or from the
// app's own window in the user's browser (openOutside).
export function openLink(event: MouseEvent, uri: string) {
  if (!(event.ctrlKey || event.metaKey)) return
  if (!/^https?:\/\//i.test(uri)) return
  openOutside(uri)
}

// keyAction is what the view does itself with a key, before the terminal sees it.
export type KeyAction = 'app' | 'copy' | 'paste' | 'find' | 'select-all' | null

export function keyAction(event: KeyboardEvent, hasSelection: boolean, os: Platform = platform()): KeyAction {
  if (match(event)) return 'app'
  const { code, ctrlKey, metaKey, shiftKey, altKey } = event
  if (altKey) return null
  if (os === 'mac') {
    if (!metaKey || ctrlKey) return null
    if (code === 'KeyC') return hasSelection ? 'copy' : null
    if (code === 'KeyV') return 'paste'
    if (code === 'KeyF') return 'find'
    if (code === 'KeyA') return 'select-all'
    return null
  }
  if (shiftKey && code === 'Insert' && !ctrlKey) return 'paste'
  if (!ctrlKey || metaKey) return null
  if (code === 'Insert') return hasSelection ? 'copy' : null
  if (code === 'KeyC' && (shiftKey || hasSelection)) return hasSelection ? 'copy' : null
  if (code === 'KeyV' && (shiftKey || os === 'windows')) return 'paste'
  if (code === 'KeyF' && shiftKey) return 'find'
  return null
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

export function binaryBytes(data: string): Bytes {
  const bytes = new Uint8Array(data.length)
  for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i) & 0xff
  return bytes
}

// The search add-on's highlights, in the terminal's yellows; it takes them as #rrggbb. Without the
// tokens (a test page) it marks a match by selecting it.
export function searchDecorations(): ISearchDecorationOptions | undefined {
  const style = getComputedStyle(document.documentElement)
  const token = (name: string) => style.getPropertyValue(`--fd-${name}`).trim()
  const match = token('term-yellow')
  const active = token('term-bright-yellow')
  if (!match || !active) return undefined
  return {
    matchBackground: match,
    matchBorder: match,
    matchOverviewRuler: match,
    activeMatchBackground: active,
    activeMatchBorder: active,
    activeMatchColorOverviewRuler: active,
  }
}

export const VIEW_KEY = 'forge-dash.terminals.view'

export interface View {
  panes: string[] // the terminal on screen (one: the Terminals page tiles many)
  focus: number // always 0
}

export function loadView(): View {
  try {
    const saved = JSON.parse(sessionStorage.getItem(VIEW_KEY) ?? 'null') as View | null
    if (saved && Array.isArray(saved.panes) && saved.panes.every((id) => typeof id === 'string') && Number.isInteger(saved.focus)) {
      return { panes: saved.panes, focus: 0 } // the panel shows the first one still there
    }
  } catch {
    // a damaged entry: start afresh
  }
  return { panes: [], focus: 0 }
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
