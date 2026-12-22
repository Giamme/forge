// This task (E11, board 12 right): the picked task's own controls, each change asked first. Its review
// threshold (or the run's), its retry budget, the model its next full retry is pinned to, Retry now for
// a task that ended without passing, its agent per role and the skills it forces or blocks. A merged
// task has nothing left to change; a task waiting for you is answered in Needs you.
import { useState, type FormEvent } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useAsk } from '@/lib/ask'
import type { CommandRequest } from '@/lib/commands'
import {
  blocking,
  canRetry,
  countOf,
  LEVELS,
  list,
  modelLabel,
  ROLE_LABEL,
  roleAgent,
  ROLES,
  runLevel,
  skillLines,
  skillOf,
  specOf,
  taskLevel,
  useAgentList,
  useControls,
  type Level,
  type Role,
} from '@/lib/controls'
import { aboutTask } from '@/lib/extension-pieces'
import { repoOf, SkillNames, type Controls, type RunDetail, type Task } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { useRead } from '@/lib/live'
import { taskLook } from '@/lib/status'
import { usePickToDraw } from '@/workbench/context'
import { PieceKeys } from '@/workbench/Pieces'
import { usePlaced } from '@/workbench/use-pieces'
import { Bank, ControlsGate, Labelled, Note, SetField, Spec, Why } from './controls-parts'
import { PickTask } from '@/workbench/PickInPlace'

export default function TaskControlsPanel() {
  const [picked] = usePickToDraw()
  const data = useControls(picked.run)
  return (
    <div data-slot="task-controls" className="flex h-full min-h-0 flex-col overflow-auto">
      <ControlsGate data={data}>
        {(controls, run) => {
          const task = run.tasks.find((t) => t.id === picked.task)
          if (!picked.task) return <PickTask run={run} what="This task" />
          if (!task || !controls.tasks[task.id]) {
            return <Note>{picked.task} is not a task of this plan: a subtask is changed in its own plan.</Note>
          }
          return <TaskControls key={`${run.key}:${task.id}`} controls={controls} run={run} task={task} again={data.again} />
        }}
      </ControlsGate>
    </div>
  )
}

interface Props {
  controls: Controls
  run: RunDetail
  task: Task
  again: () => void
}

type Change = (request: CommandRequest, title: string, text: string, action?: string, done?: () => void) => void

function TaskControls({ controls, run, task, again }: Props) {
  const ask = useAsk()
  const change: Change = (request, title, text, action = 'Apply', done) =>
    ask({
      title,
      text,
      action,
      request,
      onDone: () => {
        done?.()
        again()
      },
    })
  const placed = usePlaced('task.actions', aboutTask(repoOf(run) ?? '', run.key, task))
  const state = taskLook(task)
  const attempts = task.attempt ? `attempt ${task.attempt}${task.attempt_cap ? ` of ${task.attempt_cap}` : ''}` : 'no attempt yet'
  const merged = task.status === 'MERGED'
  return (
    <>
      <div className="flex flex-col gap-0.5 px-3 pt-3 pb-2.5">
        <div className="flex items-center gap-2">
          <Lamp state={state.lamp} label={state.word} />
          <h3 className="m-0 min-w-0 truncate font-mono text-[18px] leading-6 font-semibold text-ink-strong">{task.id}</h3>
        </div>
        <div className="pl-[17px] mono-meta text-muted-foreground">
          {state.word} · {attempts}
        </div>
        <PieceKeys placed={placed} look="words" className="mt-1.5 flex flex-wrap pl-[17px]" />
      </div>
      {merged ? (
        <div className="border-t border-rule">
          <Note>Merged: there is nothing left to change for this task.</Note>
        </div>
      ) : (
        <div className="flex flex-col gap-3.5 border-t border-rule p-3">
          <Threshold controls={controls} run={run} task={task} change={change} />
          <Budget controls={controls} run={run} task={task} change={change} />
          <Pin controls={controls} run={run} task={task} change={change} />
          {canRetry(controls, task.id) && <RetryNow run={run} task={task} change={change} />}
          <Agents controls={controls} run={run} task={task} change={change} />
          <Skills controls={controls} run={run} task={task} change={change} />
        </div>
      )}
    </>
  )
}

interface PartProps {
  controls: Controls
  run: RunDetail
  task: Task
  change: Change
}

