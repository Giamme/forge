// What a run that starts in a folder begins with: the last commit of the branch that is checked out there. What is not
// committed is not there for the run, as a board that was just drawn or a model that was just made, nor what is on another
// branch, or on a server alone, as a pull request that was merged on GitHub. forge tells of the first in the run's log
// alone, so the app says it where a goal is written and where its plan is approved (panels/not-seen.tsx).
import { typedWord } from './commit-line'
import { Remote } from './forge'
import { useLookAgain } from './fresh'
import { useFollow, useForgeData } from './live'
import { arr, bool, int, nullable, obj, optional, str, type Infer } from './shape'

const EVERY = 10_000 // ms: a commit is made in a terminal
const MOST = 1000 // characters of a line that a terminal takes (internal/term/term.go)

export const Checkout = obj('checkout', {
  branch: nullable(str), // null: none is checked out
  dirty: nullable(obj('changes not committed', { total: int, paths: arr(str) })), // the first of them, from the repository's top; null: git did not say
  remote: optional(nullable(Remote)), // that the branch follows; null: none
  lacks: optional(nullable(bool)), // whether the commit that was asked about is not here
})
type Checkout = Infer<typeof Checkout>

interface Asked {
  files?: boolean // false: nobody needs the files that are not committed, which git reads all of the project for
  commit?: string // that has what the run is about; '': none it is known of
}

// checkoutPath is what forge is asked of the checkout of a folder.
export const checkoutPath = (folder: string, { files = true, commit = '' }: Asked = {}) =>
  `/api/projects/checkout?folder=${encodeURIComponent(folder)}${files ? '' : '&files=0'}${commit && `&needs=${commit}`}`

// useCheckout follows the checkout of a folder; undefined while nobody said, and for no folder.
export function useCheckout(folder: string | null, asked?: Asked): Checkout | undefined {
  const path = folder && checkoutPath(folder, asked)
  const data = useForgeData()
  const live = useFollow(path, Checkout, EVERY)
  useLookAgain((since) => {
    if (path !== null) data.refresh(path, since)
  }, path)
  return path ? live.value : undefined
}

const QUOTED = /`([^`\n]+)`|"([^"\n]+)"|“([^”\n]+)”/g
const BETWEEN = /[\s"'`“”‘’«»()<>[\]{}|]+/

// pathsIn are the words of a goal that may be a path of the project: those with a / or a dot in them, and whatever stands in
// quotes, where a name may have blanks. files are paths as they are: those that a plan's tasks are to change.
export function pathsIn(goal: string, files: readonly string[] = []): string[] {
  const words = goal.split(BETWEEN).map(asPath).filter((word) => /[/.]/.test(word))
  const others = [...[...goal.matchAll(QUOTED)].map((match) => match[1] ?? match[2] ?? match[3]), ...files].map(asPath)
  return [...new Set([...words, ...others])].filter(Boolean)
}

const asPath = (word: string) =>
  word
    .trim()
    .replaceAll('\\', '/')
    .replace(/[.,;:!?…]+$/, '')
    .replace(/\/+$/, '')
    .replace(/^\.\//, '')

// finderOf finds those of some uncommitted files that words name: a file by its path, or by the end of it when no other has
// that, and a folder by its path. Nothing that stands inside another one of them is among them.
export function finderOf(paths: readonly string[]): (words: readonly string[]) => string[] {
  const known = new Set(paths.flatMap((path) => [...foldersOf(path), path]))
  const ends = new Map<string, string | null>()
  for (const path of paths) {
    for (let at = path.indexOf('/'); at >= 0; at = path.indexOf('/', at + 1)) {
      const end = path.slice(at + 1)
      ends.set(end, ends.has(end) ? null : path)
    }
  }
  return (words) => {
    const named = new Set(words.map((word) => (known.has(word) ? word : (ends.get(word) ?? ''))))
    return [...named].filter((path) => path && !foldersOf(path).some((folder) => named.has(folder)))
  }
}

// foldersOf are the folders that a path is in, the outermost first.
function foldersOf(path: string): string[] {
  const folders = []
  for (let at = path.indexOf('/'); at >= 0; at = path.indexOf('/', at + 1)) folders.push(path.slice(0, at))
  return folders
}

// saveLine is the line that commits those, or all there is, for a terminal to have it typed: the user's own git runs it once
// they press Enter. Its words suit what is new, changed or gone. inside: the terminal opens in a folder of the repository,
// and git names files from its top. Two commands stand on one line with a semicolon, for Windows' own PowerShell does not
// know &&, and so they do in switchLine, which brings the folder to a branch that may only be on the server yet.
export function saveLine(named: readonly string[], inside = false): string {
  if (!named.length) return 'git add -A; git commit -m "Work so far"'
  const paths = named.map((path) => typedWord(`${inside ? ':/' : ''}${path}`)).join(' ')
  const what = named.length === 1 ? named[0] : `${named[0]} and ${named.length - 1} more`
  const line = `git add -- ${paths}; git commit -m ${typedWord(`Save ${what}`)} -- ${paths}`
  return line.length <= MOST ? line : 'git status'
}

export const switchLine = (branch: string) => `git fetch origin; git switch ${typedWord(branch)}`

// pullLine brings the branch that is checked out up to date with the server's. Where each has commits that the other lacks
// it says that the two are merged, as forge takes a run in: git would ask, and a rebase would write the runs in it anew.
// Without a branch to follow, git has to be told which one. folder is another repository than the terminal is in.
export function pullLine(branch: string, remote?: Pick<Remote, 'ahead'> | null, folder?: string): string {
  const pull = folder ? `git -C ${typedWord(folder)} pull` : 'git pull'
  if (!remote) return `${pull} origin ${typedWord(branch)}`
  return remote.ahead ? `${pull} --no-rebase --no-edit` : pull
}
