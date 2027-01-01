// What a message points at: "@src/cart.js" is a file of the project that it is about, "@src/" a folder there,
// "@web-dashboard/src/" one of another project, by that project's name, and "@/home/you/notes/" any folder. In a talk about
// several repositories each path begins with its repository's name. A path with a blank in it stands in quotes: @"my notes/".
import { repoName } from './forge'
import { sameFolder } from './projects'
import { namesOf } from './run-repos'

// The sign stands at the start of a word, so that an address (ada@example.com) points at nothing.
const MENTION = /(^|[\s([{“"'])@(?:"([^"\n]+)"|([^\s"“”'`<>()[\]{}|,;]+))/g
const WHOLE = /^(?:[/~]|[A-Za-z]:[\\/]|\\\\)/

export interface Mention {
  path: string
  from: number // of the sign
  to: number
}

// mentionsIn are the paths that a text points at, in their order.
export function mentionsIn(text: string): Mention[] {
  return [...text.matchAll(MENTION)].flatMap((match) => {
    const from = match.index + match[1].length
    // The point that ends a sentence is none of the name's.
    const path = match[2] ?? match[3].replace(/[.:!?…]+$/, '')
    return path ? [{ path, from, to: from + 1 + (match[2] === undefined ? path.length : path.length + 2) }] : []
  })
}

// writtenAs is a path as a message has it.
export const writtenAs = (path: string): string => (/[\s"“”'`<>()[\]{}|,;]/.test(path) ? `@"${path}"` : `@${path}`)

// asked is the mention that is being written where the caret stands: where its sign is, and what was written of it.
export function asked(text: string, caret: number): { from: number; find: string } | null {
  const match = /(?:^|[\s([{“"'])@(?:"([^"\n]*)|([^\s"“”'`<>()[\]{}|,;]*))$/.exec(text.slice(0, caret))
  if (!match) return null
  const find = match[1] ?? match[2] ?? ''
  return { from: caret - find.length - 1 - (match[1] === undefined ? 0 : 1), find }
}

export interface Named {
  name: string
  root: string
}

// othersBy are the projects that a talk may point into besides its own repositories, by the names it has for them: a folder's
// own, and the whole path where two are called the same.
export function othersBy(projects: readonly { root: string; exists: boolean }[], repos: readonly string[]): Named[] {
  const roots = projects.filter(({ root, exists }) => exists && !repos.some((repo) => sameFolder(repo, root))).map(({ root }) => root)
  const names = [...repos, ...roots].map((root) => repoName(root).toLowerCase())
  return roots.map((root) => ({ name: names.filter((name) => name === repoName(root).toLowerCase()).length > 1 ? root : repoName(root), root }))
}

// readsIn are the folders outside a talk's own repositories that a text points into, for the model to read them.
export function readsIn(text: string, others: readonly Named[], repos: readonly string[]): { name: string; path: string }[] {
  const reads = new Map<string, string>()
  for (const { path } of mentionsIn(text)) {
    const other = others.find(({ name }) => path === name || path.startsWith(`${name}/`))
    if (other) reads.set(other.root, other.name)
    else if (WHOLE.test(path) && !path.startsWith('~')) {
      const folder = /[\\/]$/.test(path) ? path.replace(/(.)[\\/]+$/, '$1') : path.replace(/[\\/][^\\/]*$/, '')
      if (folder && !repos.some((repo) => within(folder, repo))) reads.set(folder, folder)
    }
  }
  return [...reads].map(([path, name]) => ({ name, path }))
}

const within = (folder: string, repo: string) => sameFolder(folder, repo) || folder.startsWith(`${repo.replace(/[\\/]$/, '')}/`)

// isPlace says that a path which a text points at is one to show as such: it has a folder or a file's ending in it, or is the
// name of a project. "@media" or somebody's "@name" is a word.
export const isPlace = (path: string, names: readonly string[] = []): boolean => path.includes('/') || /.\.[A-Za-z0-9]+$/.test(path) || names.includes(path)

// callsOf are the names that a talk about several repositories has for them; none where it is about one.
export const callsOf = (repos: readonly string[]): Named[] => (repos.length > 1 ? namesOf(repos).map((name, n) => ({ name, root: repos[n] })) : [])
