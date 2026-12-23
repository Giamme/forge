// How a terminal is told from the others, in two lines: what runs in it, and what that says it is doing. A
// program gives its window a title (OSC 0 and 2): a harness its task, a shell its folder. The page hears it
// from the terminals it draws and keeps the last one of each, so "claude" is "Fix the login tests" wherever
// the session is listed. A program that says nothing, or only its own name, has its folder there.
import { useSyncExternalStore } from 'react'
import { shortPath } from './short-path'
import type { TerminalInfo } from './terminals'

const LONGEST = 100 // characters of a title
const MOST = 100 // terminals whose title is kept

let said: ReadonlyMap<string, string> = new Map()
const listeners = new Set<() => void>()

// saidTitle keeps the title a terminal's program gave its window.
export function saidTitle(terminal: string, title: string) {
  const words = titleWords(title)
  if ((said.get(terminal) ?? '') === words) return
  const others = [...said].filter(([id]) => id !== terminal)
  said = new Map(words ? [...others.slice(-MOST + 1), [terminal, words]] : others)
  listeners.forEach((listener) => listener())
}

// useSaidTitles are the titles, by terminal.
export function useSaidTitles(): ReadonlyMap<string, string> {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => said,
  )
}

// titleWords are a title's words: without the sign a harness turns in front of them while it works, which
// would draw the page again many times a second, and the user and machine a shell puts there.
export function titleWords(title: string): string {
  return title
    .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[^\p{L}\p{N}~/.([{"'#$@]+/u, '')
    .replace(/^[\w.-]+@[\w.-]+:\s*/, '')
    .trim()
    .slice(0, LONGEST)
}

const plain = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

// repeats says whether a title only says what the session's own name does: "Claude Code", "/bin/zsh".
function repeats(words: string, session: TerminalInfo): boolean {
  const own = new Set(['code', 'cli', ...plain(session.title), ...plain(session.harness ?? ''), ...plain(session.command[0] ?? '')])
  return plain(words).every((word) => own.has(word))
}

// folderOf is the last part of the folder a terminal runs in, ~ for the home folder.
export function folderOf(dir: string): string {
  const path = shortPath(dir.replace(/[/\\]+$/, ''))
  return path.split(/[/\\]/).pop() || dir
}

export interface TerminalNames {
  name: string // "claude · opus", "zsh"
  about: string // what it says it is doing, else its folder
  folder: string
}

// namesOf is a terminal's two lines; words are what its program said (useSaidTitles).
export function namesOf(session: TerminalInfo, words = ''): TerminalNames {
  const folder = folderOf(session.dir)
  return { name: session.harness ? [session.harness, modelOf(session)].filter(Boolean).join(' · ') : session.title, about: repeats(words, session) ? folder : words, folder }
}

// modelOf is the model a harness was opened with, which the app writes at its title's end: "claude ·
// payments-api · opus".
export function modelOf(session: Pick<TerminalInfo, 'title' | 'harness' | 'dir'>): string | undefined {
  if (!session.harness) return undefined
  const [, ...parts] = session.title.split(' · ')
  if (parts.length > 1) return parts[parts.length - 1]
  return parts[0] === folderOf(session.dir) ? undefined : parts[0]
}
