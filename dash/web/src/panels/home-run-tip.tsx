// What Home's tip says of a run: from the list of runs at once, and what only the run itself has once it is read.
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { reposText, type RunSummary } from '@/lib/forge'
import { useRun } from '@/lib/live'
import { workedOn } from '@/lib/parts'
import { reviewOf, verificationOf } from '@/lib/results'
import { runAge, runTitle, takenIn, tookOf } from '@/lib/runview'
import { countTasks, notIn, runLook, stripOf } from '@/lib/status'
import { nowText } from '@/lib/tasknow'
import { duration, useNow } from '@/lib/time'
import { counted } from '@/lib/words'
import { TipLine, TipPart } from './home-tips'

const LINES = 4

// WorkTip is a run at work: what its agents do now, and for how long it has worked.
export function WorkTip({ run }: { run: RunSummary }) {
  const tasks = useRun(run.key).value?.tasks ?? []
  const now = useNow(1000) / 1000
  const busy = workedOn(tasks).filter((task) => task.now || task.splitting)
  const { done, total } = countTasks(run)
  const took = tookOf(run, now)
  return (
    <TipPart title={runTitle(run)} where={reposText(run)} tasks={stripOf(run)} foot={[`${done} of ${counted(total, 'task')} done`, took !== null && duration(took)]}>
      {busy.slice(0, LINES).map((task) => (
        <TipLine key={task.id} sign={<Lamp state="amber" decorative />} end={nowText(task, now).text}>
          {task.title}
        </TipLine>
      ))}
    </TipPart>
  )
}

// EndedTip is a run that ended: what the review and the checks said, and where its work is.
export function EndedTip({ run }: { run: RunSummary }) {
  const now = useNow(60_000)
  const verdicts = [reviewOf(run), verificationOf(run)].flatMap((verdict) => (verdict ? [verdict] : []))
  const out = notIn(run)
  const where = takenIn(run)
  const took = tookOf(run, now / 1000)
  return (
    <TipPart title={runTitle(run)} where={[reposText(run), runAge(run, false, now)].filter(Boolean).join(', ')} tasks={stripOf(run)} foot={[counted(run.task_count, 'task'), took !== null && duration(took)]}>
      {verdicts.map((verdict) => (
        <TipLine key={verdict.text} sign={<Lamp state={verdict.lamp} decorative />}>
          {verdict.text}
        </TipLine>
      ))}
      {(where || out) && (
        <TipLine sign={out ? <Lamp state={out.lamp} decorative /> : <Icon name="branch" size={13} />}>
          {where ?? out?.word}
        </TipLine>
      )}
    </TipPart>
  )
}

// RunLine is a run in one line of a tip that has several.
export function RunLine({ run, end }: { run: RunSummary; end?: string }) {
  return (
    <TipLine sign={<Lamp state={runLook(run).lamp} decorative />} end={end}>
      {runTitle(run)}
    </TipLine>
  )
}
