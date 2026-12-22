// Controls (E11, board 12 left): the selected run's controls as forge holds them, each change asked
// first. The scheduler (drain, resume, stop, and stop now, marked apart), the whole run's values, and the
// models and agents of the tasks that have not started. A task's own controls are in This task, the
// changes made so far in Change log. Every change is a `forge control` command the dialog shows before
// it runs; once it ran, the controls are read again.
import { Fragment, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAsk } from '@/lib/ask'
import type { CommandRequest } from '@/lib/commands'
import {
  agentNameOf,
  blocking,
  countOf,
  finished,
  LEVELS,
  list,
  minutesOf,
  modelLabel,
  parallelOf,
  poolOf,
  runLevel,
  secondsOf,
  TIERS,
  useAgentList,
  useControls,
  type Level,
} from '@/lib/controls'
import type { AgentList, Controls, RunDetail } from '@/lib/forge'
import type { Live } from '@/lib/forgedata'
import { useKept } from '@/lib/kept'
import { useSelection } from '@/workbench/context'
import { Bank, ControlsGate, LiveLine, Section, SetField, Specs, Why } from './controls-parts'

export default function ControlsPanel() {
  const [picked] = useSelection()
  const data = useControls(picked.run)
  return (
    <div data-slot="controls" className="flex h-full min-h-0 flex-col overflow-auto">
      <ControlsGate data={data}>{(controls, run) => <RunControls controls={controls} run={run} again={data.again} />}</ControlsGate>
    </div>
  )
}

interface Props {
  controls: Controls
  run: RunDetail
  again: () => void
}

function RunControls({ controls, run, again }: Props) {
  const ask = useAsk()
  const over = finished(controls)
  const change = (request: CommandRequest, title: string, text: string, action = 'Apply', done?: () => void, destructive?: boolean) =>
    ask({
      title,
      text,
      action,
      request,
      destructive,
      onDone: () => {
        done?.()
        again()
      },
    })
  return (
    <>
      <Scheduler controls={controls} run={run} change={change} />
      {over ? (
        <Section title="The whole run">
          <Why>The run has finished: every task merged, so its controls have nothing left to change.</Why>
        </Section>
      ) : (
        <>
          <WholeRun controls={controls} run={run} change={change} />
          <NotStarted controls={controls} run={run} change={change} />
        </>
      )}
    </>
  )
}

type Change = (request: CommandRequest, title: string, text: string, action?: string, done?: () => void, destructive?: boolean) => void

