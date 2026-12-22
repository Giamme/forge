// Agent editor (H4, #343, board 17 centre): the agent picked in Agents, or a new one. Its name, what it
// is for, which skills it loads and how (only its own, or its own and the harness's; and on a harness
// that cannot hide its own skills, refuse or run with both), the roles it works as, the instructions put
// at the top of each attempt, and where it is kept. Save replaces the agent with exactly these fields
// (`forge agents create NAME --force`, as forge-ui saves one); Delete removes it. Each asks first.
import { useMemo, type FormEvent } from 'react'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { agentKey, useAgents, useAgentsProject, useAgentsView, usePickedAgent, type Agent, type AgentsView, type Draft } from '@/lib/agents'
import { useAsk } from '@/lib/ask'
import type { AgentFields } from '@/lib/commands'
import { useKept } from '@/lib/kept'
import { useProjects } from '@/lib/projects'
import { useCatalogue } from '@/lib/skills'
import { cn } from '@/lib/utils'
import { Choices, Say } from './library-parts'

export default function AgentEditorPanel() {
  const { view, failure } = useAgentsView()
  const [project] = useAgentsProject()
  const [listing, again] = useAgents(project, 0)
  const [picked, setPicked] = usePickedAgent()
  const [catalogue] = useCatalogue(0)
  const [projects] = useProjects()

  if (failure) return <Say alert>{`forge-ui's agents helpers did not load: ${failure}.`}</Say>
  if (!picked) return <Say>Pick an agent in Agents, or make a new one: it opens here.</Say>
  if (!view || !listing.value) return <Say busy={listing.loading}>Reading the agents.</Say>
  const agent = picked === '+' ? null : (listing.value.agents.find((a) => agentKey(a) === picked) ?? null)
  if (picked !== '+' && !agent) return <Say>{`No agent ${picked.replace(/^(user|repo):/, '')} here now: it may have been removed.`}</Say>
  if (agent?.error) return <Say alert>{`forge could not read ${agent.name}: ${agent.error}`}</Say>
  const repoName = (projects.value?.projects ?? []).find((p) => p.id === project)?.name ?? null
  return (
    <Editor
      key={picked}
      item={`${project}:${picked}`}
      agent={agent}
      view={view}
      project={project}
      repoName={repoName}
      catalogue={catalogue.value ?? null}
      onSaved={(key) => {
        again()
        setPicked(key)
      }}
      onRemoved={() => {
        again()
        setPicked('')
      }}
    />
  )
}

function Field({ label, htmlFor, error, children }: { label: string; htmlFor?: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="label-small text-muted-foreground">
          {label}
        </label>
      ) : (
        <span className="label-small text-muted-foreground">{label}</span>
      )}
      {children}
      {error && (
        <span role="alert" className="mono-meta text-alert-ink">
          {error}
        </span>
      )}
    </div>
  )
}

// What the user changed of an agent. Saved, it shows until forge has read the agent again.
interface Changed {
  draft: Draft
  of: Agent | null
  saved?: true
}