function Threshold({ controls, run, task, change }: PartProps) {
  const { level, own } = taskLevel(controls, task.id)
  const ofRun = runLevel(controls).level
  const pick = (next: Level | 'inherit') => {
    const request: CommandRequest = { kind: 'control.set', run: run.key, key: 'qa-threshold', value: next, task: task.id }
    if (next === 'inherit') {
      change(request, `Let ${task.id} follow the run's threshold (${ofRun})?`, `${list(blocking(ofRun))} findings will fail its reviews. Applies at its next attempt.`)
      return
    }
    change(request, `Block ${task.id}'s reviews from ${next}?`, `${list(blocking(next))} findings will fail its reviews, whatever the run sets. Applies at its next attempt.`)
  }
  return (
    <Labelled label="Reviews block from">
      <div className="flex flex-wrap items-center gap-2">
        <Bank
          label={`${task.id}: reviews block from`}
          value={own ? level : 'inherit'}
          onPick={pick}
          choices={[{ value: 'inherit', text: 'Plan', title: `The run's threshold, ${ofRun}` }, ...LEVELS.map((l) => ({ value: l, text: l }))]}
        />
        {!own && <span className="mono-meta text-muted-foreground">{ofRun} from the run</span>}
      </div>
    </Labelled>
  )
}

function Budget({ controls, run, task, change }: PartProps) {
  const own = controls.tasks[task.id]?.retry_budget ?? null
  const used = controls.tasks[task.id]?.retries_used ?? 0
  const effective = own ?? controls.run.retry_budget
  const notLive = !controls.live
  const set = (value: string, title: string, done?: () => void) =>
    change({ kind: 'control.set', run: run.key, key: 'retry-budget', value, task: task.id }, title, 'Applies at the next retry decision.', 'Apply', done)
  return (
    <div className="flex flex-col gap-1">
      <SetField
        id={`ctl-${run.key}-${task.id}-budget`}
        label="Retry budget"
        width="w-12"
        value={own === null ? '' : String(own)}
        placeholder={controls.run.retry_budget === null ? '—' : String(controls.run.retry_budget)}
        disabled={notLive}
        title={notLive ? 'Only while the run is live' : undefined}
        check={countOf}
        onSet={(n, done) => set(n, `Give ${task.id} ${n} ${n === '1' ? 'retry' : 'retries'}?`, done)}
        extra={
          own !== null && !notLive ? (
            <Button size="sm" variant="ghost" title="Drop this task's own budget and use the run's" onClick={() => set('inherit', `Let ${task.id} use the run's retry budget?`)}>
              Inherit
            </Button>
          ) : null
        }
      />
      <span className="mono-meta text-muted-foreground">
        used {used}
        {effective === null ? '' : ` of ${effective}`}
        {own === null ? (effective === null ? '' : ', from the run') : ''}
      </span>
      {notLive && <Why>The retry budget changes only while the run is live.</Why>}
    </div>
  )
}

function Pin({ controls, run, task, change }: PartProps) {
  const info = controls.tasks[task.id]
  const field = `ctl-${run.key}-${task.id}-pin`
  const [text, setText] = useKept(field, '')
  const [error, setError] = useState<string | null>(null)
  if (info?.pin) {
    return (
      <Labelled label="Model for the next full retry">
        <div className="flex flex-wrap items-center gap-2">
          <Spec spec={info.pin} />
          <span className="mono-meta text-muted-foreground">{modelLabel(controls, info.pin) ?? ''}</span>
          <span className="flex-1" />
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              change({ kind: 'control.unpin', run: run.key, task: task.id }, `Remove the pin on ${task.id}?`, 'Its next retry goes back to the escalation policy.', 'Unpin')
            }
          >
            Unpin
          </Button>
        </div>
      </Labelled>
    )
  }
  const typed = text.trim()
  const label = typed && specOf(typed).ok ? modelLabel(controls, typed) : null
  const pin = (event: FormEvent) => {
    event.preventDefault()
    const spec = specOf(text)
    if (!spec.ok) return setError(spec.error)
    setError(null)
    const what = modelLabel(controls, spec.value)
    change(
      { kind: 'control.pin', run: run.key, task: task.id, spec: spec.value },
      `Pin ${task.id}'s next full retry to ${spec.value}?`,
      `${what ? `${spec.value} runs ${what}. ` : ''}Applies at the next full retry, not a resume of its review alone.`,
      'Pin',
      () => setText(''),
    )
  }
  return (
    <form className="flex flex-col gap-1" onSubmit={pin} noValidate>
      <Labelled label="Model for the next full retry" htmlFor={field}>
        <div className="flex gap-1.5">
          <Input
            id={field}
            size="sm"
            className="min-w-0 flex-1 font-mono"
            placeholder={info?.escalation_next ?? 'e.g. sol:xhigh'}
            value={text}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={error ? true : undefined}
            onChange={(event) => {
              setText(event.target.value)
              setError(null)
            }}
          />
          <Button type="submit" size="sm" variant="outline" disabled={!typed}>
            Pin
          </Button>
        </div>
      </Labelled>
      <FieldError>{error}</FieldError>
      <span className="mono-meta text-muted-foreground">
        {typed
          ? label
            ? `runs ${label}`
            : "forge's registry does not know this alias"
          : info?.escalation_next
            ? `next by the policy: ${info.escalation_next}`
            : 'the escalation policy chooses it'}
      </span>
    </form>
  )
}