// Scheduler: whether a scheduler runs the plan, and the keys that act on it. Stop now is apart, red.
function Scheduler({ controls, run, change }: { controls: Controls; run: RunDetail; change: Change }) {
  const { live } = controls
  const { drained, stopping } = controls.run
  const key = run.key
  return (
    <section aria-label="The scheduler" className="flex flex-col gap-2 border-b border-rule p-3">
      <LiveLine controls={controls} />
      <div className="flex flex-wrap items-center gap-1.5">
        {drained ? (
          <Button
            size="sm"
            variant="outline"
            disabled={!live || !!stopping}
            title="Start tasks again"
            onClick={() => change({ kind: 'control.resume', run: key }, 'Resume the run?', 'The scheduler starts tasks again at its next pass.', 'Resume')}
          >
            Resume
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={!live || !!stopping}
            title="Start nothing new; running tasks finish"
            onClick={() =>
              change({ kind: 'control.drain', run: key }, 'Drain the run?', 'Running tasks finish, and nothing new starts until you resume it.', 'Drain')
            }
          >
            Drain
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={!live || !!stopping}
          title="Let running tasks finish, then end the run"
          onClick={() =>
            change(
              { kind: 'control.stop', run: key },
              'Stop the run once its running tasks finish?',
              'Nothing new starts, and the run ends without its verification, unless every task has merged by then.',
              'Stop',
            )
          }
        >
          Stop
        </Button>
        <span className="flex-1" />
        <Button
          size="sm"
          variant="destructive"
          disabled={!live || stopping === 'now'}
          title="Interrupt running tasks and end the run"
          onClick={() =>
            change(
              { kind: 'control.stop', run: key, now: true },
              'Stop the run now?',
              'Running tasks are interrupted, as Ctrl-C does, and the run ends without its verification.',
              'Stop now',
              undefined,
              true,
            )
          }
        >
          Stop now
        </Button>
      </div>
    </section>
  )
}

const ATTEMPT = "Applies at each task's next attempt."

function WholeRun({ controls, run, change }: { controls: Controls; run: RunDetail; change: Change }) {
  const values = controls.run
  const { level, set } = runLevel(controls)
  const key = run.key
  const id = (name: string) => `ctl-${key}-${name}`
  const setKey = (name: string, value: string, title: string, text: string, done?: () => void) =>
    change({ kind: 'control.set', run: key, key: name, value }, title, text, 'Apply', done)
  const levelChoice = set ? level : 'default'
  const pickLevel = (next: Level | 'default') => {
    if (next === 'default') {
      setKey('qa-threshold', 'default', `Go back to forge's default threshold (P2)?`, `${list(blocking('P2'))} findings will fail a review. ${ATTEMPT}`)
      return
    }
    const tolerated = LEVELS.filter((l) => !blocking(next).includes(l))
    setKey(
      'qa-threshold',
      next,
      `Block reviews from ${next} instead of ${level}?`,
      `${list(blocking(next))} findings will fail a review${tolerated.length ? `; ${list(tolerated)} findings will not` : ''}. ${ATTEMPT} Merged tasks stay merged.`,
    )
  }
  const notLive = !controls.live
  return (
    <Section title="The whole run">
      <div className="flex flex-col gap-1">
        <span className="label-small text-muted-foreground">Reviews block from</span>
        <div className="flex flex-wrap items-center gap-2">
          <Bank
            label="Reviews block from"
            value={levelChoice}
            onPick={pickLevel}
            choices={[{ value: 'default', text: 'Default', title: "forge's default, P2" }, ...LEVELS.map((l) => ({ value: l, text: l }))]}
          />
          <span className="mono-meta text-muted-foreground">
            {list(blocking(level))} fail a review{set ? '' : " (forge's default)"}
          </span>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-3">
        <SetField
          id={id('timeout')}
          label="Timeout"
          unit={values.timeout === null ? "min · each model's own" : 'min'}
          value={minutesOf(values.timeout)}
          placeholder="—"
          check={secondsOf}
          onSet={(seconds, done) =>
            setKey(
              'timeout',
              seconds,
              seconds === '0' ? 'Turn the time limit on model calls off?' : `Stop each model call after ${minutesOf(Number(seconds))} min?`,
              ATTEMPT,
              done,
            )
          }
        />
        <SetField
          id={id('escalate-after')}
          label="Escalate after"
          unit="failures"
          width="w-12"
          value={values.escalate_after === null ? '' : String(values.escalate_after)}
          check={countOf}
          onSet={(n, done) =>
            setKey(
              'escalate-after',
              n,
              n === '0' ? 'Turn escalation off?' : `Move a task to a stronger model after ${n} failed ${n === '1' ? 'attempt' : 'attempts'}?`,
              'Applies at the next retry decision.',
              done,
            )
          }
        />
        <SetField
          id={id('verify-retries')}
          label="Verify retries"
          width="w-12"
          value={values.verify_retries === null ? '' : String(values.verify_retries)}
          check={countOf}
          onSet={(n, done) =>
            setKey('verify-retries', n, `Retry the run's verification up to ${n} ${n === '1' ? 'time' : 'times'} after it fails?`, 'Applies at the next verification.', done)
          }
        />
        <SetField
          id={id('retry-budget')}
          label="Retry budget"
          width="w-12"
          value={values.retry_budget === null ? '' : String(values.retry_budget)}
          placeholder="—"
          disabled={notLive}
          title={notLive ? 'Only while the run is live' : undefined}
          check={countOf}
          onSet={(n, done) =>
            setKey('retry-budget', n, `Give each task ${n} ${n === '1' ? 'retry' : 'retries'}?`, "The retries a task may use, unless it has its own. Applies at the next retry decision.", done)
          }
        />
        <SetField
          id={id('max-parallel')}
          label="At once"
          unit="tasks"
          width="w-12"
          value={values.max_parallel === null ? '' : String(values.max_parallel)}
          placeholder="—"
          disabled={notLive}
          title={notLive ? 'Only while the run is live' : undefined}
          check={parallelOf}
          onSet={(n, done) =>
            setKey('max-parallel', n, `Run at most ${n} ${n === '1' ? 'task' : 'tasks'} at once?`, 'A lower limit lets running tasks finish: it never stops one. Applies at the next dispatch.', done)
          }
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <OnOff
          label="Tests before review"
          value={values.pre_review_tests}
          onPick={(on) =>
            setKey(
              'pre-review-tests',
              on,
              on === 'on' ? 'Run the tests before each review?' : 'Stop running the tests before each review?',
              ATTEMPT,
            )
          }
        />
        <OnOff
          label="Effort step"
          value={values.escalate_effort}
          onPick={(on) =>
            setKey(
              'escalate-effort',
              on,
              on === 'on' ? 'Turn the effort step on?' : 'Turn the effort step off?',
              on === 'on'
                ? 'At the top tier, a task is tried once more at the next effort its model takes before it stops. Applies at the next retry decision.'
                : 'At the top tier, a task that used up its escalation stops with a split suggestion. Applies at the next retry decision.',
            )
          }
        />
      </div>
      {notLive && <Why>Retry budget and At once change only while the run is live.</Why>}
    </Section>
  )
}

function OnOff({ label, value, onPick }: { label: string; value: string; onPick: (value: 'on' | 'off') => void }) {
  return (
    <span className="flex items-center gap-2">
      <span className="label-small text-muted-foreground">{label}</span>
      <Bank
        label={label}
        value={value === 'on' ? 'on' : 'off'}
        onPick={onPick}
        choices={[
          { value: 'on', text: 'On' },
          { value: 'off', text: 'Off' },
        ]}
      />
    </span>
  )
}

const TIER_NAME: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High' }

// NotStarted: the models and agents of the tasks that have not started, by difficulty. A change rewrites
// the plan's rows for those tasks; a started task keeps its model (a pin or a retry changes that one).
function NotStarted({ controls, run, change }: { controls: Controls; run: RunDetail; change: Change }) {
  const [open, setOpen] = useKept<string | null>(`tier-${run.key}`, null)
  const agents = useAgentList(run.key)
  const tiers = TIERS.map((name) => ({ name, tier: controls.tiers[name] })).filter((t) => t.tier && t.tier.tasks > 0)
  const pending = tiers.reduce((n, t) => n + t.tier.pending, 0)
  const total = Object.keys(controls.tasks).length
  return (
    <Section title="Tasks that have not started" meta={`${pending} of ${total}`}>
      {tiers.length === 0 ? (
        <Why>No task of this plan has a difficulty, so none is changed by tier.</Why>
      ) : (
        <div className="overflow-hidden rounded-small border border-rule">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Difficulty</TableHead>
                <TableHead>Dwarf</TableHead>
                <TableHead>QA</TableHead>
                <TableHead>Agent</TableHead>
                <TableHead>
                  <span className="sr-only">Change</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tiers.map(({ name, tier }) => {
                const names = [...new Set([...tier.agents.dwarf, ...tier.agents.qa])]
                const editing = open === name
                return (
                  <Fragment key={name}>
                    <TableRow aria-selected={editing || undefined}>
                      <TableCell className="whitespace-nowrap">
                        <span className="font-semibold text-ink-strong">{TIER_NAME[name]}</span>{' '}
                        <span className="mono-meta text-muted-foreground">
                          {tier.pending} {tier.pending === 1 ? 'task' : 'tasks'}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Specs specs={tier.dwarf} />
                      </TableCell>
                      <TableCell>
                        <Specs specs={tier.qa} />
                      </TableCell>
                      <TableCell>
                        {tier.pending ? <span className="mono-meta text-ink">{names.join(', ') || 'none'}</span> : <span className="text-muted-foreground">—</span>}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={tier.pending === 0}
                          aria-expanded={editing}
                          aria-label={`Change the ${name} tasks`}
                          title={tier.pending === 0 ? 'Every task of this difficulty has started: a pin or a retry changes its model' : undefined}
                          onClick={() => setOpen(editing ? null : name)}
                        >
                          Change
                        </Button>
                      </TableCell>
                    </TableRow>
                    {editing && (
                      <TableRow>
                        <TableCell colSpan={5}>
                          <TierEditor
                            controls={controls}
                            run={run}
                            tier={name}
                            pending={tier.pending}
                            agents={agents}
                            change={change}
                            current={{ dwarf: tier.dwarf.join(','), qa: tier.qa.join(',') }}
                          />
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </Section>
  )
}

function tasksOf(tier: string, pending: number): string {
  return `the ${pending} ${tier} ${pending === 1 ? 'task that has' : 'tasks that have'} not started`
}

// The words for what a spec runs, for the dialog.
function runs(controls: Controls, specs: string[]): string {
  return specs.map((spec) => `${spec} runs ${modelLabel(controls, spec) ?? 'a model forge does not know'}`).join('; ')
}

function TierEditor({
  controls,
  run,
  tier,
  pending,
  agents,
  change,
  current,
}: {
  controls: Controls
  run: RunDetail
  tier: string
  pending: number
  agents: Live<AgentList>
  change: Change
  current: { dwarf: string; qa: string }
}) {
  const id = (name: string) => `tier-${run.key}-${tier}-${name}`
  const [dwarf, setDwarf] = useKept(id('dwarf'), '')
  const [qa, setQa] = useKept(id('qa'), '')
  const [dwarfAgent, setDwarfAgent] = useKept(id('dwarf-agent'), '')
  const [qaAgent, setQaAgent] = useKept(id('qa-agent'), '')
  const [error, setError] = useState<string | null>(null)
  const models = (event: FormEvent) => {
    event.preventDefault()
    const d = poolOf(dwarf)
    const q = poolOf(qa)
    if (!d.ok) return setError(`Dwarf: ${d.error}`)
    if (!q.ok) return setError(`QA: ${q.error}`)
    if (!d.value && !q.value) return setError('Name a dwarf, a QA model or both.')
    setError(null)
    const roles = [d.value ? `dwarf ${d.value}` : null, q.value ? `QA ${q.value}` : null].filter(Boolean).join(' and ')
    const pool = d.specs.length > 1 || q.specs.length > 1 ? ' A pool is handed out in task order.' : ''
    change(
      { kind: 'control.models', run: run.key, tier, ...(d.value ? { dwarf: d.value } : {}), ...(q.value ? { qa: q.value } : {}) },
      `Use ${roles} for ${tasksOf(tier, pending)}?`,
      `${runs(controls, [...d.specs, ...q.specs])}. Each task takes it when it starts; started tasks keep their model.${pool}`,
      'Apply',
      () => {
        setDwarf('')
        setQa('')
      },
    )
  }
  const agentsChange = (event: FormEvent) => {
    event.preventDefault()
    if (!dwarfAgent && !qaAgent) return setError('Choose an agent for the dwarf, the QA or both.')
    for (const name of [dwarfAgent, qaAgent]) {
      if (name && !agentNameOf(name).ok) return setError(`${name} is not an agent name.`)
    }
    setError(null)
    const words = (name: string) => (name === 'inherit' ? "the plan's agent" : name === 'none' ? 'no agent' : `agent ${name}`)
    const roles = [dwarfAgent ? `${words(dwarfAgent)} for the dwarf` : null, qaAgent ? `${words(qaAgent)} for the QA` : null].filter(Boolean).join(' and ')
    change(
      { kind: 'control.agents', run: run.key, tier, ...(dwarfAgent ? { dwarf: dwarfAgent } : {}), ...(qaAgent ? { qa: qaAgent } : {}) },
      `Use ${roles} in ${tasksOf(tier, pending)}?`,
      'Each task gets it as its own when it starts; started tasks keep theirs.',
      'Apply',
      () => {
        setDwarfAgent('')
        setQaAgent('')
      },
    )
  }
  const names = (agents.value?.agents ?? []).filter((a) => !a.error && !(a.check?.errors.length ?? 0)).map((a) => a.name)
  return (
    <div className="flex flex-col gap-3 py-1">
      <form className="flex flex-wrap items-end gap-2" onSubmit={models} noValidate aria-label={`Models of the ${tier} tasks`}>
        <label className="flex flex-col gap-1" htmlFor={id('dwarf')}>
          <span className="label-small text-muted-foreground">Dwarf</span>
          <Input id={id('dwarf')} size="sm" className="w-44 font-mono" placeholder={current.dwarf || 'e.g. haiku:xhigh'} value={dwarf} onChange={(e) => setDwarf(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1" htmlFor={id('qa')}>
          <span className="label-small text-muted-foreground">QA</span>
          <Input id={id('qa')} size="sm" className="w-44 font-mono" placeholder={current.qa || 'e.g. opus'} value={qa} onChange={(e) => setQa(e.target.value)} />
        </label>
        <Button type="submit" size="sm" variant="outline">
          Apply models
        </Button>
      </form>
      <form className="flex flex-wrap items-end gap-2" onSubmit={agentsChange} noValidate aria-label={`Agents of the ${tier} tasks`}>
        {(
          [
            ['dwarf', 'Dwarf agent', dwarfAgent, setDwarfAgent],
            ['qa', 'QA agent', qaAgent, setQaAgent],
          ] as const
        ).map(([role, label, value, setValue]) => (
          <label key={role} className="flex flex-col gap-1" htmlFor={id(`${role}-agent`)}>
            <span className="label-small text-muted-foreground">{label}</span>
            <NativeSelect id={id(`${role}-agent`)} size="sm" value={value} onChange={(e) => setValue(e.target.value)}>
              <NativeSelectOption value="">as it is</NativeSelectOption>
              <NativeSelectOption value="inherit">the plan's</NativeSelectOption>
              <NativeSelectOption value="none">none</NativeSelectOption>
              {names.map((name) => (
                <NativeSelectOption key={name} value={name}>
                  {name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
        ))}
        <Button type="submit" size="sm" variant="outline">
          Apply agents
        </Button>
      </form>
      <FieldError>{error}</FieldError>
      {agents.error && <Why>The agents could not be listed: {agents.error}.</Why>}
    </div>
  )
}
