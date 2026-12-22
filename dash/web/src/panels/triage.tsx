// Triage (H1, board 14, forge-ui's triage of a project's findings): a read-only model reads the open
// findings and proposes what to do with them (duplicates, already fixed, tags, issues to file, plans).
// Nothing changes until you approve a proposal: each approval and rejection is a `forge findings`
// command, shown first, and an approval carries the hash of the proposal as it was read, so a proposal
// that changed since is refused. Starting a triage is the one action here that calls a model.
import { useState, type FormEvent } from 'react'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { Plate } from '@/components/forge/plate'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAsk } from '@/lib/ask'
import { useKept } from '@/lib/kept'
import { useRead } from '@/lib/live'
import {
  decided,
  PROPOSAL_KINDS,
  proposalFps,
  proposalLine,
  usePickedProject,
  useProjects,
  useTriage,
  type Proposal,
  type TriageState,
} from '@/lib/projects'
import { obj, bool, optional, str } from '@/lib/shape'
import { Bar, Label, Say } from './library-parts'
import { NoProject } from '@/workbench/PickInPlace'

const SpecCheck = obj('spec check', { ok: bool, error: optional(str) })

const TONE: Record<TriageState['state'], LampState> = { running: 'amber', done: 'green', failed: 'red' }

export default function TriagePanel() {
  const [projects] = useProjects()
  const [id] = usePickedProject(projects.value?.projects)
  const [version, setVersion] = useState(0)
  const [running, setRunning] = useState(false)
  const triage = useTriage(id, running, version)
  const state = triage.value?.state ?? null
  const live = state?.state === 'running'
  // Follow a running triage; stop once it ended. Derived during render, never in an effect.
  if (live !== running && triage.value) setRunning(live)
  const changed = () => setVersion((n) => n + 1)

  if (!id) return <NoProject busy={projects.loading} />
  const proposals = triage.value?.proposals?.proposals ?? []
  const number = String(state?.triage ?? triage.value?.proposals?.triage ?? '')

  // forge answers 404 when the project has no checkout on this machine (or none it can find): a state,
  // not a failure, and no triage can start there.
  const away = triage.error === 'not found' || triage.error === 'no checkout'
  return (
    <div data-slot="triage" className="flex h-full min-h-0 flex-col">
      {!away && <Start project={id} disabled={live} onStarted={changed} />}
      <div className="min-h-0 flex-1 overflow-auto">
        {away ? (
          <Say>No checkout of this project is on this machine, so it cannot be triaged here.</Say>
        ) : !triage.value ? (
          <Say busy={triage.loading} alert={!!triage.error}>
            {triage.error ? `forge could not read the triage: ${triage.error}.` : 'Reading the triage.'}
          </Say>
        ) : !state ? (
          <Say>No triage has run in this project yet.</Say>
        ) : (
          <>
            <StateLine state={state} />
            {state.state === 'done' && proposals.length === 0 && <Say>The model proposed nothing.</Say>}
            {Object.keys(PROPOSAL_KINDS).map((kind) => {
              const items = proposals.filter((p) => p.kind === kind)
              if (items.length === 0) return null
              return (
                <section key={kind} aria-label={PROPOSAL_KINDS[kind]} className="border-b border-rule px-3 py-2">
                  <div className="mb-1.5 flex items-center gap-2">
                    <Plate>{PROPOSAL_KINDS[kind]}</Plate>
                    <span className="mono-meta text-muted-foreground">{items.length}</span>
                  </div>
                  <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                    {items.map((p) => (
                      <ProposalItem key={p.id} project={id} triage={number} proposal={p} onChanged={changed} />
                    ))}
                  </ul>
                </section>
              )
            })}
          </>
        )}
      </div>
    </div>
  )
}

