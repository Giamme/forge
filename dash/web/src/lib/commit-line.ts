// The line that commits what a run of one task left in your files, for a terminal to have it typed (workbench/by-hand.ts).
// It is the user's own git that runs it, with their hooks and their name, once they press Enter.
import type { RunLanding, RunSummary } from './forge'
import { shellWord } from './utils'

const MOST = 1000 // characters of a line that a terminal takes (internal/term/term.go)
const SUBJECT = 72 // characters of a commit's first line, as git shows it in full

// typedWord is one word of a line for whichever shell the terminal runs. Double quotes do in every one of them, but for a
// text with a mark that some shell reads in them; single ones do in all but Windows' cmd.
export function typedWord(word: string): string {
  if (/^[\w@%+=:,./-]+$/.test(word)) return word
  if (!/["“”„$`\\!%]/.test(word)) return `"${word}"`
  return /['‘’‚‛]/.test(word) ? shellWord(word) : `'${word}'`
}

// subjectOf is what a run was asked for as the first line of a commit; '' when nobody wrote it down.
export function subjectOf(goal: string | null): string {
  const line = (goal ?? '').trim().split('\n')[0].replace(/\p{C}/gu, ' ').replace(/^#+\s+/, '').replace(/\s+/g, ' ').replace(/[\s.:;,…]+$/, '')
  if (line.length <= SUBJECT) return line
  const cut = line.slice(0, SUBJECT + 1)
  return (/^.{24,}(?=\s)/.exec(cut)?.[0] ?? line.slice(0, SUBJECT)).replace(/[\s.:;,…]+$/, '')
}

// commitLine takes only the run's own files when others are changed too. Two commands stand on one line with a semicolon,
// for Windows' own PowerShell does not know &&.
export function commitLine({ goal, repo, repo_root: root }: Pick<RunSummary, 'goal' | 'repo' | 'repo_root'>, { alone, dirty }: Pick<RunLanding, 'alone' | 'dirty'>): string {
  const subject = subjectOf(goal)
  const commit = `git commit${subject ? ` -m ${typedWord(subject)}` : ''}`
  if (alone) return `git add -A; ${commit}`
  // git names them from the top of the repository, and the run may have worked in a folder of it.
  const from = root && repo !== root ? ':/' : ''
  const paths = (dirty?.paths ?? []).map((path) => typedWord(from + path)).join(' ')
  const line = `git add -- ${paths}; ${commit} -- ${paths}`
  return dirty && dirty.paths.length === dirty.total && line.length <= MOST ? line : 'git status'
}
