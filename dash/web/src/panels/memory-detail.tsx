// The memory of a project summed up beside its learnings: how full it is, who is told what, and in which
// checkouts it is kept.
import { PathName } from '@/components/forge/path-name'
import { KeyValue } from '@/components/key-value'
import { ScrollBox } from '@/components/scroll-pre'
import { Progress } from '@/components/ui/progress'
import { CATEGORIES, CATEGORY_HEAD, learningState, linesOf, ROLES, TOLD, useMemories, type Category, type MemorySource, type ProjectRow, type Role } from '@/lib/projects'
import { Say } from './library-parts'

const ROLE_NAME: Record<Role, string> = { planner: 'Planner', dwarf: 'Dwarves', qa: 'Reviewers' }

// held says how much of a memory a checkout has, and tells one that has none yet from one forge could not read.
function held(source: MemorySource): string {
  if (source.ok === false) return 'not read'
  if (!source.memory) return 'none yet'
  const lines = linesOf(source)
  return `${lines} ${lines === 1 ? 'line' : 'lines'}`
}

export function MemoryPeek({ project }: { project: ProjectRow }) {
  const [memories] = useMemories(project.id)
  const value = memories.value
  if (!value) {
    return (
      <Say busy={memories.loading} alert={!!memories.error}>
        {memories.error ? `forge could not read the memories: ${memories.error}.` : 'Reading the memories.'}
      </Say>
    )
  }
  const main = value.sources.find((source) => source.root) ?? value.sources[0]
  const lines = main ? linesOf(main) : 0
  const most = main?.max_lines ?? 0
  const told = value.learnings.filter((learning) => learningState(learning) === 'in_memory')
  const of = (category: Category) => told.filter((learning) => learning.category === category).length
  return (
    <ScrollBox label="The memory of this project" data-slot="memory-detail" className="flex h-full min-h-0 flex-col overflow-auto">
      <p className="m-0 px-3 pt-3 pb-2.5 text-[13px] leading-[19px] text-ink-2">
        At the end of its work an agent writes down what the next one should know. A check or a trap is told from the next run on, a finding once a second run finds it too.
      </p>
      {main && most > 0 && (
        <section aria-label="How full it is" className="flex flex-col gap-1.5 border-t border-rule px-3 py-2.5">
          <span className="flex items-baseline gap-1.5 text-[13px] text-ink-2">
            <b className="font-semibold text-ink-strong">{lines}</b> of {most} lines used
          </span>
          <Progress value={Math.min(1, lines / most)} aria-label="Memory used" />
          <span className="text-[12.5px] text-muted-foreground">When it is full, forge leaves out what the fewest runs found.</span>
        </section>
      )}
      <section aria-label="Who is told what" className="border-t border-rule px-3 py-0.5">
        {(Object.keys(ROLES) as Role[]).map((role) => {
          const kinds = CATEGORIES.filter((category) => TOLD[category].includes(role))
          const n = kinds.reduce((sum, category) => sum + of(category), 0)
          return (
            <KeyValue key={role} name={ROLE_NAME[role]}>
              <span className="flex flex-col py-0.5">
                <span>
                  {n} {n === 1 ? 'line' : 'lines'}
                </span>
                <span className="text-[12.5px] leading-[17px] text-muted-foreground">{kinds.map((category) => CATEGORY_HEAD[category].toLowerCase()).join(', ')}</span>
              </span>
            </KeyValue>
          )
        })}
      </section>
      {value.sources.length > 0 && (
        <section aria-label="Where it is kept" className="border-t border-rule px-3 py-2.5">
          <h3 className="m-0 pb-1.5 label-small text-muted-foreground">Kept in</h3>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {value.sources.map((source) => (
              <li key={source.path} className="flex min-w-0 items-start gap-2">
                <span className="min-w-0 flex-1">
                  <PathName path={source.path} stacked />
                </span>
                <span className="flex-none mono-meta text-muted-foreground">{held(source)}</span>
              </li>
            ))}
          </ul>
          {value.differs && <p className="m-0 pt-2 text-[12.5px] leading-[18px] text-muted-foreground">They differ: a run is told the one of the checkout it starts in.</p>}
        </section>
      )}
    </ScrollBox>
  )
}
