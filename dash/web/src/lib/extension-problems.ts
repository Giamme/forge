// Everything wrong with an extension, of three kinds: what is wrong in its files, so it cannot run; the calls
// the app refused it while it ran; and what it asked the app for and did not get (a key, a workspace), without
// which it runs all the same.
import { useContributionProblems } from './extension-contributions'
import type { Extension, ExtensionProblem } from './extensions'

export interface ExtensionProblems {
  files: ExtensionProblem[]
  refused: ExtensionProblem[]
  notGiven: { at: string; problem: string }[]
  count: number
}

// placeOf is where a problem is: "forge-extension.json /panels/0/page line 12", or the call or page that met it.
export const placeOf = (p: ExtensionProblem) => [p.file === '.' && p.method ? p.method : p.file, p.field, p.line ? `line ${p.line}` : ''].filter(Boolean).join(' ')

export function useExtensionProblems(e: Extension | undefined): ExtensionProblems {
  const given = useContributionProblems(e?.key ?? '')
  const files = e?.problems ?? []
  const refused = e?.runtime ?? []
  const notGiven = [
    ...given.keys.map((k) => ({ at: `keys ${k.keys}`, problem: `${k.command}: ${k.problem}` })),
    ...given.layouts.map((l) => ({ at: 'layouts', problem: l })),
    ...given.takenIn.map((t) => ({ at: 'the app', problem: t })),
  ]
  return { files, refused, notGiven, count: files.length + refused.length + notGiven.length }
}

// problemsText is all of them as text, for an AI.
export function problemsText({ files, refused, notGiven }: ExtensionProblems): string {
  return [...[...files, ...refused].map((p) => `${placeOf(p)}: ${p.problem}${p.fix ? ` (${p.fix})` : ''}`), ...notGiven.map((n) => `${n.at}: ${n.problem}`)].join('\n')
}