function Editor({
  item,
  agent,
  view,
  project,
  repoName,
  catalogue,
  onSaved,
  onRemoved,
}: {
  item: string
  agent: Agent | null
  view: AgentsView
  project: string
  repoName: string | null
  catalogue: unknown
  onSaved: (key: string) => void
  onRemoved: () => void
}) {
  const ask = useAsk()
  const [changed, setChanged] = useKept<Changed | null>(`agent:${item}`, null)
  const [adding, setAdding] = useKept(`agent:${item}:skill`, '')
  const kept = useMemo(() => view.draftOf(agent), [view, agent])
  const own = changed?.saved && changed.of !== agent ? null : changed
  const draft = own?.draft ?? kept
  const set = (change: Partial<Draft>) => setChanged({ draft: { ...draft, ...change }, of: agent })
  const check = view.validate(draft, project || null)
  const offered = useMemo(() => (adding.trim() ? view.pickable(catalogue, { text: adding }, draft.skills).slice(0, 8) : []), [view, catalogue, adding, draft.skills])
  const bothRoles = draft.roles.length === 0 || draft.roles.length === 2
  const hasRole = (role: 'dwarf' | 'qa') => bothRoles || draft.roles.includes(role)
  const toggleRole = (role: 'dwarf' | 'qa', on: boolean) => {
    const now = (['dwarf', 'qa'] as const).filter((r) => (r === role ? on : hasRole(r)))
    set({ roles: now.length === 2 ? [] : now })
  }
  const line = `forge agents create ${draft.name || 'NAME'} --level ${draft.level}${draft.editing ? ' --force' : ''} …`

  const fields = (): AgentFields => ({
    ...(project ? { project } : {}),
    name: draft.name,
    level: draft.level,
    description: draft.description.trim(),
    skills: [...new Set(draft.skills)],
    mode: draft.mode,
    fallback: draft.fallback,
    roles: draft.roles,
    instructions: draft.instructions,
  })

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!check.ok) return
    ask({
      title: draft.editing ? `Save ${draft.name}?` : `Make the agent ${draft.name}?`,
      text: draft.editing
        ? 'forge replaces the agent with exactly these fields, and checks its skills against the catalogue.'
        : `forge keeps it ${draft.level === 'repo' ? `in ${repoName ?? 'the repository'}'s .forge/agents` : 'for you, for every repository'}, and checks its skills against the catalogue.`,
      action: draft.editing ? 'Save' : 'Make it',
      request: { kind: draft.editing ? 'agents.edit' : 'agents.create', ...fields() },
      closeOnDone: true,
      onDone: () => {
        setChanged(agent ? { draft, of: agent, saved: true } : null)
        onSaved(agentKey(draft))
      },
    })
  }

  const remove = () =>
    ask({
      title: `Delete the agent ${draft.name}?`,
      text: 'A run that already took it keeps its own copy; new tasks can no longer pick it.',
      action: 'Delete',
      destructive: true,
      request: { kind: 'agents.remove', ...(project ? { project } : {}), name: draft.name, level: draft.level },
      closeOnDone: true,
      onDone: () => {
        setChanged(null)
        onRemoved()
      },
    })

  return (
    <form data-slot="agent-editor" onSubmit={save} className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-auto p-3.5">
        <div className="flex flex-wrap gap-3">
          <div className="min-w-40 flex-[1_1_160px]">
            <Field label="Name" htmlFor="agent-name" error={draft.name ? check.errors.name : undefined}>
              <Input id="agent-name" value={draft.name} disabled={draft.editing} onChange={(e) => set({ name: e.target.value })} className="font-mono" autoFocus={!draft.editing} />
            </Field>
          </div>
          <div className="min-w-60 flex-[3_1_300px]">
            <Field label="Description" htmlFor="agent-description" error={check.errors.description}>
              <Input id="agent-description" value={draft.description} maxLength={300} onChange={(e) => set({ description: e.target.value })} />
            </Field>
          </div>
        </div>
        <Field label="Skills it loads">
          <span className="flex flex-wrap items-center gap-2.5">
            <Choices
              label="Skills it loads"
              value={draft.mode}
              options={[
                { value: 'isolated', label: 'Only its own' },
                { value: 'additive', label: "Its own and the harness's" },
              ]}
              onChange={(mode) => set({ mode })}
            />
            <span className="mono-meta text-muted-foreground">{draft.mode}</span>
          </span>
        </Field>
        {draft.mode === 'isolated' && (
          <Field label="On a harness that cannot hide its own skills">
            <Choices
              label="On a harness that cannot hide its own skills"
              value={draft.fallback}
              options={[
                { value: 'refuse', label: 'Refuse the task' },
                { value: 'additive', label: 'Run with both' },
              ]}
              onChange={(fallback) => set({ fallback })}
            />
          </Field>
        )}
        <Field label="Works as">
          <span className="flex flex-wrap items-center gap-4">
            {(
              [
                ['dwarf', 'Implementer'],
                ['qa', 'Reviewer'],
              ] as const
            ).map(([role, label]) => (
              <label key={role} className="flex items-center gap-1.5 text-body text-ink">
                <input type="checkbox" checked={hasRole(role)} onChange={(e) => toggleRole(role, e.target.checked)} className="accent-[var(--fd-route)]" />
                {label}
              </label>
            ))}
          </span>
        </Field>
        <Field label="Skills" htmlFor="agent-skill" error={check.errors.skills}>
          <span className="flex flex-wrap items-center gap-1.5">
            {draft.skills.map((ref) => {
              const known = !catalogue || view.resolve(ref, catalogue) !== null
              return (
                <span
                  key={ref}
                  title={known ? undefined : 'not in the catalogue: rescan on the Skills screen, or remove it'}
                  className={cn('inline-flex h-6 items-center gap-1 rounded-small border px-1.5 font-mono text-[12px]', known ? 'border-rule-2 text-ink' : 'border-warn-rule text-warn-ink')}
                >
                  {ref}
                  <button type="button" aria-label={`Remove ${ref}`} onClick={() => set({ skills: draft.skills.filter((s) => s !== ref) })} className="inline-flex size-4 items-center justify-center">
                    <Icon name="close" size={10} />
                  </button>
                </span>
              )
            })}
            <Input id="agent-skill" size="sm" placeholder="Add from the catalogue" value={adding} onChange={(e) => setAdding(e.target.value)} className="min-w-44 flex-1" />
          </span>
          {offered.length > 0 && (
            <ul aria-label="Skills to add" className="m-0 flex list-none flex-col rounded-md border border-rule p-0">
              {offered.map((entry) => {
                const ref = view.skillRef(entry, catalogue)
                return (
                  <li key={entry.id ?? entry.name}>
                    <button
                      type="button"
                      onClick={() => {
                        set({ skills: [...draft.skills, ref] })
                        setAdding('')
                      }}
                      className="flex w-full items-baseline gap-2 border-b border-rule px-2 py-1 text-left last:border-b-0 hover:bg-module-2"
                    >
                      <span className="font-mono text-[12px] text-ink-strong">{ref}</span>
                      <span className="truncate mono-meta text-muted-foreground">{entry.description ?? ''}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </Field>
        <Field label="Instructions, put at the top of each attempt" htmlFor="agent-instructions" error={check.errors.instructions}>
          <textarea
            id="agent-instructions"
            rows={5}
            value={draft.instructions}
            onChange={(e) => set({ instructions: e.target.value })}
            className="min-h-24 resize-y rounded-md border border-rule-2 bg-field px-2.5 py-2 text-body leading-[1.45] text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </Field>
        <Field label="Kept" error={check.errors.level}>
          {draft.editing ? (
            <span className="text-body text-ink">{draft.level === 'repo' ? `In ${repoName ?? 'the repository'}` : 'For me, in every repository'}</span>
          ) : (
            <Choices
              label="Kept"
              value={draft.level}
              options={[
                { value: 'user', label: 'For me' },
                { value: 'repo', label: repoName ? `In ${repoName}` : 'In a repository' },
              ]}
              onChange={(level) => set({ level })}
            />
          )}
        </Field>
      </div>
      <div className="flex flex-none flex-wrap items-center gap-x-2.5 gap-y-1.5 border-t border-rule px-3 py-2.5">
        <Button type="submit" size="sm" disabled={!check.ok}>
          Save
        </Button>
        {draft.editing && (
          <Button type="button" size="sm" variant="outline" onClick={remove}>
            Delete
          </Button>
        )}
        {own && !own.saved && (
          <Button type="button" size="sm" variant="ghost" onClick={() => setChanged(null)}>
            Discard changes
          </Button>
        )}
        <span className="flex-1" />
        <span className="truncate mono-meta text-muted-foreground" title="The dialog shows the whole command before it runs">
          {line}
        </span>
      </div>
    </form>
  )
}
