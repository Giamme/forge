// TierEditor changes the models and agents of a plan's tasks of one difficulty that have not started: in a
// run's Controls, and in Plan settings for a plan that waits for approval. Each change is a `forge control`
// command the dialog shows before it runs.
import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import type { CommandRequest } from '@/lib/commands'
import { agentNameOf, modelLabel, poolOf } from '@/lib/controls'
import type { AgentList, Controls, RunDetail } from '@/lib/forge'
import type { Live } from '@/lib/forgedata'
import { useKept } from '@/lib/kept'
import { Why } from './controls-parts'

type Change = (request: CommandRequest, title: string, text: string, action?: string, done?: () => void) => void

function tasksOf(tier: string, pending: number): string {
  return `the ${pending} ${tier} ${pending === 1 ? 'task that has' : 'tasks that have'} not started`
}

// The words for what a spec runs, for the dialog.
function runs(controls: Controls, specs: string[]): string {
  return specs.map((spec) => `${spec} runs ${modelLabel(controls, spec) ?? 'a model forge does not know'}`).join('; ')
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
