// How a terminal is told from the others, in two lines: what runs in it, and what that says it is doing. A
// program gives its window a title (OSC 0 and 2): a harness its task, a shell its folder. The app reads it
// (internal/term/turn.go), so "claude" is "Fix the login tests" wherever the session is listed, whether a page
// draws it or not. A program that says nothing, or only its own name, has its folder there.
import { shortPath } from './short-path'
import type { TerminalInfo } from './terminals'

const plain = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

// repeats says whether a title only says what the session's own names do: "Claude Code", "/bin/zsh", the folder's
// path.
function repeats(words: string, session: TerminalInfo, folder: string): boolean {
  if (/^(~|\/|[A-Za-z]:[\\/])/.test(words) && folderOf(words) === folder) return true
  const own = new Set(['code', 'cli', ...[session.title, session.harness, session.command[0], session.runs, folder].flatMap((name) => plain(name ?? ''))])
  return plain(words).every((word) => own.has(word))
}

const lastOf = (dir: string) => dir.replace(/[/\\]+$/, '').split(/[/\\]/).pop() || dir

// folderOf is the last part of the folder a terminal runs in, ~ for the home folder.
export const folderOf = (dir: string): string => lastOf(shortPath(dir))

export interface TerminalNames {
  name: string // the person's own name for it, else what runs in it: "claude · opus", "npm run dev", "zsh 2"
  about: string // what it says it is doing, else its folder
  folder: string // where it is now
  short: string // what a notice or a key calls it: its own name, else what it says it is doing, else what runs in it
}

const SHORT = 40 // letters of what a program says that a notice repeats

// namesOf is a terminal's two lines. Those that would read alike have their numbers: six shells, "zsh" to "zsh 6".
export function namesOf(session: TerminalInfo): TerminalNames {
  const folder = folderOf(session.folder ?? session.dir)
  const numbered = (name: string) => (session.nth ? `${name} ${session.nth}` : name)
  const runs = session.runs
    ? (session.harness ?? session.runs)
    : session.harness
      ? [numbered(session.harness), modelOf(session)].filter(Boolean).join(' · ')
      : numbered(session.title)
  const said = session.said && !repeats(session.said, session, folder) ? session.said : ''
  return {
    name: session.name || runs,
    about: said || (session.name ? `${runs} · ${folder}` : folder),
    folder,
    short: session.name || (said.length > SHORT ? `${said.slice(0, SHORT).trimEnd()}…` : said) || runs,
  }
}

// modelOf is the model a harness was opened with, which the app writes at its title's end: "claude ·
// payments-api · opus".
export function modelOf(session: Pick<TerminalInfo, 'title' | 'harness' | 'dir'>): string | undefined {
  if (!session.harness) return undefined
  const [, ...parts] = session.title.split(' · ')
  if (parts.length > 1) return parts[parts.length - 1]
  return parts[0] === lastOf(session.dir) ? undefined : parts[0]
}
