// Triage (H1, board 14, forge-ui's triage of a project's findings): a read-only model reads the open
// findings and proposes what to do with them (duplicates, already fixed, tags, issues to file, plans).
// Nothing changes until you approve a proposal (triage-proposals.tsx). Starting a triage is the one action
// here that calls a model: it goes with the last triage's, or the reviewer the default profile has for hard
// tasks, until you pick another, and the dialog shows the command first. What the last one proposed stays to
// be decided until a newer one proposes something: while that one runs, and after it failed.
import { useState, type FormEvent, type ReactNode } from 'react'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { Spec } from '@/components/forge/spec'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useAsk } from '@/lib/ask'
import { useChatModels } from '@/lib/chats'
import { useKept } from '@/lib/kept'
import { useAppStatus, useRead } from '@/lib/live'
import { useProfiles, type ProfileChoice } from '@/lib/plans'
import { decided, decidedAt, isOpen, triageable, triageWhy, useFindings, useTriage, type ProjectRow, type TriageState } from '@/lib/projects'
import { bool, obj, optional, str } from '@/lib/shape'
import { ago, useNow } from '@/lib/time'
import { NoProject } from '@/workbench/PickInPlace'
import { SpecField } from './chat-parts'
import { Say, Setting } from './library-parts'
import { Proposals } from './triage-proposals'
import { useProjectHere } from './use-project'

const SpecCheck = obj('spec check', { ok: bool, error: optional(str) })

const TONE: Record<TriageState['state'], LampState> = { running: 'amber', done: 'green', failed: 'red' }
const MOST = 400 // what forge reads when it is not told how many
const LIMIT = 2000

export default function TriagePanel() {
  const { project, loading } = useProjectHere()
  if (!project) return <NoProject busy={loading} />
  return <Triage key={project.id} project={project} />
}

function Triage({ project }: { project: ProjectRow }) {
  const [version, setVersion] = useState(0)
  const [running, setRunning] = useState(false)
  const [again, setAgain] = useState(false)
  const triage = useTriage(project.id, running, version)
  const [findings, findingsChanged] = useFindings(project.id)
  const state = triage.value?.state ?? null
  const live = state?.state === 'running'
  // Follow a running triage; stop once it ended. Derived during render, never in an effect.
  if (live !== running && triage.value) setRunning(live)

  // forge answers 404 when the project has no checkout on this machine (or none it can find): a state,
  // not a failure, and no triage can start there.
  if (triage.error === 'not found' || triage.error === 'no checkout') {
    return (
      <div data-slot="triage">
        <Say>No checkout of this project is on this machine, so it cannot be triaged here.</Say>
      </div>
    )
  }
  if (!triage.value) {
    return (
      <div data-slot="triage">
        <Say busy={triage.loading} alert={!!triage.error}>
          {triage.error ? `forge could not read the triage: ${triage.error}.` : 'Reading the triage.'}
        </Say>
      </div>
    )
  }
  const rows = findings.value?.rows
  const from = triage.value.proposals?.triage ?? state?.triage // the triage these proposals are of
  const before = typeof from === 'number' && typeof state?.triage === 'number' && from < state.triage
  // Of an older triage: what is still to decide, and what was decided since the newer one began.
  const began = Date.parse(state?.started ?? '')
  const proposals = (triage.value.proposals?.proposals ?? []).filter((p) => !before || !decided(p) || decidedAt(p) >= began)
  const left = proposals.filter((p) => !decided(p)).length
  const started = () => {
    setAgain(false)
    setVersion((n) => n + 1)
  }
  return (
    <div data-slot="triage" className="h-full min-h-0 overflow-auto" data-scroll-key="triage">
      {state && (
        <StateLine state={state} left={left}>
          {!live && (
            <Button size="sm" variant="outline" aria-expanded={again} onClick={() => setAgain(!again)}>
              Triage again
            </Button>
          )}
        </StateLine>
      )}
      {!live && (!state || again) && (
        <Start project={project.id} open={rows?.filter(isOpen).length} reads={rows && triageable(rows)} left={left} last={state?.spec ?? ''} onStarted={started} />
      )}
      {state?.state === 'done' && proposals.length === 0 && <Say>The model proposed nothing.</Say>}
      {before && proposals.length > 0 && (
        <p className="m-0 border-b border-rule px-3 py-2.5 text-[13px] leading-[19px] text-ink-2">
          {left === 0 ? 'All that the triage before proposed is decided.' : left === 1 ? 'One proposal of the triage before still waits for you.' : `${left} proposals of the triage before still wait for you.`}
        </p>
      )}
      {proposals.length > 0 && (
        <Proposals
          project={project.id}
          triage={String(from ?? '')}
          proposals={proposals}
          findings={rows}
          onChanged={() => {
            setVersion((n) => n + 1)
            findingsChanged()
          }}
        />
      )}
    </div>
  )
}

// StateLine is what the last triage did, or does now, in words.
function StateLine({ state, left, children }: { state: TriageState; left: number; children: ReactNode }) {
  const now = useNow(10_000)
  const began = Date.parse(state.started ?? '')
  const ended = Date.parse(state.finished ?? '')
  const at = state.state === 'running' ? began : ended
  const many = typeof state.findings === 'number' ? `${state.findings} ${state.findings === 1 ? 'finding' : 'findings'}` : 'the findings'
  const read = state.state === 'running' ? `is reading ${many}` : state.state === 'done' ? `read ${many}` : 'did not finish'
  return (
    <section aria-label="The last triage" className="flex flex-col gap-1.5 border-b border-rule px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Lamp state={TONE[state.state]} decorative pulse={state.state === 'running'} />
        <span className="text-body font-semibold text-ink-strong">
          {state.state === 'running' ? 'A triage runs' : state.state === 'failed' ? 'The triage failed' : left ? `${left} to decide` : state.proposals ? 'All decided' : 'Done'}
        </span>
        <span className="flex-1" />
        {children}
      </div>
      <p className="m-0 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12.5px] text-muted-foreground">
        {state.spec && <Spec spec={state.spec} />}
        <span>
          {state.spec ? read : `A model ${read}`}
          {Number.isFinite(at) ? `, ${state.state === 'running' ? 'started ' : ''}${ago(now - at)}` : ''}
        </span>
      </p>
      {state.state === 'failed' && <Why state={state} />}
    </section>
  )
}

