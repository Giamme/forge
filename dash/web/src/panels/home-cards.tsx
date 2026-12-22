// The app's own cards of Home's registry (workbench/home-cards.ts): the projects worked in last, and the
// harnesses here, with their use and the updates that are ready. A card with nothing to say draws nothing.
import { useRef } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { newestOf, useHarnesses, useHarnessUsage, useSkipped, type Found, type Use } from '@/lib/harnesses'
import { useProjects, type ProjectRow } from '@/lib/projects'
import { ago, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useCommands } from '@/workbench/context'
import { registerHomeCard } from '@/workbench/home-cards'
import { harnessLamp, usePicked, usesText } from './harness-logic'
import { AddressLink, More, ROW, Section } from './home-parts'

const PROJECTS = 5 // the Projects area has them all
const USAGE_EVERY = 30_000 // ms, a glance

function ProjectsCard() {
  const [list] = useProjects()
  const now = useNow(60_000)
  const projects = list.value?.projects ?? []
  if (!projects.length) return null
  const newest = [...projects].sort((a, b) => b.live - a.live || (b.last ?? 0) - (a.last ?? 0)).slice(0, PROJECTS)
  return (
    <Section title="Projects" count={projects.length} action={<More href="#/projects">All projects</More>}>
      <ul className="m-0 flex list-none flex-col p-1.5">
        {newest.map((project) => (
          <li key={project.id}>
            <ProjectLink project={project} now={now} />
          </li>
        ))}
      </ul>
    </Section>
  )
}

function ProjectLink({ project, now }: { project: ProjectRow; now: number }) {
  const open = project.open_findings ?? 0
  return (
    <AddressLink href={`#/projects/${encodeURIComponent(project.id)}`} className={cn(ROW, 'flex min-w-0 items-center gap-2 px-2 py-1.5 text-[13px]')} title={project.root}>
      <Lamp state={project.live > 0 ? 'amber' : 'off'} label={project.live > 0 ? 'a run is at work' : 'no run is at work'} />
      <span className="min-w-0 flex-1 truncate font-semibold text-ink-strong">{project.name}</span>
      {!project.exists ? (
        <span className="flex-none text-[12px] text-warn-ink">folder gone</span>
      ) : open > 0 ? (
        <span className="flex-none text-[12px] text-ink-2">
          {open} open {open === 1 ? 'finding' : 'findings'}
        </span>
      ) : null}
      <span className="w-[76px] flex-none text-right mono-meta whitespace-nowrap text-muted-foreground">{project.last ? ago(now - project.last * 1000) : ''}</span>
    </AddressLink>
  )
}

function HarnessesCard() {
  const report = useHarnesses()
  const skipped = useSkipped()
  const box = useRef<HTMLUListElement>(null)
  const usage = useHarnessUsage(box, USAGE_EVERY)
  if (!report) return null
  const here = report.harnesses.filter((found) => found.state !== 'missing')
  return (
    <Section title="Harnesses" count={here.length} action={<More href="#/library/harnesses/installed">Library</More>}>
      <ul ref={box} className="m-0 flex list-none flex-col p-1.5">
        {here.map((found) => {
          const newest = newestOf(report, found.id, skipped[found.id])
          return (
            <li key={found.id}>
              <HarnessLink found={found} update={newest?.state === 'ready' ? newest.version || 'a newer version' : undefined} uses={(usage.uses ?? []).filter((use) => use.harness === found.id)} />
            </li>
          )
        })}
        {here.length === 0 && (
          <li className="flex flex-col gap-1 px-2 py-1.5 text-[13px] text-ink-2">
            forge runs its agents on a harness, and none is installed here.
            <AddressLink href="#/library/harnesses/marketplace" className="self-start text-ink-strong underline">
              See the harnesses
            </AddressLink>
          </li>
        )}
      </ul>
    </Section>
  )
}

function HarnessLink({ found, update, uses }: { found: Found; update?: string; uses: Use[] }) {
  const store = useCommands()
  const [, pick] = usePicked(undefined)
  const look = harnessLamp(found)
  const well = look.state === 'green'
  return (
    <AddressLink
      href="#/library/harnesses/installed"
      onOpen={() => {
        pick(found.id)
        store.go('#/library/harnesses/installed')
      }}
      className={cn(ROW, 'flex min-w-0 items-center gap-2 px-2 py-1.5 text-[13px]')}
      title={uses.length ? `In use: ${usesText(uses)}` : undefined}
    >
      <Lamp state={look.state} label={look.word} />
      <span className="font-semibold text-ink-strong">{found.id}</span>
      <span className="min-w-0 flex-1 truncate mono-meta text-muted-foreground">{found.version ?? ''}</span>
      {uses.length > 0 && <span className="flex-none text-[12px] text-ink-2">{usesText(uses)}</span>}
      {!well && <span className="flex-none text-[12px] text-warn-ink">{look.word}</span>}
      {update && (
        <span className="flex-none rounded-small border border-rule-2 bg-key px-1.5 text-[12px] leading-5 text-ink-strong">
          Update to {update}
        </span>
      )}
    </AddressLink>
  )
}

registerHomeCard({ id: 'projects', order: 100, Card: ProjectsCard })
registerHomeCard({ id: 'harnesses', order: 110, Card: HarnessesCard })
