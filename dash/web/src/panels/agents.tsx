// Agents (H4, #343, board 17 left): your agents, and a repository's own (its .forge/agents, which win
// over yours of the same name there), each with what it is for, the roles it works as, its skills and how
// many of them each harness here loads. Picking one shows it in the Agent pane; a double click, or Edit there,
// opens it in the editor, and New agent starts an empty one.
import { Fragment, type CSSProperties } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { agentKey, agentShown, harnessLines, useAgents, useAgentsProject, useAgentsVersion, useAgentsView, usePickedAgent, whyUnread, worksAs, type Agent, type AgentsView } from '@/lib/agents'
import { useProjects } from '@/lib/projects'
import { harnessesHere } from '@/lib/skill-groups'
import { useCatalogue, useSkillsVersion, useSkillsView, type Catalogue } from '@/lib/skills'
import { cn } from '@/lib/utils'
import { useCommands } from '@/workbench/context'
import { useAddressPick } from '@/workbench/library-picks'
import { Bar, Say } from './library-parts'

export default function AgentsPanel() {
  const { view, failure } = useAgentsView()
  const skills = useSkillsView()
  const [project, setProject] = useAgentsProject()
  const [version, changed] = useAgentsVersion()
  const [listing] = useAgents(project, version)
  const [skillsVersion] = useSkillsVersion()
  const [catalogue] = useCatalogue(skillsVersion, project)
  const [projects] = useProjects()
  const [picked, setPicked] = usePickedAgent()
  useAddressPick('agent', setPicked)
  const commands = useCommands()
  const edit = (key: string) => {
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
  const shown = agentShown(picked, agents)
  const here = skills.view && catalogue.value ? harnessesHere(catalogue.value, skills.view) : []
  const common = {
    view: view as AgentsView,
    catalogue: catalogue.value ?? null,
    harnesses: here,
    current: shown && shown !== 'new' ? agentKey(shown) : null,
    onPick: setPicked,
    onEdit: edit,
  }

  return (
    <div data-slot="agents" className="@container flex h-full min-h-0 flex-col">
      <Bar>
        <label className="flex min-w-0 items-center gap-2">
          <span className="label-small text-muted-foreground">Repository</span>
          <NativeSelect size="sm" value={project} onChange={(e) => setProject(e.target.value)} className="max-w-72 min-w-0">
            <NativeSelectOption value="">none: your agents only</NativeSelectOption>
            {choices.map((p) => (
              <NativeSelectOption key={p.id} value={p.id}>
                {p.name}
              </NativeSelectOption>
            ))}
            {project && !choices.some((p) => p.id === project) && <NativeSelectOption value={project}>{project}</NativeSelectOption>}
          </NativeSelect>
        </label>
        <span className="flex-1" />
        <Tip label="Read the agents again">
          <Button variant="ghost" size="icon-sm" aria-label="Read the agents again" onClick={changed}>
            <Icon name="refresh" size={14} />
          </Button>
        </Tip>
        <Button size="sm" variant="outline" onClick={() => edit('+')}>
          <Icon name="plus" size={13} />
          New agent
        </Button>
      </Bar>
      {!view || !listing.value ? (
        <Say busy={listing.loading} alert={!!listing.error}>
          {listing.error ? `forge could not read the agents: ${listing.error}.` : 'Reading the agents.'}
        </Say>
      ) : !agents.length && !hidden.length && !project ? (
        <Empty>
          <EmptyIcon name="person" />
          <EmptyTitle>No agents yet</EmptyTitle>
          <EmptyDescription>
            An agent is a named set of skills with instructions. A run hands one to the implementer or the reviewer of a task, which then works with those skills and reads those instructions first.
          </EmptyDescription>
          <EmptyContent>
            <Button size="sm" onClick={() => edit('+')}>
              Make the first one
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto" data-scroll-key="agents" style={{ '--harnesses': here.length } as CSSProperties}>
          <Group title="Yours" agents={yours} empty="No agents of yours yet." {...common} />
          {project && <Group title={`${repoName} · .forge/agents`} agents={repos} empty="None in this repository." {...common} />}
          {hidden.length > 0 && <Group title="Hidden here by the repository's" agents={hidden} muted {...common} />}
        </div>
      )}
    </div>
  )
}

// The row is a table's from 720 px on (with a column per harness here), else a name with its lines under it.
const GRID = '@min-[720px]:grid-cols-[minmax(0,1fr)_minmax(0,170px)_repeat(var(--harnesses),108px)]'

function Group({
  title,
  agents,
  view,
  catalogue,
  harnesses,
  current,
  onPick,
  onEdit,
  empty,
  muted,
}: {
  title: string
  agents: Agent[]
  view: AgentsView
  catalogue: Catalogue | null
  harnesses: string[]
  current: string | null
  onPick: (key: string) => void
  onEdit: (key: string) => void
  empty?: string
  muted?: boolean
}) {
  return (
    <section aria-label={title}>
      <div className={cn('grid grid-cols-1 items-center gap-x-3 border-b border-rule bg-module-2 px-3 py-1.5', GRID)}>
        <h2 className="m-0 flex items-baseline gap-2 text-[12px] font-semibold text-ink-strong">
          {title}
          <span className="mono-meta text-muted-foreground">{agents.length}</span>
        </h2>
        {agents.length > 0 && (
          <span aria-hidden="true" className="hidden label-small text-muted-foreground @min-[720px]:contents">
            <span>Skills</span>
            {harnesses.map((h) => (
              <span key={h} className="font-mono text-[11px]">
                {h}
              </span>
            ))}
          </span>
        )}
      </div>
      {agents.length === 0 && empty && <p className="m-0 px-3 py-2.5 text-body text-muted-foreground">{empty}</p>}
      <ul className="m-0 list-none p-0">
        {agents.map((agent) => {
          const key = agentKey(agent)
          const check = view.checkOf(agent)
          const on = key === current && !muted
          const skills = agent.skills ?? []
          const unread = whyUnread(agent)
          return (
            <li key={`${key}:${agent.path ?? ''}`}>
              <button
                type="button"
                aria-current={on || undefined}
                onClick={() => !muted && onPick(key)}
                onDoubleClick={() => !muted && !unread && onEdit(key)}
                disabled={muted}
                className={cn(
                  'grid w-full cursor-pointer grid-cols-1 items-center gap-x-3 gap-y-1 border-b border-rule/60 px-3 py-2 text-left disabled:cursor-default',
                  GRID,
                  on ? 'bg-key-hover' : !muted && 'hover:bg-ink/[0.03]',
                  muted && 'opacity-60',
                )}
              >
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-semibold text-ink-strong">{agent.name}</span>{' '}
                    {!unread && <span className="flex-none text-[12px] text-muted-foreground">{worksAs(agent.roles)}</span>}{' '}
                    {check.tone !== 'none' && check.tone !== 'ok' && (
                      <span title={check.lines.join('\n')} className="inline-flex flex-none items-center gap-1.5">
                        <Lamp state={check.tone === 'bad' ? 'red' : 'hollow-amber'} decorative />
                        <span className={cn('text-[12px]', check.tone === 'bad' ? 'text-alert-ink' : 'text-warn-ink')}>{unread ? 'cannot be read' : check.text}</span>
                      </span>
                    )}
                  </span>{' '}
                  {(unread ?? agent.description) && <span className="truncate text-[12px] text-muted-foreground">{unread ?? agent.description}</span>}
                </span>{' '}
                <span className="truncate font-mono text-[12px] text-ink-2" title={skills.join(', ')}>
                  {skills.join(', ') || (unread ? '' : 'no skills')}
                </span>{' '}
                <span className="flex flex-wrap gap-x-3 gap-y-0.5 @min-[720px]:contents">
                  {!agent.error &&
                    harnessLines(view.draftOf(agent), harnesses, view, catalogue).map((line) => (
                      <Fragment key={line.harness}>
                        <span title={`${line.harness}: ${line.text}${line.skips.map((s) => ` Without ${s.skill}: it ${s.why}.`).join('')}`} className="inline-flex items-center gap-1.5 font-mono text-[11px] text-ink-2">
                          <Lamp state={line.tone === 'ok' ? 'green' : line.tone === 'warn' ? 'hollow-amber' : 'red'} decorative />
                          <span className="@min-[720px]:sr-only">{line.harness}</span> {line.short}
                        </span>{' '}
                      </Fragment>
                    ))}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
