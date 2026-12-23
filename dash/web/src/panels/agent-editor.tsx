// Agent editor (H4, #343, board 17 centre): the agent picked in Agents, or a new one. Its name, what it
// is for, the roles it works as, its skills (each with what it is for and the harnesses here that load it) and
// how it loads them (only its own, or its own and the harness's; and on a harness that cannot hide its own
// skills, refuse or run with both), the instructions put at the top of each attempt, and where it is kept. Save replaces the agent with exactly these fields
// (`forge agents create NAME --force`, as forge-ui saves one); Delete removes it. Each asks first.
import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Banner } from '@/components/banner'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { agentKey, deletion, follow, leftOf, useAgents, useAgentShown, useAgentsProject, useAgentsVersion, useAgentsView, useChanged, usePickedAgent, type Agent, type AgentsView, type Draft, type DraftField } from '@/lib/agents'
import { useAsk } from '@/lib/ask'
import type { AgentFields } from '@/lib/commands'
import { useKept } from '@/lib/kept'
import { useOptionKeys } from '@/lib/option-keys'
import { useProjects } from '@/lib/projects'
import { harnessesHere } from '@/lib/skill-groups'
import { useCatalogue, useSkillsVersion, useSkillsView, withoutRepo, type Catalogue } from '@/lib/skills'
import { typedName } from '@/lib/typed-name'
import { cn } from '@/lib/utils'
import { listed } from '@/lib/words'
import { useCommands } from '@/workbench/context'
import { Choices, Say } from './library-parts'

export default function AgentEditorPanel() {
  const { view, failure } = useAgentsView()
  const [project] = useAgentsProject()
  const [version, changed] = useAgentsVersion()
  const [listing] = useAgents(project, version)
  const [picked, setPicked] = usePickedAgent()
  const [shown, made] = useAgentShown(picked, listing.value)
  const [written] = useChanged(project, picked)
  const [skillsVersion] = useSkillsVersion()
  const [catalogue] = useCatalogue(skillsVersion, project)
  const skills = useSkillsView()
  const [projects] = useProjects()

  if (failure) return <Say alert>{`forge-ui's agents helpers did not load: ${failure}.`}</Say>
  if (!view || !listing.value) return <Say busy={listing.loading}>Reading the agents.</Say>
  const left = shown ? null : leftOf(written, view)
  if (!shown && !left) return <NoAgent name={picked.replace(/^(user|repo):/, '')} onNew={() => setPicked('+')} />
  const agent = shown === 'new' ? null : (shown ?? left)
  if (agent?.error) return <Say alert>{`forge cannot read the file of ${agent.name}, so there is nothing to edit here. The Agent pane says what is wrong with it.`}</Say>
  const repoName = (projects.value?.projects ?? []).find((p) => p.id === project)?.name ?? null
  const key = agent ? agentKey(agent) : '+'
  return (
    <Editor
      key={key}
      item={key}
      agent={agent}
      gone={!!left}
      view={view}
      project={project}
      repoName={repoName}
      catalogue={catalogue.value ?? null}
      here={skills.view && catalogue.value ? harnessesHere(catalogue.value, skills.view) : []}
      onSaved={(saved) => {
        made(saved)
        changed()
        setPicked(agentKey(saved))
      }}
      onRemoved={() => {
        changed()
        setPicked('')
      }}
    />
  )
}

// NoAgent is the page of an agent that is not there: the pick is an old one, or another program deleted it.
function NoAgent({ name, onNew }: { name: string; onNew: () => void }) {
  const commands = useCommands()
  return (
    <Empty>
      <EmptyIcon name="person" />
      <EmptyTitle>{`No agent ${name} here now`}</EmptyTitle>
      <EmptyDescription>It was deleted, or it belongs to a repository other than the one picked beside the list.</EmptyDescription>
      <EmptyContent>
        <Button size="sm" onClick={() => commands.openPanel('agents')}>
          All agents
        </Button>
        <Button size="sm" variant="outline" onClick={onNew}>
          New agent
        </Button>
      </EmptyContent>
    </Empty>
  )
}

function Field({ label, hint, htmlFor, error, className, children }: { label: string; hint?: string; htmlFor?: string; error?: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {htmlFor ? (
        <label htmlFor={htmlFor} className="label-small text-muted-foreground">
          {label}
        </label>
      ) : (
        <span className="label-small text-muted-foreground">{label}</span>
      )}
      {hint && <span className="-mt-1 text-[12px] text-muted-foreground">{hint}</span>}
      {children}
      {error && (
        <span role="alert" className="mono-meta text-alert-ink">
          {error}
        </span>
      )}
    </div>
  )
}

// How the fields that two programs changed are called in the sentence that says so.
const FIELD_WORDS: Record<DraftField, string> = {
  description: 'description',
  roles: 'roles',
  skills: 'skills',
  mode: 'way to load skills',
  fallback: 'way on a harness that cannot hide its skills',
  instructions: 'instructions',
}

