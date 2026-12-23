// The first launch, Start: what one can do first, each a door out of the setup, and the projects forge has run in
// already, each a way to its page.
import { Icon, type IconName } from '@/components/icons'
import { Lamp } from '@/components/forge/lamp'
import type { Report } from '@/lib/harnesses'
import { newestFirst, useProjectNow, useProjects, type ProjectNow, type ProjectRow } from '@/lib/projects'
import { shortPath } from '@/lib/short-path'
import { ago, useNow } from '@/lib/time'
import { useCommands } from './context'
import { projectHref } from './pages'
import { Part, StepHead } from './setup-parts'
import { tileFor } from './terminal-for'

const SHOWN = 4 // how many projects are shown

export function StartStep({ report, added, onHarnesses, onLeave }: { report: Report | undefined; added: string[]; onHarnesses: () => void; onLeave: (go: () => void) => void }) {
  const store = useCommands()
  const list = useProjects()[0].value?.projects
  const now = useNow(60_000)
  const nowOf = useProjectNow()
  const projects = newestFirst(list ?? [])
  const here = report?.harnesses.filter((found) => found.state === 'ready') ?? []
  const sign = here.find((found) => added.includes(found.id)) // put here a moment ago, so not signed in yet
  const session = sign ?? here[0]
  const readOnly = !!report?.read_only // no terminal opens then
  return (
    <>
      <StepHead title={here.length ? 'Ready. What comes first?' : 'Almost ready'}>
        {here.length ? 'Pick one, or open Forge and look around.' : 'A run needs a harness to hand its work to. You can look around without one.'}
      </StepHead>
      <ul aria-label="What to do first" className="m-0 flex list-none flex-col overflow-hidden rounded-panel border border-rule bg-module p-0">
        {here.length === 0 && <Door icon="layers" title="Add a harness" text="One is enough. Its own installer puts it here." onOpen={onHarnesses} />}
        {sign && !readOnly && <Door icon="term" title={`Sign in to ${sign.id}`} text="It opens in a terminal and asks for your account the first time." onOpen={() => onLeave(() => void tileFor(store, { harness: sign.id }))} />}
        {here.length > 0 && <Door icon="plus" title="Describe a change" text="Forge plans it with you. Nothing starts before you approve the plan." onOpen={() => onLeave(() => store.go('#/new/describe'))} />}
        {session && !sign && !readOnly && (
          <Door icon="term" title={`Open ${session.id} in a terminal`} text="Beside your runs, in tiles and tabs you arrange yourself." onOpen={() => onLeave(() => void tileFor(store, { harness: session.id }))} />
        )}
        <Door icon="blocks" title="See the extensions" text="They add pages of their own, such as a design board, GitHub or a map of your code." onOpen={() => onLeave(() => store.go('#/extensions/manage'))} />
      </ul>
      {projects.length > 0 && (
        <Part title="Where forge has run">
          <ul aria-label="Projects" className="m-0 flex list-none flex-col overflow-hidden rounded-panel border border-rule bg-module p-0">
            {projects.slice(0, SHOWN).map((project) => (
              <ProjectDoor key={project.id} project={project} state={nowOf(project)} now={now} onOpen={() => onLeave(() => store.go(projectHref(project.id)))} />
            ))}
          </ul>
          {projects.length > SHOWN && <p className="m-0 text-body text-muted-foreground">{projects.length === SHOWN + 1 ? 'One more is in Projects.' : `${projects.length - SHOWN} more are in Projects.`}</p>}
        </Part>
      )}
    </>
  )
}

const ROW = 'flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left outline-none hover:bg-module-2 focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-inset'

function Door({ icon, title, text, onOpen }: { icon: IconName; title: string; text: string; onOpen: () => void }) {
  return (
    <li className="border-b border-rule last:border-b-0">
      <button type="button" onClick={onOpen} className={ROW}>
        <span aria-hidden="true" className="grid size-8 flex-none place-items-center rounded-key border border-rule-2 bg-key text-ink">
          <Icon name={icon} size={16} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-item text-ink-strong">{title}</span>
          <span className="text-body text-muted-foreground">{text}</span>
        </span>
        <Icon name="chev-r" size={14} className="flex-none text-muted-foreground" />
      </button>
    </li>
  )
}

function ProjectDoor({ project, state, now, onOpen }: { project: ProjectRow; state: ProjectNow; now: number; onOpen: () => void }) {
  return (
    <li className="border-b border-rule last:border-b-0">
      <button type="button" onClick={onOpen} className={ROW}>
        <Lamp state={state.lamp} label={state.word} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-item text-ink-strong">{project.name}</span>
          <span className="truncate mono-meta text-muted-foreground">{shortPath(project.root)}</span>
        </span>
        <span className="flex-none text-body text-muted-foreground">
          {`${project.runs} ${project.runs === 1 ? 'run' : 'runs'}`}
          {project.last ? `, ${ago(now - project.last * 1000)}` : ''}
        </span>
        <Icon name="chev-r" size={14} className="flex-none text-muted-foreground" />
      </button>
    </li>
  )
}
