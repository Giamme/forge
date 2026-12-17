// Agents (H4, #343, board 17 left): your agents, and a repository's own (its .forge/agents, which win
// over yours of the same name there), each with its mode, roles and skills. Picking one opens it in the
// editor; New agent starts an empty one.
import { useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { agentKey, useAgents, useAgentsProject, useAgentsView, usePickedAgent, type Agent, type AgentsView } from '@/lib/agents'
import { useProjects } from '@/lib/projects'
import { cn } from '@/lib/utils'
import { useCommands } from '@/workbench/context'
import { Bar, Say } from './library-parts'

export default function AgentsPanel() {
  const { view, failure } = useAgentsView()
  const [project, setProject] = useAgentsProject()
  const [version, setVersion] = useState(0)
  const [listing] = useAgents(project, version)
  const [projects] = useProjects()
  const [picked, setPicked] = usePickedAgent()
  const commands = useCommands()
  const pick = (key: string) => {
    setPicked(key)
    commands.openPanel('agent-editor')
  }

  if (failure) return <Say alert>{`forge-ui's agents helpers did not load: ${failure}.`}</Say>
  const choices = (projects.value?.projects ?? []).filter((p) => p.exists)
  const agents = listing.value?.agents ?? []
  const yours = agents.filter((a) => a.level !== 'repo')
  const repos = agents.filter((a) => a.level === 'repo')
  const hidden = listing.value?.shadowed ?? []
  const repoName = choices.find((p) => p.id === project)?.name ?? 'This repository'

  return (
    <div data-slot="agents" className="flex h-full min-h-0 flex-col">
      <Bar>
        <label className="flex min-w-0 flex-1 items-center gap-1.5">
          <span className="label-small text-[11px] text-muted-foreground">Repository</span>
          <NativeSelect size="sm" value={project} onChange={(e) => setProject(e.target.value)} className="min-w-0 flex-1">
            <NativeSelectOption value="">none: your agents only</NativeSelectOption>
            {choices.map((p) => (
              <NativeSelectOption key={p.id} value={p.id}>
                {p.name}
              </NativeSelectOption>
            ))}
            {project && !choices.some((p) => p.id === project) && <NativeSelectOption value={project}>{project}</NativeSelectOption>}
          </NativeSelect>
        </label>
        <Tip label="Read the agents again">
          <Button variant="ghost" size="icon-sm" aria-label="Read the agents again" onClick={() => setVersion((n) => n + 1)}>
            <Icon name="refresh" size={14} />
          </Button>
        </Tip>
      </Bar>
      <div className="min-h-0 flex-1 overflow-auto">
        {!view || !listing.value ? (
          <Say busy={listing.loading} alert={!!listing.error}>
            {listing.error ? `forge could not read the agents: ${listing.error}.` : 'Reading the agents.'}
          </Say>
        ) : (
          <>
            <Group title="Yours" agents={yours} view={view} picked={picked} onPick={pick} empty="No agents of yours yet." />
            {project && <Group title={`${repoName} · .forge/agents`} agents={repos} view={view} picked={picked} onPick={pick} empty="None in this repository." />}
            {hidden.length > 0 && <Group title="Hidden here by the repository's" agents={hidden} view={view} picked={picked} onPick={pick} muted />}
          </>
        )}
      </div>
      <div className="flex border-t border-rule px-3 py-2.5">
        <Button size="sm" variant="outline" onClick={() => pick('+')}>
          <Icon name="plus" size={13} />
          New agent
        </Button>
      </div>
    </div>
  )
}

function meta(agent: Agent, view: AgentsView): string {
  if (agent.error) return 'unreadable'
  const skills = agent.skills?.length ?? 0
  const roles = agent.roles?.length === 1 ? view.rolesText(agent.roles) : 'both roles'
  return `${agent.mode ?? 'isolated'} · ${roles} · ${skills} ${skills === 1 ? 'skill' : 'skills'}`
}

function Group({
  title,
  agents,
  view,
  picked,
  onPick,
  empty,
  muted,
}: {
  title: string
  agents: Agent[]
  view: AgentsView
  picked: string
  onPick: (key: string) => void
  empty?: string
  muted?: boolean
}) {
  return (
    <section aria-label={title}>
      <h3 className="m-0 px-3 pt-2.5 pb-1 label-small text-[11px] text-muted-foreground">{title}</h3>
      {agents.length === 0 && empty && <p className="m-0 px-3 pb-2 mono-meta text-muted-foreground">{empty}</p>}
      <ul className="m-0 list-none p-0">
        {agents.map((agent) => {
          const key = agentKey(agent)
          const check = view.checkOf(agent)
          const current = key === picked && !muted
          return (
            <li key={`${key}:${agent.path ?? ''}`}>
              <button
                type="button"
                aria-current={current || undefined}
                onClick={() => !muted && onPick(key)}
                disabled={muted}
                className={cn(
                  'flex w-full flex-col gap-0.5 border-b border-rule px-3 py-2 text-left',
                  current && 'bg-module-2 shadow-[inset_2px_0_0_var(--fd-route)]',
                  muted && 'opacity-60',
                )}
              >
                <span className="flex items-center gap-2">
                  <span className="font-semibold text-ink-strong">{agent.name}</span>
                  {check.tone !== 'none' && check.tone !== 'ok' && (
                    <span title={check.lines.join('\n')} className="inline-flex items-center gap-1">
                      <Lamp state={check.tone === 'bad' ? 'red' : 'amber'} decorative />
                      <span className="mono-meta text-muted-foreground">{check.text}</span>
                    </span>
                  )}
                </span>
                <span className="mono-meta text-muted-foreground">{meta(agent, view)}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
