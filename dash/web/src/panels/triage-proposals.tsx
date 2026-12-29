// What a triage proposes, by kind: the findings it is about in their own words, why, and Approve or Reject.
// Each approval and rejection is a `forge findings` command, shown first, and an approval carries the hash of
// the proposal as it was read, so one that changed since is refused. A plan that was approved waits to be started,
// as one of New run does, and opens from here.
import { useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Markdown } from '@/components/forge/markdown'
import { PathWords } from '@/components/forge/path-words'
import { Severity } from '@/components/forge/severity'
import { Said } from '@/components/said'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useAsk } from '@/lib/ask'
import { runState } from '@/lib/status'
import { useAppStatus, useRuns } from '@/lib/live'
import { usePlans, useProfiles } from '@/lib/plans'
import { decided, findingsByFp, PROPOSAL_KINDS, proposalFps, severityOf, summaryOf, type Finding, type Proposal } from '@/lib/projects'
import { listed } from '@/lib/words'
import { useCommands } from '@/workbench/context'
import { openFinding } from '@/workbench/open-finding'
import { TextLink } from './home-parts'

type ByFp = Map<string, Finding> | undefined

const SHOWN = 3 // findings a proposal names before the rest are behind a line
const LONG = 480 // characters of an issue or a request before the rest is behind a key

export function Proposals({
  project,
  triage,
  proposals,
  findings,
  onChanged,
}: {
  project: string
  triage: string
  proposals: Proposal[]
  findings: Finding[] | undefined // not read yet
  onChanged: () => void
}) {
  const byFp: ByFp = findings && findingsByFp(findings)
  return Object.keys(PROPOSAL_KINDS).map((kind) => {
    // What is still to decide comes first.
    const items = proposals.filter((p) => p.kind === kind).sort((a, b) => Number(!!decided(a)) - Number(!!decided(b)))
    if (items.length === 0) return null
    return (
      <section key={kind} aria-label={PROPOSAL_KINDS[kind]} className="border-b border-rule px-3 pt-2.5 pb-3 last:border-b-0">
        <h2 className="m-0 mb-2 flex items-baseline gap-2 text-item text-ink-strong">
          {PROPOSAL_KINDS[kind]} <span className="mono-meta text-muted-foreground">{items.length}</span>
        </h2>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {items.map((p) => (
            <ProposalItem key={p.id} project={project} triage={triage} proposal={p} byFp={byFp} onChanged={onChanged} />
          ))}
        </ul>
      </section>
    )
  })
}

function ProposalItem({ project, triage, proposal, byFp, onChanged }: { project: string; triage: string; proposal: Proposal; byFp: ByFp; onChanged: () => void }) {
  const ask = useAsk()
  const readOnly = useAppStatus()?.read_only ?? false
  const done = decided(proposal)
  const approve = () =>
    ask({
      ...approvalOf(proposal, byFp),
      action: 'Approve',
      request: { kind: 'triage.apply', project, triage, proposal: proposal.id, hash: proposal.hash },
      onDone: onChanged,
      closeOnDone: true,
    })
  const reject = () =>
    ask({
      title: 'Reject this proposal?',
      text: 'forge records that you turned it down; the findings stay as they are.',
      action: 'Reject',
      request: { kind: 'triage.reject', project, triage, proposal: proposal.id },
      onDone: onChanged,
      closeOnDone: true,
    })
  return (
    <li data-proposal={proposal.id} className="flex flex-col gap-2 rounded-key border border-rule bg-module-2 px-2.5 py-2">
      <About proposal={proposal} byFp={byFp} />
      {proposal.kind === 'plan' && !done && <NoModels />}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        {done ? (
          <>
            <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
              <Lamp state={done === 'applied' ? 'green' : 'off'} decorative />
              {DECIDED[done] ?? done}
            </span>
            {proposal.kind === 'plan' && done === 'applied' && <PlanMade proposal={proposal} />}
          </>
        ) : (
          <>
            <Button size="sm" variant="outline" onClick={approve} disabled={!triage || readOnly}>
              Approve
            </Button>
            <Button size="sm" variant="ghost" onClick={reject} disabled={!triage || readOnly}>
              Reject
            </Button>
          </>
        )}
      </div>
    </li>
  )
}

