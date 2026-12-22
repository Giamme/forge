// What a triage proposes, by kind: the findings it is about in their own words, why, and Approve or Reject.
// Each approval and rejection is a `forge findings` command, shown first, and an approval carries the hash of
// the proposal as it was read, so one that changed since is refused.
import { Lamp } from '@/components/forge/lamp'
import { Severity } from '@/components/forge/severity'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useAsk } from '@/lib/ask'
import { useAppStatus } from '@/lib/live'
import { decided, PROPOSAL_KINDS, proposalFps, proposalLine, severityOf, summaryOf, type Finding, type Proposal } from '@/lib/projects'
import { useCommands } from '@/workbench/context'
import { openFinding } from '@/workbench/open-finding'

type ByFp = Map<string, Finding> | undefined

const SHOWN = 3 // findings a proposal names before the rest are behind a line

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
  const byFp: ByFp = findings && new Map(findings.flatMap((f) => (f.fp ? [[f.fp, f] as const] : [])))
  return Object.keys(PROPOSAL_KINDS).map((kind) => {
    // What is still to decide comes first.
    const items = proposals.filter((p) => p.kind === kind).sort((a, b) => Number(!!decided(a)) - Number(!!decided(b)))
    if (items.length === 0) return null
    return (
      <section key={kind} aria-label={PROPOSAL_KINDS[kind]} className="border-b border-rule px-3 pt-2.5 pb-3 last:border-b-0">
        <h3 className="m-0 mb-2 flex items-baseline gap-2 text-item text-ink-strong">
          {PROPOSAL_KINDS[kind]} <span className="mono-meta text-muted-foreground">{items.length}</span>
        </h3>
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
  const n = proposalFps(proposal).length
  const approve = () =>
    ask({
      title: 'Approve this proposal?',
      text:
        proposal.kind === 'issue'
          ? `forge marks ${n === 1 ? 'the finding' : `the ${n} findings`} to file as “${proposal.title ?? ''}”. No GitHub issue is made yet.`
          : proposal.kind === 'plan'
            ? 'forge makes the plan folder and prints its plan command. Nothing runs.'
            : proposalLine(proposal),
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
      <div className="flex items-center gap-1.5">
        {done ? (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
            <Lamp state={done === 'applied' ? 'green' : 'off'} decorative />
            {DECIDED[done] ?? done}
          </span>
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

// About says a proposal: the finding and what it repeats or fixed it, or the title and the findings under it.
function About({ proposal: p, byFp }: { proposal: Proposal; byFp: ByFp }) {
  const fps = proposalFps(p)
  const why = p.why || p.evidence || p.body || p.request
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
      <span className="text-body font-semibold break-words text-ink-strong">{p.title || proposalLine(p)}</span>
      <Why>{why}</Why>
      <Named fps={fps} byFp={byFp} />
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
  if (!finding) return <li className="mono-meta text-muted-foreground">{busy ? 'Reading the finding…' : `Finding ${fp}, which is gone`}</li>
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
          <span className="block text-[13px] leading-[18px] break-words text-ink-strong">{summaryOf(finding)}</span>
          {finding.location && <span className="block truncate mono-meta text-muted-foreground">{finding.location}</span>}
        </span>
      </button>
    </li>
  )
}