function RetryNow({ run, task, change }: Omit<PartProps, 'controls'>) {
  const field = `ctl-${run.key}-${task.id}-retry`
  const [text, setText] = useKept(field, '')
  const [error, setError] = useState<string | null>(null)
  const retry = (event: FormEvent) => {
    event.preventDefault()
    const typed = text.trim()
    const spec = typed ? specOf(typed) : null
    if (spec && !spec.ok) return setError(spec.error)
    setError(null)
    const dwarf = spec?.ok ? spec.value : undefined
    change(
      { kind: 'control.retry', run: run.key, task: task.id, ...(dwarf ? { dwarf } : {}) },
      dwarf ? `Retry ${task.id} now on ${dwarf}?` : `Retry ${task.id} now?`,
      `It is queued into the live run: the scheduler starts it, or says why not, at its next pass.${dwarf ? '' : " The escalation policy chooses its model."}`,
      'Retry',
      () => setText(''),
    )
  }
  return (
    <form className="flex flex-col gap-1" onSubmit={retry} noValidate>
      <Labelled label="Retry now" htmlFor={field}>
        <div className="flex gap-1.5">
          <Input
            id={field}
            size="sm"
            className="min-w-0 flex-1 font-mono"
            placeholder="the policy's model"
            value={text}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={error ? true : undefined}
            onChange={(event) => {
              setText(event.target.value)
              setError(null)
            }}
          />
          <Button type="submit" size="sm">
            Retry now
          </Button>
        </div>
      </Labelled>
      <FieldError>{error}</FieldError>
    </form>
  )
}

function Agents({ controls, run, task, change }: PartProps) {
  const listing = useAgentList(run.key)
  const agents = listing.value?.agents ?? []
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap gap-3">
        {ROLES.map((role) => (
          <AgentPicker key={role} controls={controls} run={run} task={task} role={role} agents={agents} change={change} />
        ))}
      </div>
      {listing.error && <Why>The agents could not be listed: {listing.error}.</Why>}
    </div>
  )
}

function AgentPicker({
  controls,
  run,
  task,
  role,
  agents,
  change,
}: PartProps & { role: Role; agents: { name: string; roles?: string[]; error?: string | null; check?: { errors: string[] } }[] }) {
  const state = roleAgent(controls, task.id, role)
  const value = state.own ? (state.agent ?? 'none') : 'inherit'
  const offered = agents.filter((a) => !a.roles?.length || a.roles.includes(role))
  const field = `ctl-${run.key}-${task.id}-agent-${role}`
  const pick = (next: string) => {
    if (next === value) return
    const who = `${task.id}'s ${ROLE_LABEL[role]}`
    const title =
      next === 'inherit'
        ? `Give ${who} the plan's agent (${state.plan ?? 'none'})?`
        : next === 'none'
          ? `Run ${who} without an agent?`
          : `Run ${who} with agent ${next}?`
    change({ kind: 'control.agent', run: run.key, task: task.id, agent: next, role }, title, 'Applies at its next attempt.')
  }
  return (
    <Labelled label={role === 'dwarf' ? 'Dwarf agent' : 'QA agent'} htmlFor={field}>
      <NativeSelect id={field} size="sm" value={value} onChange={(event) => pick(event.target.value)}>
        <NativeSelectOption value="inherit">the plan's ({state.plan ?? 'none'})</NativeSelectOption>
        <NativeSelectOption value="none">none</NativeSelectOption>
        {value !== 'inherit' && value !== 'none' && !offered.some((a) => a.name === value) && (
          <NativeSelectOption value={value}>{value} (kept in the plan)</NativeSelectOption>
        )}
        {offered.map((a) => {
          const errors = a.error ? [a.error] : (a.check?.errors ?? [])
          return (
            <NativeSelectOption key={a.name} value={a.name} disabled={errors.length > 0} title={errors[0]}>
              {a.name}
              {errors.length ? ' (has errors)' : ''}
            </NativeSelectOption>
          )
        })}
      </NativeSelect>
    </Labelled>
  )
}

