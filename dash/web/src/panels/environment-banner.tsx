// The environment banner (E7): a problem of the machine rather than of the code (Docker out of address
// pools, a sandbox's EPERM, a port in use…) that more than one task's agents met, once, with the tasks
// that met it and what each failed command said. forge-ui's rule for which problems make the banner
// (checksview.js bannerProblems), loaded as it is. Shown above the tasks and the verification.
import type { RunDetail } from '@/lib/forge'
import { useRead } from '@/lib/live'
import { RunEnvironment, useChecksView } from '@/lib/verification'
import { useOpenConversation, useSelection } from '@/workbench/context'

const ROLE: Record<string, string> = { dwarf: 'dwarf', qa: 'reviewer' }
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function EnvironmentBanner({ run }: { run: Pick<RunDetail, 'key' | 'updated' | 'tasks'> }) {
  const [, selection] = useSelection()
  const openConversation = useOpenConversation(run.key)
  const checks = useChecksView()
  // Read again when the run changes, and while a task runs at most every fifteen seconds, as forge-ui does.
  const running = run.tasks.some((t) => t.status === 'RUNNING')
  const version = running ? Math.floor((run.updated ?? 0) / 15) : run.updated
  const [environment] = useRead(`/api/runs/${run.key}/environment`, RunEnvironment, version)
  const problems = checks.module && environment.value ? checks.module.bannerProblems(environment.value) : []
  if (!problems.length) return null
  return (
    <div role="note" aria-label="Environment" className="flex flex-col gap-1 border-b border-warn-rule bg-warn-wash px-3 py-2">
      {problems.map((problem) => (
        <div key={problem.problem} className="flex flex-col gap-0.5">
          <div className="text-[13px] text-ink">
            <span className="mr-1.5 label-small text-warn-ink">Environment</span>
            <strong className="font-semibold text-ink-strong">{problem.label ?? problem.problem}</strong>
            <span className="text-ink-2"> in {plural(problem.tasks.length, 'task')}: </span>
            {problem.tasks.map((id, i) => (
              <span key={id}>
                {i > 0 && ', '}
                <button
                  type="button"
                  onClick={() => selection.pickTask(id)}
                  className="cursor-pointer border-0 bg-transparent p-0 font-mono text-[12.5px] text-ink underline underline-offset-2 hover:text-ink-strong"
                >
                  {id}
                </button>
              </span>
            ))}
          </div>
          {problem.hits.length > 0 && (
            <details>
              <summary className="cursor-pointer mono-meta text-muted-foreground">
                {plural(problem.count ?? problem.hits.length, 'failed command')}, what they said
              </summary>
              <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0">
                {problem.hits.map((hit, i) => (
                  <li key={i} className="flex flex-col">
                    <span className="mono-meta text-muted-foreground">
                      {[hit.task, hit.attempt && `try ${hit.attempt}`, ROLE[hit.role] ?? hit.role].filter(Boolean).join(' · ')}:{' '}
                      <span className="font-mono text-ink-2">{(hit.command ?? '').split('\n')[0]}</span>
                    </span>
                    {hit.line && <span className="font-mono text-[12px] [overflow-wrap:anywhere] text-ink-2">{hit.line}</span>}
                    {hit.execution && typeof hit.index === 'number' && (
                      <button
                        type="button"
                        onClick={() => hit.execution && openConversation(hit.task, hit.execution, hit.index ?? null)}
                        className="w-fit cursor-pointer border-0 bg-transparent p-0 label-small text-ink-2 underline underline-offset-2 hover:text-ink-strong"
                      >
                        Open it in the conversation
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      ))}
    </div>
  )
}
