// What deleting a run takes and what it leaves, in words, from what its dry run printed (`forge runs rm --dry-run`).
export interface Takes {
  archive: boolean
  worktrees: boolean
  branches: boolean
}

export interface Removal {
  text: string
  lost?: string // the work that is gone for good with it
}

// goes says how many of a kind go or stay: "Its worktree stays.", "2 of its 3 branches go."
function goes(n: number, of: number, [one, many]: [string, string], [does, do_]: [string, string]): string {
  if (n === 0) return ''
  if (n < of) return `${n} of its ${of} ${many} ${n === 1 ? does : do_}.`
  return n === 1 ? `Its ${one} ${does}.` : `Its ${n} ${many} ${do_}.`
}
const WORKTREES: [string, string] = ['worktree', 'worktrees']
const BRANCHES: [string, string] = ['branch', 'branches']
const GO: [string, string] = ['goes', 'go']
const STAY: [string, string] = ['stays', 'stay']

export function removalWords(printed: string, takes: Takes): Removal | null {
  const size = /^\s*ok\s+remove\s+would remove .*\(([^()]+)\)\s*$/m.exec(printed)?.[1]
  if (!size) return null
  const trees = [...printed.matchAll(/^\s*worktree\s.*\((run\b[^)]*)\)/gm)].map(([, kind]) => kind)
  const changed = trees.filter((kind) => kind.includes('dirty')).length
  const branches = [...printed.matchAll(/^\s*branch\s+(\S+)\s+(merged|UNMERGED)/gm)].map(([, name, state]) => ({ name, merged: state === 'merged' }))
  // A branch that is checked out in a worktree which stays is kept, whatever was asked.
  const named = /^\s*ok\s+branches\s+would delete (.*)$/m.exec(printed)?.[1].split('; keep ')[0].split(', ') ?? []
  const gone = takes.branches ? branches.filter(({ name }) => named.includes(name)) : []
  const lost = gone.filter(({ merged }) => !merged).length
  const text = [
    `Its files go (${size}), ${takes.archive ? "with a copy in forge's archive" : 'and no copy stays'}.`,
    takes.worktrees ? goes(trees.length - changed, trees.length, WORKTREES, GO) : goes(trees.length, trees.length, WORKTREES, STAY),
    takes.worktrees && changed > 0 ? `${changed === 1 ? 'One with changes stays' : `${changed} with changes stay`}.` : '',
    gone.length > 0 ? goes(gone.length, branches.length, BRANCHES, GO) : goes(branches.length, branches.length, BRANCHES, STAY),
  ]
  return {
    text: text.filter(Boolean).join(' '),
    ...(lost > 0 ? { lost: `${gone.length === 1 ? 'That branch was' : lost === 1 ? 'One of those branches was' : `${lost} of those branches were`} never merged into the branch you are on: the work on ${lost === 1 ? 'it' : 'them'} is lost.` } : {}),
  }
}
