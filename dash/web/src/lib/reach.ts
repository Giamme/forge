// What a finding takes to happen, as the reviewer of a whole run says it (docs/reviews.md, "What holds a whole run back").
// What ordinary use brings about needs no words. The review of a task means something else by the same ones.
import type { FinalReviewSummary, Finding } from './forge'
import { listed, upper } from './words'

export interface Reach {
  word: string // beside the finding
  about: string
}

const REACH: Record<string, Reach> = {
  hostile: { word: 'somebody outside can cause it', about: 'It takes no access to the project: a request, an upload, a link or a document that somebody sends brings it about.' },
  unusual: {
    word: 'hardly ever happens',
    about: "Neither use nor anybody outside brings it about: it takes one of the project's own files damaged by hand, for example. The review of a whole run lets such a finding through, unless it is a P0.",
  },
}

export const reachOf = ({ facts }: Partial<Pick<Finding, 'facts'>>): Reach | undefined => REACH[facts?.reach ?? '']

const SEVERITIES = ['P0', 'P1', 'P2', 'P3'] as const

// letThrough says why the review of a whole run passed though it confirmed something bad enough to hold the run back. Its
// counts tell: nothing but what hardly ever happens gets past forge's gate like that.
export function letThrough(review: Pick<FinalReviewSummary, 'findings' | 'threshold'> | null): string | null {
  const { findings: found, threshold } = review ?? {}
  if (!found || !threshold) return null
  const bad = SEVERITIES.filter((severity) => severity <= threshold && found[severity] > 0)
  if (!bad.length) return null
  const which = listed(bad.map((severity) => `the ${severity}${found[severity] > 1 ? 's' : ''}`))
  return `${upper(which)} ${bad.length > 1 || found[bad[0]] > 1 ? 'take' : 'takes'} something that hardly ever happens, so the review passes all the same.`
}
