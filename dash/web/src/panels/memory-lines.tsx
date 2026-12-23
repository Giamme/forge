// The lines of a project's memory.md that no learning has: somebody wrote them into the file. An agent is told them while
// they are there, and forge writes the file again from the learnings at the end of each agent's work, without them. Each
// can be kept here, as a learning of one's own. One that forge dropped since stays on the page until it is kept or let go.
import { Lamp } from '@/components/forge/lamp'
import { Button } from '@/components/ui/button'
import { useAsk } from '@/lib/ask'
import { CATEGORY_WORD, learningParts, type FileLine } from '@/lib/projects'

export interface HandLine extends FileLine {
  dropped: boolean // forge wrote the file again since, without it
}

export function MemoryLines({
  project,
  lines,
  editable,
  onKept,
  onLetGo,
}: {
  project: string
  lines: HandLine[]
  editable: boolean
  onKept: (line: HandLine) => void
  onLetGo: (line: HandLine) => void
}) {
  const ask = useAsk()
  const keep = (line: HandLine) => {
    const { words, paths } = learningParts(line.text)
    ask({
      title: 'Keep this line?',
      text: 'forge writes it down as a learning of yours, in each checkout of this project, and every agent from now on is told.',
      action: 'Keep it',
      request: { kind: 'memory.add', project, category: line.category, text: words, ...(paths.length ? { paths } : {}) },
      onDone: () => onKept(line),
      closeOnDone: true,
    })
  }
  return (
    <section aria-label="Written by hand" className="border-b border-rule">
      <header className="flex flex-wrap items-baseline gap-x-2.5 px-3 pt-3 pb-1">
        <h2 className="m-0 text-[14px] font-semibold text-ink-strong">Written by hand</h2>
        <span className="text-[12.5px] text-muted-foreground">Somebody wrote this into memory.md. forge drops it when it writes the file again: keep what should stay.</span>
      </header>
      <ul aria-label="Lines written by hand" className="m-0 list-none px-3 pb-2">
        {lines.map((line) => {
          const { words, paths } = learningParts(line.text)
          return (
            <li key={`${line.category}:${line.text}`} className="flex flex-col gap-1 border-t border-rule py-2 first:border-t-0">
              <div className="flex items-start gap-3">
                <p className="m-0 max-w-[80ch] min-w-0 text-[14px] leading-[21px] break-words text-ink-strong">{words}</p>
                <span className="flex-1" />
                {editable && (
                  <span className="flex flex-none gap-1">
                    <Button size="sm" variant="outline" onClick={() => keep(line)}>
                      Keep it
                    </Button>
                    {line.dropped && (
                      <Button size="sm" variant="ghost" onClick={() => onLetGo(line)}>
                        Let it go
                      </Button>
                    )}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <Lamp state={line.dropped ? 'off' : 'hollow-amber'} decorative />
                  {line.dropped ? 'Not told any more: forge wrote the file again' : 'Told to the next agent, then dropped'}
                </span>
                <span>{CATEGORY_WORD[line.category]}</span>
                {paths.map((path) => (
                  <span key={path} className="min-w-0 truncate font-mono text-[12px]" title={`It is about ${path}`}>
                    {path}
                  </span>
                ))}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
