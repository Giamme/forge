// TierEditor changes the models and agents of a plan's tasks of one difficulty that have not started: in a
// run's Controls, and in Plan settings for a plan that waits for approval. The models stand as they are now, each to be
// changed, taken out or joined by another. Each change is a `forge control` command the dialog shows before it runs.
import { useMemo, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import type { CommandRequest } from '@/lib/commands'
import { agentNameOf, modelLabel, ROLES } from '@/lib/controls'
import type { AgentList, Controls, RunDetail } from '@/lib/forge'
import type { Live } from '@/lib/forgedata'
import { useKept } from '@/lib/kept'
import { useModels } from '@/lib/model-scan'
import { choicesOf } from '@/lib/profile-draft'
import { Why } from './controls-parts'
import { ModelsHere } from './model-picker'

type Change = (request: CommandRequest, title: string, text: string, action?: string, done?: () => void) => void
type Models = Record<(typeof ROLES)[number], string[]>

const WHO = { dwarf: 'Dwarf', qa: 'Reviewer' } as const

function tasksOf(tier: string, pending: number): string {
  return `the ${pending === 1 ? '' : `${pending} `}${tier} ${pending === 1 ? 'task that has' : 'tasks that have'} not started`
}

// runs says what each spec runs, for the dialog: "opus:high runs claude-opus-5-5 on claude."
function runs(controls: Controls, specs: string[]): string {
  return [...new Set(specs)].map((spec) => `${spec} runs ${modelLabel(controls, spec) ?? 'a model forge does not know'}.`).join(' ')
}

export function TierEditor({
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
  current: Models
}) {
  const id = (name: string) => `tier-${run.key}-${tier}-${name}`
  const { scan, error: unread } = useModels()
  const choices = useMemo(() => choicesOf(scan), [scan])
  // null: as it is now.
  const [dwarf, setDwarf] = useKept<string[] | null>(id('dwarf'), null)
  const [qa, setQa] = useKept<string[] | null>(id('qa'), null)
  const [dwarfAgent, setDwarfAgent] = useKept(id('dwarf-agent'), '')
  const [qaAgent, setQaAgent] = useKept(id('qa-agent'), '')
  const [error, setError] = useState<string | null>(null)

  const next: Models = { dwarf: dwarf ?? current.dwarf, qa: qa ?? current.qa }
  const other = ROLES.filter((role) => next[role].join() !== current[role].join())
  const without = ROLES.find((role) => !next[role].length)
  const putBack = () => {
    setDwarf(null)
    setQa(null)
  }
  const models = (event: FormEvent) => {
    event.preventDefault()
    if (!other.length || without) return
    const picked = other.map((role) => next[role].join(','))
    const several = other.some((role) => next[role].length > 1)
    change(
      { kind: 'control.models', run: run.key, tier, ...Object.fromEntries(other.map((role, i) => [role, picked[i]])) },
      `Use ${other.map((role, i) => `${picked[i]} as the ${WHO[role].toLowerCase()}`).join(' and ')} for ${tasksOf(tier, pending)}?`,
      `${runs(controls, other.flatMap((role) => next[role]))} A task takes its models when it starts, and keeps them.${several ? ' Several take turns, task by task.' : ''}`,
      'Use',
      putBack,
    )
  }
  const agentsChange = (event: FormEvent) => {
    event.preventDefault()
    for (const name of [dwarfAgent, qaAgent]) {
      if (name && !agentNameOf(name).ok) return setError(`${name} is not an agent name.`)
    }
    setError(null)
    const words = (name: string) => (name === 'inherit' ? "the plan's agent" : name === 'none' ? 'no agent' : `agent ${name}`)
    const roles = [dwarfAgent ? `${words(dwarfAgent)} for the dwarf` : null, qaAgent ? `${words(qaAgent)} for the reviewer` : null].filter(Boolean).join(' and ')
    change(
      { kind: 'control.agents', run: run.key, tier, ...(dwarfAgent ? { dwarf: dwarfAgent } : {}), ...(qaAgent ? { qa: qaAgent } : {}) },
      `Use ${roles} in ${tasksOf(tier, pending)}?`,
      'A task takes its agents when it starts, and keeps them.',
      'Use',
      () => {
        setDwarfAgent('')
        setQaAgent('')
      },
    )
  }
  const names = (agents.value?.agents ?? []).filter((a) => !a.error && !(a.check?.errors.length ?? 0)).map((a) => a.name)
  const word = 'w-[62px] flex-none text-[12.5px] text-muted-foreground'
  return (
    <div className="flex flex-col gap-3 py-1">
      <form className="flex flex-col items-start gap-2" onSubmit={models} noValidate aria-label={`Models of the ${tier} tasks`}>
        {(
          [
            ['dwarf', setDwarf],
            ['qa', setQa],
          ] as const
        ).map(([role, set]) => (
          <div key={role} className="flex min-w-0 items-start gap-2">
            <span className={`${word} leading-7`}>{WHO[role]}</span>
            <ModelsHere label={`the ${WHO[role].toLowerCase()} of the ${tier} tasks`} specs={next[role]} scan={scan} choices={choices} onChange={set} />
          </div>
        ))}
        {other.length > 0 && (
          <div className="flex items-center gap-1.5">
            <Button type="submit" size="sm" disabled={!!without}>
              Use {other.length > 1 || next[other[0]].length > 1 ? 'these models' : 'this model'}
            </Button>
            <Button size="sm" variant="ghost" onClick={putBack}>
              Put back
            </Button>
            {without && <span className="text-[12.5px] text-muted-foreground">Pick a {without === 'dwarf' ? 'dwarf' : 'reviewer'} first.</span>}
          </div>
        )}
        {unread && <Why>The models of this machine could not be read: {unread}.</Why>}
      </form>
      <form className="flex flex-col items-start gap-2" onSubmit={agentsChange} noValidate aria-label={`Agents of the ${tier} tasks`}>
        {(
          [
            ['dwarf', "Dwarf's agent", dwarfAgent, setDwarfAgent],
            ['qa', "Reviewer's agent", qaAgent, setQaAgent],
          ] as const
        ).map(([role, label, value, setValue]) => (
          <label key={role} className="flex items-center gap-2" htmlFor={id(`${role}-agent`)}>
            <span className="w-[104px] flex-none text-[12.5px] text-muted-foreground">{label}</span>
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
        {(dwarfAgent || qaAgent) && (
          <Button type="submit" size="sm">
            Use {dwarfAgent && qaAgent ? 'these agents' : 'this agent'}
          </Button>
        )}
      </form>
      <FieldError>{error}</FieldError>
      {agents.error && <Why>The agents could not be listed: {agents.error}.</Why>}
    </div>
  )
}