// Why is why a triage failed, and under it what the model or its harness said, which often is what to mend.
function Why({ state }: { state: TriageState }) {
  const { why, said } = triageWhy(state)
  return (
    <>
      <p className="m-0 text-body break-words text-alert-ink">{why}</p>
      {said && <p className="m-0 mono-code break-words text-ink-2">{said}</p>}
    </>
  )
}

// readerOf is the reviewer the default profile has for hard tasks: a triage is a review of reviews.
function readerOf(profiles: ProfileChoice[] | undefined): string {
  const qa = profiles?.find((p) => p.default)?.routing?.qa
  return qa?.hard?.[0] ?? qa?.xhard?.[0] ?? qa?.medium?.[0] ?? ''
}

interface StartProps {
  project: string
  open: number | undefined // findings the list shows as open; not read yet
  reads: number | undefined // and how many of them the model gets (triageable)
  left: number // proposals still to decide
  last: string
  onStarted: () => void
}

function Start({ project, open, reads, left, last, onStarted }: StartProps) {
  const ask = useAsk()
  const readOnly = useAppStatus()?.read_only ?? false
  const reader = readerOf(useProfiles().value)
  const standard = last || reader
  const { models } = useChatModels()
  const [spec, setSpec] = useKept(`triage:${project}:model`, '')
  const [max, setMax] = useKept(`triage:${project}:most`, '')
  const wanted = spec.trim() || standard
  const [check] = useRead(wanted && /^[A-Za-z0-9._:/@+-]{1,120}$/.test(wanted) ? `/api/specs/check?spec=${encodeURIComponent(wanted)}` : null, SpecCheck)
  const limit = max.trim() ? Number(max) : undefined
  const badLimit = limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > LIMIT)
  const usable = !!wanted && check.value?.ok === true && !badLimit
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!usable || readOnly) return
    ask({
      title: `Triage the open findings with ${wanted}?`,
      text: 'A read-only model reads them and proposes what to do; this calls the model, and it may take a few minutes. Nothing changes until you approve a proposal.',
      action: 'Start the triage',
      request: { kind: 'triage.start', project, spec: wanted, ...(limit !== undefined ? { max_findings: limit } : {}) },
      onDone: onStarted,
      closeOnDone: true,
    })
  }
  if (open === 0) return <Say>Nothing is open here, so there is nothing to triage.</Say>
  if (reads === 0) {
    return (
      <Say>
        A triage reads what ended runs left open. {open === 1 ? 'The one finding open here is' : `The ${open} open here are`} of work that goes on, or of runs whose folder is gone.
      </Say>
    )
  }
  const most = limit === undefined || badLimit ? MOST : limit
  const what =
    reads === undefined
      ? 'the open findings'
      : reads > most
        ? `the worst ${most} of the ${reads} open findings`
        : `${reads === open ? 'the ' : ''}${reads} open ${reads === 1 ? 'finding' : 'findings'}`
  return (
    <form onSubmit={submit} aria-label="Start a triage" className="flex flex-col gap-3 border-b border-rule px-3 py-3">
      <p className="m-0 text-[13px] leading-[19px] text-ink-2">
        A model reads {what} and proposes what to do with each: the ones that repeat, the ones fixed since, the ones worth an issue or a plan. The worst come first, and nothing changes until you approve it.
      </p>
      {open !== undefined && reads !== undefined && reads < open && (
        <p className="m-0 text-[12.5px] leading-[18px] text-muted-foreground">
          The list shows {open} open. One that came back in several runs is read once, and what a run still works on is left out.
        </p>
      )}
      {left > 0 && <p className="m-0 text-[12.5px] leading-[18px] text-muted-foreground">The {left === 1 ? 'one' : left} still to decide {left === 1 ? 'stays' : 'stay'} here until the new ones are in.</p>}
      <div className="flex flex-col gap-2">
        <Setting label="Model" htmlFor="triage-spec">
          <SpecField id="triage-spec" label="Model" value={spec} standard={standard} whose={last ? "the last triage's" : "the profile's reviewer"} required models={models} onPick={setSpec} />
        </Setting>
        <Setting label="At most" htmlFor="triage-max">
          <Input id="triage-max" inputMode="numeric" value={max} placeholder={String(MOST)} onChange={(e) => setMax(e.target.value)} className="w-20" aria-invalid={badLimit || undefined} />
          <span className="text-[13px] text-muted-foreground">findings</span>
        </Setting>
      </div>
      {badLimit && <FieldError>A whole number from 1 to {LIMIT}.</FieldError>}
      {wanted && (check.error || check.value?.ok === false) && <FieldError>{check.value?.error ?? check.error}</FieldError>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Button type="submit" disabled={!usable || readOnly}>
          Start a triage
        </Button>
        <span className="min-w-0 flex-[1_1_120px] text-[12.5px] text-muted-foreground">
          {readOnly ? 'This dashboard only reads.' : check.loading ? 'Checking that forge can run it.' : 'It takes a few minutes.'}
        </span>
      </div>
    </form>
  )
}