function StateLine({ state }: { state: TriageState }) {
  const bits = [
    state.spec,
    typeof state.findings === 'number' ? `${state.findings} findings` : null,
    state.state === 'done' && typeof state.proposals === 'number' ? `${state.proposals} proposals` : null,
  ]
  return (
    <div className="flex flex-col gap-1 border-b border-rule px-3 py-2">
      <div className="flex items-center gap-2">
        <Lamp state={TONE[state.state]} decorative pulse={state.state === 'running'} />
        <span className="label-small text-ink-strong">{state.state === 'running' ? 'Running' : state.state === 'done' ? 'Done' : 'Failed'}</span>
        <span className="mono-meta text-muted-foreground">{bits.filter(Boolean).join(' · ')}</span>
      </div>
      {state.state === 'failed' && <span className="text-body text-alert-ink">{state.reason || 'forge gave no reason.'}</span>}
    </div>
  )
}

function Start({ project, disabled, onStarted }: { project: string; disabled: boolean; onStarted: () => void }) {
  const ask = useAsk()
  const [spec, setSpec] = useKept(`triage:${project}:model`, '')
  const [max, setMax] = useKept(`triage:${project}:most`, '')
  const wanted = spec.trim()
  const [check] = useRead(wanted && /^[A-Za-z0-9._:/@+-]{1,120}$/.test(wanted) ? `/api/specs/check?spec=${encodeURIComponent(wanted)}` : null, SpecCheck)
  const limit = max.trim() ? Number(max) : undefined
  const badLimit = limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 2000)
  const usable = !!wanted && check.value?.ok === true && !badLimit
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!usable || disabled) return
    ask({
      title: `Triage the open findings with ${wanted}?`,
      text: 'A read-only model reads them and proposes what to do; this calls the model, and it may take a few minutes. Nothing changes until you approve a proposal.',
      action: 'Start the triage',
      request: { kind: 'triage.start', project, spec: wanted, ...(limit !== undefined ? { max_findings: limit } : {}) },
      onDone: onStarted,
      closeOnDone: true,
    })
  }
  return (
    <Bar>
      <form onSubmit={submit} aria-label="Start a triage" className="flex flex-1 flex-wrap items-center gap-2">
        <Label htmlFor="triage-spec">Model</Label>
        <Input id="triage-spec" size="sm" value={spec} placeholder="sol:high" onChange={(e) => setSpec(e.target.value)} className="w-32" />
        <Label htmlFor="triage-max">At most</Label>
        <Input id="triage-max" size="sm" inputMode="numeric" value={max} placeholder="all" onChange={(e) => setMax(e.target.value)} className="w-16" aria-invalid={badLimit || undefined} />
        <Button size="sm" type="submit" disabled={!usable || disabled}>
          Start a triage
        </Button>
        <span className="mono-meta text-muted-foreground">
          {disabled
            ? 'a triage runs'
            : !wanted
              ? 'a model spec forge can dispatch'
              : check.loading
                ? 'checking the model…'
                : check.value?.ok
                  ? 'forge can run it'
                  : (check.value?.error ?? check.error ?? '')}
        </span>
      </form>
    </Bar>
  )
}

function ProposalItem({ project, triage, proposal, onChanged }: { project: string; triage: string; proposal: Proposal; onChanged: () => void }) {
  const ask = useAsk()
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
    <li data-proposal={proposal.id} className="flex flex-col gap-1 rounded-md border border-rule bg-module-2 px-2.5 py-2">
      <div className="text-body font-semibold text-ink-strong">{proposalLine(proposal)}</div>
      {proposal.why && <div className="text-body text-ink-2">{proposal.why}</div>}
      <div className="flex items-center gap-1.5">
        <span className="mono-meta text-muted-foreground">{proposal.id}</span>
        <span className="flex-1" />
        {done ? (
          <span className="label-small text-muted-foreground">{done}</span>
        ) : (
          <>
            <Button size="sm" onClick={approve} disabled={!triage}>
              Approve
            </Button>
            <Button size="sm" variant="outline" onClick={reject} disabled={!triage}>
              Reject
            </Button>
          </>
        )}
      </div>
    </li>
  )
}