const DECIDED: Record<string, string> = { applied: 'Approved', rejected: 'Rejected' }

// approvalOf says what approving a proposal does, in the words of the findings it is about.
function approvalOf(p: Proposal, byFp: ByFp): { title: string; text: string } {
  const n = proposalFps(p).length
  const named = (fp: string | null | undefined) => {
    const finding = fp ? byFp?.get(fp) : undefined
    return finding ? `“${summaryOf(finding).replace(/\.$/, '')}”` : 'a finding that is gone'
  }
  const these = n === 1 ? 'the finding' : `the ${n} findings`
  switch (p.kind) {
    case 'duplicate':
      return { title: 'Mark it as a repeat?', text: `It leaves the open findings: ${named(p.fp)} repeats ${named(p.of)}, which stays.` }
    case 'fixed':
      return { title: 'Mark it as fixed?', text: `It leaves the open findings: ${named(p.fp)} is fixed${p.commit ? ` by ${p.commit.slice(0, 9)}` : ''}.` }
    case 'tag':
      return { title: n === 1 ? 'Tag this finding?' : `Tag these ${n} findings?`, text: `forge adds ${listed(p.tags ?? [])} to ${these}. The tags they have stay.` }
    case 'issue':
      return { title: 'Keep this issue to file?', text: `forge marks ${these} to file as “${p.title ?? ''}”. No GitHub issue is made yet.` }
    case 'plan':
      return { title: 'Make this plan?', text: 'forge writes the plan down, with the models of your default profile for its tasks. You can open it then, and nothing runs until you start it.' }
  }
  return { title: 'Approve this proposal?', text: 'forge does what it proposes.' }
}

// NoModels says that a plan cannot be made yet: forge takes the models of its tasks from the default profile, and picks
// none by itself.
function NoModels() {
  const { value, routed, stops } = useProfiles()
  if (!stops && (!value || routed || value.some((p) => p.default))) return null
  return (
    <p className="m-0 text-[12.5px] leading-[18px] text-muted-foreground">
      {stops ?? 'No profile is the default, and forge takes the models of a plan from it.'} <TextLink href="#/library/models/profiles">Set one</TextLink>
    </p>
  )
}

// PlanMade opens a plan that was approved: where it waits to be started, or the run it became. One that forge does not
// list, for it was approved in a terminal and not planned there, says its folder.
function PlanMade({ proposal: p }: { proposal: Proposal }) {
  const store = useCommands()
  const run = useRuns().value?.runs.find((r) => r.key === p.run)
  const plan = usePlans().value?.find((one) => one.key === p.run)
  const key = p.run
  if (!key || (!run && !plan)) return p.plan_dir ? <span className="mono-code min-w-0 wrap-anywhere text-muted-foreground"><PathWords text={p.plan_dir} /></span> : null
  const started = run ? runState(run) !== 'planned' : plan?.state === 'started'
  return (
    <Button size="sm" variant="outline" onClick={() => (started ? store.openRun(key) : store.openPlan(key))}>
      {started ? 'Open its run' : 'Open the plan'}
    </Button>
  )
}

