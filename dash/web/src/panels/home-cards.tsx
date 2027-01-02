// Two more widgets of Home: the projects worked in last, and the harnesses here, with their use. The harnesses only come when
// one asks for something: an update that is ready, a sign-in, or that there is none. Else they are in the Library.
import { useRef } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { newestOf, useHarnesses, useHarnessUsage, useSkipped, type Found, type Use } from '@/lib/harnesses'
import { useProjectNow, useProjects, workFirst, type ProjectNow, type ProjectRow } from '@/lib/projects'
import { ago, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { begun, counted } from '@/lib/words'
import { useCommands } from '@/workbench/context'
import { harnessLamp, usePicked, usesText } from './harness-logic'
import { AddressLink, More, ROW } from './home-parts'
import { Tipped, TipLine, TipPart } from './home-tips'
import { Widget } from './home-widgets'

const PROJECTS = 5 // the Projects area has them all
const USAGE_EVERY = 30_000 // ms, a glance

export function ProjectsWidget({ open }: { open: boolean }) {
  const [list] = useProjects()
  const now = useNow(60_000)
  const nowOf = useProjectNow()
  const projects = list.value?.projects ?? []
  if (!projects.length) return null
  const newest = [...projects].sort(workFirst).slice(0, PROJECTS)
  const busy = newest.filter((project) => nowOf(project).lamp !== 'off')
  const quiet = projects.length - busy.length
  const glance = (
    <>
      {busy.slice(0, 2).map((project) => (
        <span key={project.id} className="inline-flex min-w-0 items-center gap-1.5">
          <Lamp state={nowOf(project).lamp} decorative />
          <span className="truncate">{project.name}</span>
        </span>
      ))}
      {quiet > 0 && (
        <span className="inline-flex flex-none items-center gap-1.5">
          <Lamp state="off" decorative />
          {busy.length ? `${quiet} quiet` : 'All quiet'}
        </span>
      )}
    </>
  )
  const says = (
    <TipPart title="Worked in last">
      {newest.map((project) => (
        <TipLine key={project.id} sign={<Lamp state={nowOf(project).lamp} decorative />} end={nowOf(project).lamp === 'off' ? lastIn(project, now) : nowOf(project).word}>
          {project.name}
        </TipLine>
      ))}
    </TipPart>
  )
  return (
    <Widget id="projects" name="Projects" open={open} count={projects.length} glance={glance} says={says} action={<More href="#/projects/all">All projects</More>}>
      <ul className="m-0 flex list-none flex-col p-1.5">
        {newest.map((project) => (
          <Tipped key={project.id} beside says={<ProjectTip project={project} does={nowOf(project)} now={now} />} render={<li />}>
            <ProjectLink project={project} does={nowOf(project)} now={now} />
          </Tipped>
        ))}
      </ul>
    </Widget>
  )
}

const lastIn = (project: ProjectRow, now: number) => (project.last ? ago(now - project.last * 1000) : '')

function ProjectTip({ project, does, now }: { project: ProjectRow; does: ProjectNow; now: number }) {
  const open = project.open_findings ?? 0
  return (
    <TipPart title={project.name} where={project.root} foot={[counted(project.runs, 'run'), lastIn(project, now) && `the last ${lastIn(project, now)}`]}>
      <TipLine sign={<Lamp state={does.lamp} decorative />}>{does.word}</TipLine>
      {open > 0 && <TipLine sign={<Icon name="flag" size={13} />}>{counted(open, 'open finding')}</TipLine>}
    </TipPart>
  )
}

function ProjectLink({ project, does, now }: { project: ProjectRow; does: ProjectNow; now: number }) {
  const open = project.open_findings ?? 0
  return (
    <AddressLink href={`#/projects/${encodeURIComponent(project.id)}`} className={cn(ROW, 'flex min-w-0 items-center gap-2 px-2 py-1.5 text-[13px]')}>
      <Lamp state={does.lamp} label={does.word} />
      <span className="min-w-0 flex-1 truncate font-semibold text-ink-strong">{project.name}</span>
      {!project.exists ? (
        <span className="flex-none text-[12px] text-warn-ink">folder gone</span>
      ) : open > 0 ? (
        <span className="flex-none text-[12px] text-ink-2">
          {open} open {open === 1 ? 'finding' : 'findings'}
        </span>
      ) : null}
      <span className="w-[76px] flex-none text-right mono-meta whitespace-nowrap text-muted-foreground">{lastIn(project, now)}</span>
    </AddressLink>
  )
}

export function HarnessesWidget({ open }: { open: boolean }) {
  const report = useHarnesses()
  const skipped = useSkipped()
  const box = useRef<HTMLUListElement>(null)
  const usage = useHarnessUsage(box, USAGE_EVERY)
  if (!report) return null
  const here = report.harnesses.filter((found) => found.state !== 'missing')
  const updateOf = (found: Found) => {
    const newest = newestOf(report, found.id, skipped[found.id])
    return newest?.state === 'ready' ? newest.version || 'a newer version' : undefined
  }
  const asks = here.filter((found) => updateOf(found) || harnessLamp(found).state !== 'green')
  if (here.length && !asks.length) return null
  const wordOf = (found: Found) => (harnessLamp(found).state === 'green' ? `Update to ${updateOf(found)}` : begun(harnessLamp(found).word))
  const glance = here.length ? (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Lamp state={harnessLamp(asks[0]).state} decorative />
      <span className="truncate">{asks.length > 1 ? `${asks.length} ask for something` : `${asks[0].id}: ${wordOf(asks[0])}`}</span>
    </span>
  ) : (
    <span className="truncate">None is installed here</span>
  )
  const says = here.length ? (
    <TipPart title="Harnesses">
      {here.map((found) => (
        <TipLine key={found.id} sign={<Lamp state={harnessLamp(found).state} decorative />} end={asks.includes(found) ? wordOf(found) : found.version}>
          {found.id}
        </TipLine>
      ))}
    </TipPart>
  ) : undefined
  return (
    <Widget id="harnesses" name="Harnesses" open={open} count={here.length} glance={glance} says={says} action={<More href="#/library/harnesses/installed">Library</More>}>
      <ul ref={box} className="m-0 flex list-none flex-col p-1.5">
        {here.map((found) => (
          <li key={found.id}>
            <HarnessLink found={found} update={updateOf(found)} uses={(usage.uses ?? []).filter((use) => use.harness === found.id)} />
          </li>
        ))}
        {here.length === 0 && (
          <li className="flex flex-col gap-1 px-2 py-1.5 text-[13px] text-ink-2">
            forge runs its agents on a harness, and none is installed here.
            <AddressLink href="#/library/harnesses/marketplace" className="self-start text-ink-strong underline">
              See the harnesses
            </AddressLink>
          </li>
        )}
      </ul>
    </Widget>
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
    >
      <Lamp state={look.state} label={look.word} decorative={!well} />
      <span className="font-semibold text-ink-strong">{found.id}</span>
      <span className="min-w-0 flex-1 truncate mono-meta text-muted-foreground">{found.version ?? ''}</span>
      {uses.length > 0 && <span className="flex-none text-[12px] text-ink-2">{usesText(uses)}</span>}
      {!well && <span className="flex-none text-[12px] text-warn-ink">{begun(look.word)}</span>}
      {update && (
        <span className="flex-none rounded-small border border-rule-2 bg-key px-1.5 text-[12px] leading-5 text-ink-strong">
          Update to {update}
        </span>
      )}
    </AddressLink>
  )
}
