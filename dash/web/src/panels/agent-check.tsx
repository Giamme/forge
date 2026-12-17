// Check (H4, #343, board 17 right): what the picked agent does on each harness (only its own skills, its
// own and the harness's, runs with both or refuses where a harness cannot hide its own skills), and
// forge's check of the saved agent (`forge agents list --check`): its errors and notes. Check again runs
// `forge agents check NAME`, which scans the skills folders again when a skill is missing.
import { Lamp } from '@/components/forge/lamp'
import { Button } from '@/components/ui/button'
import { agentKey, harnessLines, useAgents, useAgentsProject, useAgentsView, usePickedAgent } from '@/lib/agents'
import { useAsk } from '@/lib/ask'
import { outputJSON } from '@/lib/commands'
import { useCatalogue, useSkillsView } from '@/lib/skills'
import { Say } from './library-parts'

export default function AgentCheckPanel() {
  const { view, failure } = useAgentsView()
  const skills = useSkillsView()
  const [project] = useAgentsProject()
  const [listing, again] = useAgents(project, 0)
  const [picked] = usePickedAgent()
  const [catalogue] = useCatalogue(0)
  const ask = useAsk()

  if (failure) return <Say alert>{`forge-ui's agents helpers did not load: ${failure}.`}</Say>
  if (!picked || picked === '+') return <Say>Pick a saved agent in Agents: its check shows here.</Say>
  if (!view || !listing.value) return <Say busy={listing.loading}>Reading the agents.</Say>
  const agent = listing.value.agents.find((a) => agentKey(a) === picked)
  if (!agent) return <Say>No such agent here now.</Say>
  const draft = view.draftOf(agent)
  const harnesses = skills.view?.HARNESSES ?? ['claude', 'openclaude', 'codex', 'opencode', 'antigravity', 'grok']
  const lines = harnessLines(draft, harnesses, view, catalogue.value ?? null)
  const check = view.checkOf(agent)
  const installed = catalogue.value?.installed ?? {}

  return (
    <div data-slot="agent-check" className="flex h-full min-h-0 flex-col overflow-auto">
      <section aria-label="On each harness" className="px-3 pt-2.5 pb-1.5">
        <h3 className="m-0 mb-1 label-small text-[11px] text-muted-foreground">Check of the saved agent</h3>
        {lines.map((line) => (
          <div key={line.harness} className="flex min-h-8 items-center gap-2 border-b border-rule last:border-b-0">
            <Lamp state={line.tone === 'ok' ? 'green' : line.tone === 'warn' ? 'amber' : 'red'} decorative />
            <span className="flex-1 font-semibold text-ink-strong">{line.harness}</span>
            <span className="mono-meta text-muted-foreground">
              {line.text}
              {installed[line.harness] === false ? ' · not installed here' : ''}
            </span>
          </div>
        ))}
      </section>
      <section aria-label="forge's check" className="border-t border-rule px-3 py-2.5">
        <div className="flex items-center gap-2">
          <Lamp state={check.tone === 'ok' ? 'green' : check.tone === 'bad' ? 'red' : check.tone === 'warn' ? 'amber' : 'off'} decorative />
          <span className="text-body text-ink">{check.tone === 'none' ? 'Not checked yet' : check.tone === 'ok' ? 'No problem found' : check.text}</span>
        </div>
        {check.lines.map((text) => (
          <p key={text} className="m-0 mt-1 mono-meta text-muted-foreground">
            {text}
          </p>
        ))}
        <p className="m-0 mt-2 mono-meta text-muted-foreground">{view.whereText(agent, listing.value)}</p>
      </section>
      <span className="flex-1" />
      <div className="flex border-t border-rule px-3 py-2.5">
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
              onDone: again,
            })
          }
        >
          Check again
        </Button>
      </div>
    </div>
  )
}
