// What nobody sees of the web pages that tasks change, and why, with the key that mends it: forge may start the project's own
// server, which it never does without the user's word. NobodyLooked says it of reviews that were made, on the page of their
// task or run; PlanPages of those to come, before a plan is approved.
import type { ReactNode } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Said } from '@/components/said'
import { Button } from '@/components/ui/button'
import { useAsk } from '@/lib/ask'
import { PAGES_SETTING, useConfigProject } from '@/lib/config'
import { useAppStatus } from '@/lib/live'
import { pagesBy } from '@/lib/looks'
import { letStart, passedOver, startNothing, unseen, useProjectScreens, willSee, type PlanScreens, type ProjectScreens } from '@/lib/project-screens'
import { sameFolder, useProjects } from '@/lib/projects'
import { settingAddress } from '@/lib/settings'
import { cn } from '@/lib/utils'
import { useCommands } from '@/workbench/context'

// useMend is how the reviews of a project see its pages now, and the key that lets forge look at them where nobody does.
function useMend(folder: string | null): { now?: ProjectScreens; mend: ReactNode } {
  const ask = useAsk()
  const store = useCommands()
  const readOnly = useAppStatus()?.read_only ?? false
  const [, showProject] = useConfigProject()
  const project = useProjects()[0].value?.projects.find(({ root }) => sameFolder(root, folder))
  const [live, changed] = useProjectScreens(project?.id ?? null)
  const now = live.value
  if (!project || !now || now.by) return { now, mend: null }
  const { offer, off, browser } = now
  const key = (word: string, act: () => void, disabled = readOnly) => (
    <Button size="sm" variant="outline" disabled={disabled} onClick={act}>
      {word}
    </Button>
  )
  if (offer) return { now, mend: key('Let forge start it', () => ask(letStart(project, offer, changed))) }
  if (off) return { now, mend: key('Turn it on again', () => ask(startNothing(project, true, changed))) }
  if (!browser) return { now, mend: null }
  const show = () => {
    showProject(project.id)
    store.go(settingAddress('forge', PAGES_SETTING))
  }
  return { now, mend: key('Say what starts it', show, false) }
}

interface LineProps {
  text: string
  lit: boolean // it is as the user would not want it
  className?: string
  children?: ReactNode // its key
}

function Line({ text, lit, className, children }: LineProps) {
  return (
    <div data-slot="nobody-looked" className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5', className)}>
      <div className="flex min-w-0 flex-[1_1_240px] items-start gap-2.5">
        <Lamp state={lit ? 'hollow-amber' : 'off'} decorative className="mt-[5px]" />
        <p className="m-0 min-w-0 flex-1 text-body wrap-anywhere text-ink-2">
          <Said text={text} />
        </p>
      </div>
      {children}
    </div>
  )
}

interface NobodyLookedProps {
  folder: string | null // the project's
  tasks?: readonly string[] // whose pages they are, where it is said beside others
  reason: string | null
}

export function NobodyLooked({ folder, tasks = [], reason }: NobodyLookedProps) {
  const { now, mend } = useMend(folder)
  const pages = `saw ${tasks.length ? pagesBy(tasks, true) : 'the pages it changed'}`
  // Once forge may look, the reason is over. What was not seen stays so.
  const next = now?.by && ` From the next review on forge looks at them${now.start ? `, and starts \`${now.start}\` for it` : ''}.`
  return (
    <Line lit={!next} text={next ? `${unseen(pages, null)}${next}` : unseen(pages, reason)}>
      {mend}
    </Line>
  )
}

interface PlanPagesProps {
  folder: string | null // the project's
  screens: PlanScreens
  className?: string
}

export function PlanPages({ folder, screens, className }: PlanPagesProps) {
  const { now, mend } = useMend(folder)
  const { tasks, unasked } = screens
  // The plan is read again a moment after the user let forge look.
  const seen = screens.by ? screens : now?.by ? now : null
  return (
    <>
      {tasks.length > 0 && (
        <Line lit={!seen} text={seen ? willSee(tasks, seen) : unseen(`will see ${pagesBy(tasks, false)}`, screens.why)} className={className}>
          {seen ? null : mend}
        </Line>
      )}
      {unasked.length > 0 && <Line lit text={passedOver(unasked)} className={className} />}
    </>
  )
}
