// A new goal, in a workspace: the composer that Home has, with what happens once it is planned and the goals of earlier
// runs, to start from one of them.
import { useAppStatus } from '@/lib/live'
import { EarlierGoals } from './earlier-goals'
import { useKeysInField } from './keys-in-field'
import { NextRunComposer } from './next-run'
import { RunPath } from './run-path'
import { useNextRun } from './use-next-run'

export default function StartRunPanel() {
  const next = useNextRun()
  const around = useKeysInField('start-run', !useAppStatus()?.read_only)
  return (
    <div ref={around} data-slot="start-run" aria-label="Start a run" role="group" data-scroll-key="start-run" className="@container/start h-full min-h-0 overflow-auto">
      <div className="mx-auto flex w-full max-w-[880px] flex-col gap-4 px-3 py-3 @[560px]/start:px-6 @[560px]/start:py-8">
        <div className="flex flex-col gap-1">
          <h2 className="m-0 text-[22px] leading-tight font-semibold text-ink-strong">What should the next run do?</h2>
          <p className="m-0 text-body text-pretty text-muted-foreground">
            {next.draft.after ? '' : 'Talk it over with a model, or plan what you write here: '}
            {next.draft.after ? 'Nothing' : 'nothing'} starts before you approve the plan.
          </p>
        </div>
        <NextRunComposer next={next} onTalk={() => void next.talk()} label="What should this run do?" placeholder="A sentence, or a short spec: what should change, and how you will know it works." minRows={4} autoFocus />
        <div className="mt-4 grid gap-x-10 gap-y-7 @[680px]/start:grid-cols-2">
          <section aria-label="What happens next" className="flex min-w-0 flex-col gap-3">
            <h3 className="m-0 text-item text-ink-strong">What happens next</h3>
            <RunPath afterGoal />
          </section>
          <EarlierGoals />
        </div>
      </div>
    </div>
  )
}
