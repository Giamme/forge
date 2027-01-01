// The palette's commands for the run and the task picked (Palette.tsx): what the run's page offers for them now (lib/next.ts,
// lib/task-story.ts), and a pause or an end for a run at work. None of the sentence that stands beside a key on the page is
// here, so a command has the words of the dialog that it opens, and the run's name behind them.
import type { IconName } from '@/components/icons'
import { toast } from '@/components/ui/toast'
import { actLabel, askOfAct, askToHold, lands, useLanding, type Hold } from '@/lib/acts'
import { useAsk, type Ask } from '@/lib/ask'
import { useChain } from '@/lib/chain'
import type { RunDetail, RunLanding } from '@/lib/forge'
import { useRun } from '@/lib/live'
import { heldBy, nextOf, triedWith, type Act } from '@/lib/next'
import { findTask } from '@/lib/parts'
import { runTitle } from '@/lib/runview'
import { retryAsk } from '@/lib/say'
import { allDone } from '@/lib/status'
import { waysOn } from '@/lib/task-story'
import { useNow } from '@/lib/time'
import { useAct } from '@/panels/use-act'
import { useAddress } from './context'
import { OFFER } from './palette-commands'
import type { PaletteItem } from './palette-search'

interface Look {
  icon: IconName
  words: string // what else it is looked for by, forge's own names too
}

// The acts that do something, and the pictures, which no page has whole. The others only show a page, which Go to, Runs and
// Tasks have.
const ACTS: Partial<Record<Act['do'], Look>> = {
  plan: { icon: 'list', words: 'approve approval tasks' },
  fix: { icon: 'plus', words: 'repair checks findings new run' },
  'follow-up': { icon: 'plus', words: 'continue extend new run' },
  'next-stage': { icon: 'plus', words: 'continue new run' },
  'go-on': { icon: 'refresh', words: 'retry resume continue start again' },
  'as-done': { icon: 'check', words: 'accept nothing to change already there' },
  'carry-on': { icon: 'play', words: 'resume unpause continue' },
  settle: { icon: 'refresh', words: 'group decision review' },
  alone: { icon: 'eye', words: 'group review each by itself split' },
  'stop-work': { icon: 'close', words: 'stop end cancel cut off kill hang' },
  checks: { icon: 'check', words: 'verify verification tests' },
  review: { icon: 'eye', words: 'final review read' },
  'take-in': { icon: 'branch', words: 'merge integrate land' },
  'by-hand': { icon: 'term', words: 'conflict git resolve' },
  'catch-up': { icon: 'term', words: 'pull fetch update sync git terminal' },
  commit: { icon: 'term', words: 'git save terminal' },
  look: { icon: 'kit:image', words: 'pictures screenshots screens page before after' },
}

const HOLDS: Record<Hold, Look> = {
  pause: { icon: 'pause', words: 'drain hold wait' },
  stop: { icon: 'close', words: 'end finish' },
  'stop-now': { icon: 'close', words: 'end cut off kill cancel interrupt' },
}

const asCommand = (ask: Ask) => ask.title.replace(/\?$/, '')

function nameOf(act: Act, run: RunDetail, landing: RunLanding | null | undefined): string {
  if (act.do === 'by-hand') return `Merge this run with ${triedWith(run, landing)} by hand`
  if (act.do === 'commit') return 'Commit what this run changed'
  if (act.do === 'look') return 'See how this run looks'
  const ask = askOfAct(act, run, landing)
  if (!ask) return actLabel(act, run, landing)
  return act.do === 'settle' && ask.pick ? 'Say who fixes what the review found' : asCommand(ask)
}

export function useRunCommands(picked: { run: string | null; task: string | null }): PaletteItem[] {
  const run = useRun(picked.run).value
  const landing = useLanding(run)
  const chain = useChain(run)
  const now = useNow(30_000) / 1000
  const press = useAct()
  const ask = useAsk()
  const [area, shown] = useAddress().path
  if (!run || run.removed) return []

  const items: PaletteItem[] = []
  const meta = runTitle(run)
  const add = (id: string, title: string, { icon, words }: Look, act: () => void, more: Partial<PaletteItem> = {}) =>
    items.push({ id: `command:run:${id}`, group: 'Do', title, meta, icon, words, act, ...more })

  // Which branch the work of a run that is done goes into is in the name: git says it a moment later.
  const next = lands(run) && landing === undefined ? null : nextOf(run, now, landing, chain)
  const acts = next ? [...(next.act ? [next.act] : []), ...next.also] : []
  for (const act of acts) {
    const look = ACTS[act.do]
    if (!look || (act.do === 'plan' && act.run)) continue
    const main = act === next?.act
    const held = main && !!next?.held
    add(
      act.do,
      nameOf(act, run, landing),
      look,
      () => {
        if (held) toast.add({ title: 'Something comes first', description: heldBy(landing) ?? next?.why, data: { lamp: 'hollow-amber' } })
        else press(act, run, landing, chain)
      },
      {
        also: actLabel(act, run, landing), // what its key on the page says
        note: held ? { text: 'something comes first' } : undefined,
        // Offered unasked where the run is what one looks at.
        offer: main && !held && area === 'runs' && shown === run.key ? OFFER.forRun : undefined,
      },
    )
  }

  const task = findTask(run, picked.task)
  const alone = (tasks: readonly string[]) => tasks.length === 1 && tasks[0] === task?.id
  const ways = task && run.kind === 'plan' ? waysOn(task) : []
  if (task && ways.includes('retry') && !acts.some((act) => act.do === 'go-on' && alone(act.retry))) {
    const again = retryAsk(run, task)
    add('retry', asCommand(again), ACTS['go-on']!, () => ask(again))
  }
  if (task && ways.includes('as-done') && !acts.some((act) => act.do === 'as-done' && alone(act.tasks))) {
    const act: Act = { do: 'as-done', tasks: [task.id] }
    add('task-as-done', nameOf(act, run, landing), ACTS['as-done']!, () => press(act, run))
  }

  const { live, drained, stopping } = run.scheduler ?? {}
  if (live && !allDone(run) && stopping !== 'now') {
    const hold = (how: Hold) => {
      const asked = askToHold(how, run)
      add(how, asCommand(asked), HOLDS[how], () => ask(asked))
    }
    if (!stopping && !drained) hold('pause')
    if (!stopping && drained && !acts.some((act) => act.do === 'carry-on')) add('carry-on', nameOf({ do: 'carry-on' }, run, landing), ACTS['carry-on']!, () => press({ do: 'carry-on' }, run))
    if (!stopping) hold('stop')
    hold('stop-now')
  }
  return items
}