const ROLE_CHOICES: { value: '' | Role; text: string }[] = [
  { value: '', text: 'both' },
  { value: 'dwarf', text: 'the dwarf' },
  { value: 'qa', text: 'the QA' },
]

function Skills({ controls, run, task, change }: PartProps) {
  const lines = skillLines(controls, task.id)
  const field = `ctl-${run.key}-${task.id}-skill`
  const [adding, setAdding] = useKept(`${field}:open`, false)
  const [name, setName] = useKept(field, '')
  const [role, setRole] = useKept<'' | Role>(`${field}:role`, '')
  const [error, setError] = useState<string | null>(null)
  const [catalogue] = useRead(adding ? '/api/skills' : null, SkillNames)
  const send = (what: 'force' | 'block') => {
    const skill = skillOf(name)
    if (!skill.ok) return setError(skill.error)
    setError(null)
    const who = role ? `${task.id}'s ${ROLE_LABEL[role]}` : task.id
    change(
      { kind: 'control.skills', run: run.key, task: task.id, [what]: [skill.value], ...(role ? { role } : {}) },
      what === 'force' ? `Load ${skill.value} for ${who}?` : `Keep ${skill.value} away from ${who}?`,
      what === 'force'
        ? "Its next attempt loads the skill with its agent's. A block beats a force."
        : 'Its next attempt does not load it, even where its harness would on its own.',
      what === 'force' ? 'Force' : 'Block',
      () => {
        setName('')
        setAdding(false)
      },
    )
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    send('force')
  }
  return (
    <div className="flex flex-col gap-1.5">
      <span className="label-small text-muted-foreground">Skills for this task</span>
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label={`Skills for ${task.id}`}>
        {lines.map((line) => (
          <li
            key={line.text}
            className={`inline-flex items-center gap-1 rounded-small border border-rule-2 bg-module-2 py-px pr-0.5 pl-1.5 font-mono text-[12px] ${line.sign === '+' ? 'text-add-ink' : 'text-del-ink'}`}
          >
            <span>
              {line.sign === '+' ? '+' : '−'} {line.name}
            </span>
            {line.role && <span className="text-muted-foreground">{ROLE_LABEL[line.role]}</span>}
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`Drop ${line.text}`}
              title={`Drop this line: ${line.text}`}
              onClick={() =>
                change(
                  { kind: 'control.skills', run: run.key, task: task.id, drop: [line.name], ...(line.role ? { role: line.role } : {}) },
                  `Drop the line ${line.text} from ${task.id}?`,
                  "Its next attempt loads its agent's skills as they are, for this one.",
                  'Drop',
                )
              }
            >
              ×
            </Button>
          </li>
        ))}
        {!adding && (
          <li>
            <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
              + Skill
            </Button>
          </li>
        )}
      </ul>
      {lines.length === 0 && !adding && <Why>None: each role loads its agent's skills as they are.</Why>}
      {adding && (
        <form className="flex flex-wrap items-end gap-1.5" onSubmit={submit} noValidate aria-label={`A skill for ${task.id}`}>
          <Labelled label="Skill" htmlFor={field}>
            <Input
              id={field}
              size="sm"
              className="w-40 font-mono"
              placeholder="e.g. pdf"
              list={`${field}-names`}
              value={name}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={error ? true : undefined}
              onChange={(event) => {
                setName(event.target.value)
                setError(null)
              }}
            />
          </Labelled>
          <datalist id={`${field}-names`}>
            {[...new Set((catalogue.value?.skills ?? []).map((s) => s.name))].sort().map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <Labelled label="For" htmlFor={`${field}-role`}>
            <NativeSelect id={`${field}-role`} size="sm" value={role} onChange={(event) => setRole(event.target.value as '' | Role)}>
              {ROLE_CHOICES.map((c) => (
                <NativeSelectOption key={c.value} value={c.value}>
                  {c.text}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Labelled>
          <Button type="submit" size="sm" disabled={!name.trim()}>
            Force
          </Button>
          <Button size="sm" variant="outline" disabled={!name.trim()} onClick={() => send('block')}>
            Block
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
            Cancel
          </Button>
        </form>
      )}
      <FieldError>{error}</FieldError>
    </div>
  )
}
