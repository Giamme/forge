// The numbers of a project beside its runs (project-runs.tsx): its open findings and its memory, each a way
// to its tab, how long a run takes here, and the models that worked here most.
import { useMemo, type ReactNode } from 'react'
import { ModelPlate } from '@/components/forge/plate'
import { Icon } from '@/components/icons'
import type { RunSummary } from '@/lib/forge'
import type { ProjectRow } from '@/lib/projects'
import { endingOf } from '@/lib/results'
import { tookOf } from '@/lib/runview'
import { span } from '@/lib/time'
import { cn, tally } from '@/lib/utils'
import { modelRunsAddress } from '@/workbench/bar-views'
import { projectHref } from '@/workbench/pages'
import { AddressLink } from './home-parts'

const WEEKS = 4
const MODELS = 3

export function ProjectFacts({ project, runs, now, className }: { project: ProjectRow; runs: RunSummary[]; now: number; className?: string }) {
  const { typical, models } = useMemo(() => {
    const recent = runs.filter((run) => (run.updated ?? 0) * 1000 > now - WEEKS * 7 * 86_400_000)
    return {
      typical: middle(recent.filter((run) => endingOf(run)).flatMap((run) => tookOf(run, now / 1000) ?? [])),
      // The runs each model worked in, whatever its effort.
      models: tally(recent.flatMap((run) => [...new Set(run.models.map((spec) => spec.split(':')[0]))])),
    }
  }, [runs, now])
  const findings = project.open_findings ?? 0
  const memory = project.memory_lines ?? 0
  return (
    <dl className={cn('m-0 flex flex-col justify-center py-1.5', className)}>
      <Fact name="Open findings" href={projectHref(project.id, 'findings')}>
        {findings || (project.open_findings === null ? 'Being counted' : 'None')}
      </Fact>
      <Fact name="Memory" href={projectHref(project.id, 'memory')}>
        {memory ? `${memory} ${memory === 1 ? 'line' : 'lines'}` : 'Empty'}
      </Fact>
      {typical !== null && (
        <Fact name="A run takes" title={`Half of the runs of the last ${WEEKS} weeks took less, half took more`}>
          {span(typical)}
        </Fact>
      )}
      {models.length > 0 && (
        <Fact name="Models" title={`The models that worked in most runs of the last ${WEEKS} weeks`}>
          <span className="flex flex-wrap justify-end gap-x-2.5 gap-y-1">
            {models.slice(0, MODELS).map(([model, n]) => (
              <AddressLink key={model} href={modelRunsAddress(model)} title={`${model} worked in ${n} ${n === 1 ? 'run' : 'runs'}: show them`} className="group/model inline-flex items-center gap-1.5 hover:no-underline">
                <ModelPlate model={model} />
                <span className="mono-meta text-muted-foreground group-hover/model:text-ink-strong group-hover/model:underline">{n}</span>
              </AddressLink>
            ))}
          </span>
        </Fact>
      )}
    </dl>
  )
}

function Fact({ name, href, title, children }: { name: string; href?: string; title?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-7 items-center gap-3 px-3" title={title}>
      <dt className="flex-none text-[12.5px] text-muted-foreground">{name}</dt>
      <dd className="m-0 min-w-0 flex-1 text-right text-[13px] font-semibold text-ink-strong">
        {href ? (
          <AddressLink href={href} className="inline-flex items-center gap-1 text-ink-strong">
            {children}
            <Icon name="chev-r" size={12} className="text-muted-foreground" />
          </AddressLink>
        ) : (
          children
        )}
      </dd>
    </div>
  )
}

// middle is the value half of a list is under.
function middle(values: number[]): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const at = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[at] : (sorted[at - 1] + sorted[at]) / 2
}
