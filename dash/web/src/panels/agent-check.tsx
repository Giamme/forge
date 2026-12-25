// Agent (H4, #343, board 17 right): the agent picked in the list, as forge keeps it: what it is for, the roles it
// works as, its skills, its instructions, and what it does on each harness here (only its own skills, its own and
// the harness's, runs with both or refuses where a harness cannot hide its own, and a skill a harness skips, with
// why), then forge's check of it (`forge agents list --check`). Edit opens it in the editor; Check again runs
// `forge agents check NAME`, which scans the skills folders again when a skill is missing.
import type { ReactNode } from 'react'
import { CopyKey } from '@/components/copy-key'
import { Lamp } from '@/components/forge/lamp'
import { PathWords } from '@/components/forge/path-words'
import { Reading, Say } from '@/components/say'
import { ShowKey } from '@/components/show-key'
import { Button } from '@/components/ui/button'
import { agentKey, deletion, harnessLines, leftOf, useAgents, useAgentShown, useAgentsProject, useAgentsVersion, useAgentsView, useChanged, usePickedAgent, whyUnread, worksAs, type Agent, type AgentList, type AgentsView } from '@/lib/agents'
import { useAsk } from '@/lib/ask'
import { outputJSON } from '@/lib/commands'
import { harnessesHere } from '@/lib/skill-groups'
import { useCatalogue, useSkillsVersion, useSkillsView, type Catalogue } from '@/lib/skills'
import { cn } from '@/lib/utils'
import { listed, upper } from '@/lib/words'
import { useCommands, useWorkbench } from '@/workbench/context'
import { AddressLink } from './home-parts'

export default function AgentPanel() {
  const { view, failure } = useAgentsView()
  const skills = useSkillsView()
  const [project] = useAgentsProject()
  const [version, changed] = useAgentsVersion()
  const [listing] = useAgents(project, version)
  const [picked, setPicked] = usePickedAgent()
  const [agent] = useAgentShown(picked, listing.value)
  const [written] = useChanged(project, picked)
  const [skillsVersion] = useSkillsVersion()
  const [catalogue] = useCatalogue(skillsVersion, project)

  if (!view || !listing.value) return <Reading what="the agents" error={listing.error} failure={failure} />
  if (agent === 'new' || (!agent && leftOf(written, view))) return <Say>Once the agent is saved, what it does on each harness shows here.</Say>
  if (!agent) return <Say>{`No agent ${picked.replace(/^(user|repo):/, '')} here now.`}</Say>
  const reason = whyUnread(agent)
  if (reason)
    return (
      <Unread
        agent={agent}
        reason={reason}
        view={view}
        listing={listing.value}
        project={project}
        onAgain={changed}
        onRemoved={() => {
          changed()
          setPicked('')
        }}
      />
    )
  const all = skills.view?.HARNESSES ?? []
  const here = skills.view && catalogue.value ? harnessesHere(catalogue.value, skills.view) : all
  return <Saved key={agentKey(agent)} agent={agent} view={view} listing={listing.value} project={project} catalogue={catalogue.value ?? null} here={here} absent={all.filter((h) => !here.includes(h))} onChecked={changed} />
}