// About says a proposal: the finding and what it repeats or fixed it, or the title and the findings under it.
function About({ proposal: p, byFp }: { proposal: Proposal; byFp: ByFp }) {
  const fps = proposalFps(p)
  const why = p.why || p.evidence
  const text = p.body || p.request
  switch (p.kind) {
    case 'duplicate':
      return (
        <>
          <Named fps={fps} byFp={byFp} />
          <span className="text-[12.5px] text-muted-foreground">repeats:</span>
          <Named fps={p.of ? [p.of] : []} byFp={byFp} />
          <Why>{why}</Why>
        </>
      )
    case 'fixed':
      return (
        <>
          <Named fps={fps} byFp={byFp} />
          <Why>{why}</Why>
          {p.commit && (
            <span className="text-[12.5px] text-muted-foreground">
              Fixed by <span className="font-mono text-[12px] text-ink-2">{p.commit.slice(0, 9)}</span>
            </span>
          )}
        </>
      )
    case 'tag':
      return (
        <>
          <span className="flex flex-wrap items-center gap-1.5 text-body text-ink-strong">
            Tag {fps.length === 1 ? 'it' : `these ${fps.length}`}
            {(p.tags ?? []).map((tag) => (
              <Badge key={tag}>{tag}</Badge>
            ))}
          </span>
          <Named fps={fps} byFp={byFp} />
        </>
      )
  }
  return (
    <>
      <span className="text-body font-semibold break-words text-ink-strong">{p.title || p.kind}</span>
      {text && <Words text={text} />}
      <Named fps={fps} byFp={byFp} />
    </>
  )
}

// Words is an issue's text or what a plan is asked for, as the model wrote it: of a long one its beginning, up to the
// end of a line or a word, until all of it is asked for.
function Words({ text }: { text: string }) {
  const [all, setAll] = useState(false)
  const long = text.length > LONG * 1.25 // a few lines more are not worth a key
  const start = long ? text.slice(0, LONG).replace(/\s+\S*$/, '') : text
  return (
    <>
      <Markdown text={all || !long ? text : `${start} …`} className="text-[13px] leading-[19px] text-ink-2" />
      {long && (
        <Button size="sm" variant="ghost" className="-ml-2 self-start" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show less' : 'Read all of it'}
        </Button>
      )}
    </>
  )
}

function Why({ children }: { children: string | null | undefined }) {
  return children ? <p className="m-0 text-[13px] leading-[19px] break-words whitespace-pre-line text-ink-2">{children}</p> : null
}

// Named is findings in their own words, each a way to the diff it was found in. More than a few stand behind
// a line that opens.
function Named({ fps, byFp }: { fps: string[]; byFp: ByFp }) {
  const [first, rest] = fps.length > SHOWN + 1 ? [fps.slice(0, SHOWN), fps.slice(SHOWN)] : [fps, []]
  return (
    <>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {first.map((fp) => (
          <NamedFinding key={fp} fp={fp} finding={byFp?.get(fp)} busy={!byFp} />
        ))}
      </ul>
      {rest.length > 0 && (
        <details>
          <summary className="w-fit cursor-pointer rounded-small text-[12.5px] text-ink-2 hover:text-ink-strong">and {rest.length} more</summary>
          <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0">
            {rest.map((fp) => (
              <NamedFinding key={fp} fp={fp} finding={byFp?.get(fp)} busy={!byFp} />
            ))}
          </ul>
        </details>
      )}
    </>
  )
}

function NamedFinding({ fp, finding, busy }: { fp: string; finding: Finding | undefined; busy: boolean }) {
  const store = useCommands()
  if (!finding) return <li className="mono-meta text-muted-foreground">{busy ? 'Reading the finding.' : `Finding ${fp}, which is gone`}</li>
  const p = severityOf(finding)
  return (
    <li>
      <button
        type="button"
        title="See it in the diff"
        disabled={!finding.run}
        onClick={() => openFinding(store, finding)}
        className="-mx-1 flex w-[calc(100%+8px)] min-w-0 cursor-pointer items-start gap-2 rounded-small px-1 py-0.5 text-left hover:bg-key-hover disabled:cursor-default"
      >
        {p !== null && <Severity p={p} className="mt-px flex-none" />}
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] leading-[18px] break-words text-ink-strong">
            <Said text={summaryOf(finding)} />
          </span>
          {finding.location && <span className="block truncate mono-code text-muted-foreground">{finding.location}</span>}
        </span>
      </button>
    </li>
  )
}