function Editor({
  item,
  agent,
  gone,
  view,
  project,
  repoName,
  catalogue,
  here,
  onSaved,
  onRemoved,
}: {
  item: string
  agent: Agent | null
  gone: boolean // its file is not there now: agent is what it was
  view: AgentsView
  project: string
  repoName: string | null
  catalogue: Catalogue | null
  here: string[]
  onSaved: (saved: Draft) => void
  onRemoved: () => void
}) {
  const ask = useAsk()
  const [changed, setChanged] = useChanged(project, item)
  const [adding, setAdding] = useKept(`agent:${project}:${item}:skill`, '')
  const kept = useMemo(() => view.draftOf(agent), [view, agent])
  const own = changed?.saved && changed.of !== agent ? null : changed
  const { draft, over } = useMemo(() => {
    if (!own) return { draft: kept, over: [] }
    return gone ? { draft: { ...own.draft, editing: false }, over: [] } : follow(own, agent, view) // one that is gone is made anew
  }, [own, agent, gone, view, kept])
  const unsaved = own !== null && !own.saved && JSON.stringify(draft) !== JSON.stringify(kept)
  const set = (change: Partial<Draft>) => setChanged({ draft: { ...draft, ...change }, of: agent, over })
  const check = view.validate(draft, project || null)
  // The catalogue's skills to add: the ones the words match, or the first few while the field has the focus. Those that
  // only the repository has are for its own agents.
  const [choosing, setChoosing] = useState(false)
  const open = adding.trim() !== '' || choosing
  const offered = useMemo(
    () => (open && catalogue ? view.pickable(draft.level === 'repo' ? catalogue : withoutRepo(catalogue), { text: adding }, draft.skills).slice(0, 8) : []),
    [view, catalogue, adding, open, draft.level, draft.skills],
  )
  // Enter in the field adds the skill that is ready: the first that matches what is typed, or the one the arrow keys are
  // on. It never saves the agent.
  const keys = useOptionKeys({
    count: offered.length,
    first: adding.trim() !== '',
    onPick: (at) => {
      set({ skills: [...draft.skills, view.skillRef(offered[at], catalogue)] })
      setAdding('')
    },
  })
  const bothRoles = draft.roles.length === 0 || draft.roles.length === 2
  const hasRole = (role: 'dwarf' | 'qa') => bothRoles || draft.roles.includes(role)
  // One is always ticked: ticking the other makes it both, and taking the last one away leaves the other.
  const toggleRole = (role: 'dwarf' | 'qa', on: boolean) => set({ roles: on ? [] : [role === 'dwarf' ? 'qa' : 'dwarf'] })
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
        setChanged(agent && !gone ? { draft, of: agent, saved: true } : null)
        onSaved(draft)
      },
    })
  }

  const remove = () =>
    ask({
      ...deletion(draft.name, draft.level, project),
      onDone: () => {
        setChanged(null)
        onRemoved()
      },
    })

  return (
    <form data-slot="agent-editor" aria-label={draft.editing ? `Agent ${draft.name}` : 'New agent'} onSubmit={save} className="@container flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1 flex-col overflow-auto" data-scroll-key="agent-editor">
        <div className="flex w-full max-w-[980px] flex-1 flex-col gap-5 px-5 py-4">
          <div className="grid grid-cols-1 gap-x-4 gap-y-5 @min-[620px]:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <Field label="Name" htmlFor="agent-name" error={draft.name ? check.errors.name : undefined}>
              <Input id="agent-name" value={draft.name} disabled={draft.editing} onChange={(e) => set({ name: typedName(e.target, true) })} className="font-mono" placeholder="careful-reviewer" autoFocus={!draft.editing} />
            </Field>
            <Field label="Description" htmlFor="agent-description" error={check.errors.description}>
              <Input id="agent-description" value={draft.description} maxLength={300} placeholder="What it is for, in a line" onChange={(e) => set({ description: e.target.value })} />
            </Field>
            <Field label="Works as">
              <span className="flex min-h-key flex-wrap items-center gap-4">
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
            <Field label="Kept" error={check.errors.level}>
              {draft.editing ? (
                <span className="flex min-h-key items-center text-body text-ink">{draft.level === 'repo' ? `In ${repoName ?? 'the repository'}'s .forge/agents` : 'For me, in every repository'}</span>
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
          <Field label="Skills" htmlFor="agent-skill" error={check.errors.skills}>
            <div className="overflow-hidden rounded-panel border border-rule bg-module-2">
              {draft.skills.length > 0 && (
                <ul aria-label="Its skills" className="m-0 list-none p-0">
                  {draft.skills.map((ref) => {
                    const entry = catalogue?.skills.find((e) => e.id === view.resolve(ref, catalogue)?.id)
                    const known = !catalogue || view.resolve(ref, catalogue) !== null
                    return (
                      <li key={ref} className="flex items-center gap-3 border-b border-rule/60 py-1.5 pr-1.5 pl-3">
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className={cn('truncate font-mono text-[12px]', known ? 'text-ink-strong' : 'text-warn-ink')}>{ref}</span>
                          <span className="truncate text-[12px] text-muted-foreground">{known ? (entry?.description ?? '') : 'Not found here: install it, or remove it.'}</span>
                        </span>
                        <span className="hidden flex-none gap-3 @min-[620px]:flex">
                          {entry && here.map((h) => {
                            const why = entry.skipped?.[h]
                            return (
                              <span key={h} title={typeof why === 'string' ? why : `${h} loads it`} className={cn('inline-flex items-center gap-1.5 font-mono text-[11px]', typeof why === 'string' ? 'text-warn-ink' : 'text-ink-2')}>
                                <Lamp state={typeof why === 'string' ? 'hollow-amber' : 'green'} decorative />
                                {h}
                                {typeof why === 'string' && ' skips it'}
                              </span>
                            )
                          })}
                        </span>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${ref}`} onClick={() => set({ skills: draft.skills.filter((s) => s !== ref) })}>
                          <Icon name="close" size={12} />
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              )}
              <div className="relative flex items-center px-1.5 py-1.5">
                <Icon name="plus" size={13} className="pointer-events-none absolute left-3.5 text-muted-foreground" />
                <Input
                  id="agent-skill"
                  size="sm"
                  placeholder={draft.skills.length ? 'Add another skill' : 'Add a skill of the catalogue'}
                  value={adding}
                  onChange={(e) => {
                    setAdding(e.target.value)
                    keys.again()
                  }}
                  onFocus={() => setChoosing(true)}
                  onBlur={() => setChoosing(false)}
                  className="w-full pl-7"
                  {...keys.field}
                  onKeyDown={(e) => {
                    keys.field.onKeyDown(e)
                    if (e.key === 'Enter') e.preventDefault()
                  }}
                />
              </div>
              {offered.length > 0 && (
                <div {...keys.list} aria-label="Skills to add" className="flex flex-col border-t border-rule">
                  {offered.map((entry, n) => (
                    <div
                      key={entry.id ?? entry.name}
                      {...keys.option(n)}
                      className="flex min-h-8 cursor-pointer items-baseline gap-3 border-b border-rule/60 px-3 py-1.5 last:border-b-0 hover:bg-key-hover aria-selected:bg-key-hover"
                    >
                      <span className="flex-none font-mono text-[12px] text-ink-strong">{view.skillRef(entry, catalogue)}</span>{' '}
                      <span className="truncate text-[12px] text-muted-foreground">{entry.description ?? ''}</span>
                    </div>
                  ))}
                </div>
              )}
              {adding.trim() !== '' && offered.length === 0 && <p className="m-0 border-t border-rule px-3 py-2 text-[12px] text-muted-foreground">No skill of the catalogue matches.</p>}
            </div>
          </Field>
          <div className="flex flex-wrap gap-x-8 gap-y-5">
            <Field label="Skills it loads">
              <Choices
                label="Skills it loads"
                value={draft.mode}
                options={[
                  { value: 'isolated', label: 'Only its own' },
                  { value: 'additive', label: "Its own and the harness's" },
                ]}
                onChange={(mode) => set({ mode })}
              />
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
          </div>
          <Field label="Instructions, put at the top of each attempt" htmlFor="agent-instructions" error={check.errors.instructions} className="min-h-48 flex-1">
            <textarea
              id="agent-instructions"
              value={draft.instructions}
              placeholder="How it should work: what to check first, what to leave alone, what to say at the end."
              onChange={(e) => set({ instructions: e.target.value })}
              className="min-h-32 flex-1 resize-none rounded-key border border-rule-2 bg-field px-3 py-2.5 text-body leading-[1.5] text-ink outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
          </Field>
        </div>
      </div>
      {gone && (
        <Banner role="status" tone="warn" className="mx-3 mb-2.5 flex-none" lamp={<Lamp state="hollow-amber" decorative />} title="This agent was deleted elsewhere.">
          What you wrote is still here: Save makes it again.
        </Banner>
      )}
      {over.length > 0 && (
        <Banner
          role="status"
          tone="warn"
          className="mx-3 mb-2.5 flex-none"
          lamp={<Lamp state="hollow-amber" decorative />}
          title="The file of this agent changed too."
          action={
            <Button type="button" size="sm" variant="outline" onClick={() => setChanged({ draft: { ...draft, ...Object.fromEntries(over.map((field) => [field, kept[field]])) }, of: agent })}>
              Take the file’s
            </Button>
          }
        >
          {`Save puts your ${listed(over.map((field) => FIELD_WORDS[field]))} in place of the file’s.`}
        </Banner>
      )}
      <div className="flex flex-none flex-wrap items-center gap-x-2.5 gap-y-1.5 border-t border-rule px-3 py-2.5">
        <Button type="submit" size="sm" disabled={!check.ok || (draft.editing && !unsaved)}>
          Save
        </Button>
        {unsaved && (
          <Button type="button" size="sm" variant="ghost" onClick={() => setChanged(null)}>
            Discard changes
          </Button>
        )}
        <span className="min-w-0 flex-1 truncate mono-code text-muted-foreground" title="The dialog shows the whole command before it runs">
          {line}
        </span>
        {draft.editing && (
          <Button type="button" size="sm" variant="outline" onClick={remove}>
            Delete
          </Button>
        )}
      </div>
    </form>
  )
}