function Saved({
  agent,
  view,
  listing,
  project,
  catalogue,
  here,
  absent,
  onChecked,
}: {
  agent: Agent
  view: AgentsView
  listing: AgentList
  project: string
  catalogue: Catalogue | null
  here: string[]
  absent: string[]
  onChecked: () => void
}) {
  const ask = useAsk()
  const commands = useCommands()
  const [, setPicked] = usePickedAgent()
  const editing = useWorkbench().frontTab()?.panel === 'agent-editor'
  const draft = view.draftOf(agent)
  const check = view.checkOf(agent)
  const refused = harnessLines(draft, absent, view, catalogue).filter((line) => line.tone === 'bad')

  return (
    <section aria-label={`Agent ${agent.name}`} data-slot="agent-check" className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-3 py-3" data-scroll-key="agent">
        <header className="flex flex-col gap-1.5">
          <h2 className="m-0 text-[15px] font-semibold wrap-anywhere text-ink-strong">{agent.name}</h2>
          {agent.description && <p className="m-0 text-body text-ink">{agent.description}</p>}
          <span className="text-[12px] text-muted-foreground">
            {worksAs(agent.roles)}, {view.whereText(agent, listing)}
          </span>
        </header>
        <section aria-label="forge's check" className="flex flex-col gap-1.5 rounded-panel border border-rule bg-module-2 px-3 py-2">
          <span className="flex items-center gap-2 text-body text-ink">
            <Lamp state={check.tone === 'ok' ? 'green' : check.tone === 'bad' ? 'red' : check.tone === 'warn' ? 'hollow-amber' : 'off'} decorative />
            {check.tone === 'none' ? 'Not checked yet' : check.tone === 'ok' ? 'forge finds no problem' : check.text}
          </span>
          {check.lines.map((text) => (
            <span key={text} className="text-[12px] break-words text-ink-2">
              {text}
            </span>
          ))}
        </section>
        <Part title="On this machine" name="On each harness">
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {harnessLines(draft, here, view, catalogue).map((line) => (
              <li key={line.harness} className="grid grid-cols-[auto_72px_minmax(0,1fr)] items-start gap-x-2 text-[12px] leading-[18px]">
                <Lamp className="mt-[5px]" state={line.tone === 'ok' ? 'green' : line.tone === 'warn' ? 'hollow-amber' : 'red'} decorative />
                <span className="font-mono text-ink">{line.harness}</span>
                <span className="flex min-w-0 flex-col gap-0.5 break-words">
                  <span className={line.tone === 'bad' ? 'text-alert-ink' : 'text-ink-2'}>{line.text}</span>
                  {line.skips.map((s) => (
                    <span key={s.skill} className="text-warn-ink">
                      Without {s.skill}: it {s.why}.
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
          {absent.length > 0 && (
            <p className="m-0 text-[12px] text-muted-foreground">
              Not on PATH here: {listed(absent)}.{refused.length > 0 && ` ${listed(refused.map((l) => l.harness))} would refuse it.`}
            </p>
          )}
        </Part>
        <Part title={draft.mode === 'additive' ? "Skills, with the harness's own" : 'Skills, and no others'}>
          {draft.skills.length ? (
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {draft.skills.map((ref) => {
                const entry = catalogue ? view.resolve(ref, catalogue) : null
                const about = catalogue?.skills.find((e) => e.id === entry?.id)?.description
                return (
                  <li key={ref} className="flex flex-col">
                    {entry?.id ? (
                      <AddressLink href={`#/library/skills/installed?skill=${encodeURIComponent(entry.id)}`} className="self-start font-mono text-[12px] text-ink-strong">
                        {ref}
                      </AddressLink>
                    ) : (
                      <span className={cn('font-mono text-[12px]', catalogue ? 'text-warn-ink' : 'text-ink')}>{catalogue ? `${ref}, not found here` : ref}</span>
                    )}
                    {about && <span className="line-clamp-2 text-[12px] text-muted-foreground">{about}</span>}
                  </li>
                )
              })}
            </ul>
          ) : (
            <span className="text-[12px] text-muted-foreground">None.</span>
          )}
        </Part>
        <Part title="Instructions">
          {draft.instructions.trim() ? <p className="m-0 text-body as-written text-ink">{draft.instructions.trim()}</p> : <span className="text-[12px] text-muted-foreground">None.</span>}
        </Part>
      </div>
      <div className="flex flex-none flex-wrap gap-2 border-t border-rule px-3 py-2.5">
        {!editing && (
          <Button
            size="sm"
            onClick={() => {
              setPicked(agentKey(agent))
              commands.openPanel('agent-editor')
            }}
          >
            Edit
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            ask({
              title: `Check ${agent.name} again?`,
              text: 'forge checks its fields and finds each of its skills in the catalogue, scanning the skills folders again if one is missing.',
              action: 'Check',
              request: { kind: 'agents.check', ...(project ? { project } : {}), names: [agent.name] },
              summary: (state) => {
                const answer = outputJSON(state)[0] as Record<string, { errors?: string[]; warnings?: string[] }> | undefined
                const result = answer?.[agent.name]
                if (!result) return null
                const problems = [...(result.errors ?? []), ...(result.warnings ?? [])]
                return problems.length ? (
                  <ul className="m-0 flex list-none flex-col gap-1 p-0">
                    {problems.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                ) : (
                  <span>No problem found.</span>
                )
              },
              onDone: onChecked,
            })
          }
        >
          Check again
        </Button>
      </div>
    </section>
  )
}

// sampleOf is a file that forge can read, for the agent of this name.
const sampleOf = (name: string) => `---
name: ${name}
description: what it is for
skills: [one-skill, another-skill]
mode: isolated
---
Its instructions, in plain words.
`

// Unread is an agent whose file forge cannot read: why, where the file is and what one looks like. It can be mended by
// hand, or deleted here when forge takes its name.
function Unread({ agent, reason, view, listing, project, onAgain, onRemoved }: { agent: Agent; reason: string; view: AgentsView; listing: AgentList; project: string; onAgain: () => void; onRemoved: () => void }) {
  const ask = useAsk()
  const sample = sampleOf(agent.name)
  return (
    <section aria-label={`Agent ${agent.name}`} data-slot="agent-check" className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-3 py-3" data-scroll-key="agent">
        <header className="flex flex-col gap-1.5">
          <h2 className="m-0 text-[15px] font-semibold wrap-anywhere text-ink-strong">{agent.name}</h2>
          <span className="text-[12px] text-muted-foreground">{upper(view.whereText(agent, listing))}</span>
        </header>
        <section aria-label="forge's check" className="flex flex-col gap-1.5 rounded-panel border border-rule bg-module-2 px-3 py-2">
          <span className="flex items-center gap-2 text-body text-ink">
            <Lamp state="red" decorative />
            forge cannot read its file
          </span>
          <span className="text-[12px] break-words text-ink-2">{reason}</span>
        </section>
        <p className="m-0 text-body text-ink">No task can pick it like this. Mend the file in your editor, then read it again.</p>
        {agent.path && (
          <Part title="Its file">
            <span className="flex items-start gap-1">
              <code className="min-w-0 flex-1 mono-code wrap-anywhere text-ink"><PathWords text={agent.path} /></code>
              <CopyKey text={agent.path} what="the file’s path" />
              <ShowKey path={agent.path} what="the file" className="-ml-1" />
            </span>
          </Part>
        )}
        <Part title="What forge can read">
          <div className="flex items-start gap-1 rounded-panel border border-rule bg-module-2 py-2 pr-1 pl-3">
            <pre className="m-0 min-w-0 flex-1 mono-code wrap-anywhere whitespace-pre-wrap text-ink-2">{sample}</pre>
            <CopyKey text={sample} what="this file to start from" />
          </div>
        </Part>
      </div>
      <div className="flex flex-none flex-wrap gap-2 border-t border-rule px-3 py-2.5">
        <Button size="sm" onClick={onAgain}>
          Read again
        </Button>
        {view.NAME.test(agent.name) && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => ask({ ...deletion(agent.name, agent.level === 'repo' ? 'repo' : 'user', project), text: 'Its file goes with it. No task could pick it as it is.', onDone: onRemoved })}
          >
            Delete
          </Button>
        )}
      </div>
    </section>
  )
}

function Part({ title, name, children }: { title: string; name?: string; children: ReactNode }) {
  return (
    <section aria-label={name ?? title} className="flex flex-col gap-1.5">
      <h3 className="m-0 label-small text-muted-foreground">{title}</h3>
      {children}
    </section>
  )
}
