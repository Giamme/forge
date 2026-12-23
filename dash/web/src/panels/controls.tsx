// Controls (E11, board 12 left): what a person can change on the selected run, each change asked first. While it runs:
// let it pause, or stop it. While something is still to come: the rules for it, that is what sends work back, how often
// it is tried, how many tasks at once, and the models and agents of the tasks that have not started. A task's own rules are
// in the Task panel, the changes made so far in Change log. Every change is a `forge control` command the dialog shows
// before it runs; once it ran, the controls are read again.
import type { ReactNode } from 'react'
import { Say } from '@/components/say'
import { Button } from '@/components/ui/button'
import { useAsk } from '@/lib/ask'
import type { CommandRequest } from '@/lib/commands'
import { blocking, countOf, finished, LEVELS, list, minutesOf, parallelOf, runLevel, secondsOf, TIER_NAME, TIERS, useAgentList, useControls, type Level } from '@/lib/controls'
import type { Controls, RunDetail } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { usePickToDraw } from '@/workbench/context'
import { Bank, ControlsGate, SetValue, Specs } from './controls-parts'
import { SettingRow, SettingsColumn, SettingsGroup, SettingsNote, SwitchRow } from './setting-parts'
import { TierEditor } from './tier-editor'

export default function ControlsPanel() {
  const [picked] = usePickToDraw()
  const data = useControls(picked.run)
  return (
    <ControlsGate data={data}>
      {(controls, run) =>
        finished(controls) ? (
          <Say>Every task of this run is merged: there is nothing left to change.</Say>
        ) : (
          <SettingsColumn slot="controls">
            <RunControls controls={controls} run={run} again={data.again} />
          </SettingsColumn>
        )
      }
    </ControlsGate>
  )
}

interface Props {
  controls: Controls
  run: RunDetail
  again: () => void
}

type Change = (request: CommandRequest, title: string, text: string, action?: string, done?: () => void, destructive?: boolean) => void

// RunControls are the groups of Controls, for a run that is not finished.
export function RunControls({ controls, run, again }: Props) {
  const ask = useAsk()
  const change: Change = (request, title, text, action = 'Apply', done, destructive) =>
    ask({
      title,
      text,
      action,
      request,
      destructive,
      closeOnDone: true,
      onDone: () => {
        done?.()
        again()
      },
    })
  return (
    <>
      {controls.live && <AtWork controls={controls} run={run} change={change} />}
      <Rules controls={controls} run={run} change={change} />
      <NotStarted controls={controls} run={run} change={change} />
    </>
  )
}

interface Part {
  controls: Controls
  run: RunDetail
  change: Change
}

// AtWork is what one can do with a run that runs: pause it, let it end once its tasks at work are done, or cut it off.
function AtWork({ controls, run, change }: Part) {
  const { drained, stopping } = controls.run
  const key = run.key
  const row = (id: string, label: string, about: string, children?: ReactNode) => (
    <SettingRow id={`ctl-${key}-${id}`} label={label} about={about}>
      {children}
    </SettingRow>
  )
  if (stopping === 'now')
    return (
      <SettingsGroup id="run-at-work" title="While it runs">
        {row('stop-now', 'Stopping now', 'Its tasks at work are cut off, and the run ends in a moment.')}
      </SettingsGroup>
    )
  return (
    <SettingsGroup id="run-at-work" title="While it runs">
      {!stopping &&
        (drained
          ? row(
              'pause',
              'Paused',
              'Tasks at work finish. Nothing new starts until you let the run go on.',
              <Button size="sm" variant="outline" onClick={() => change({ kind: 'control.resume', run: key }, 'Let the run go on?', 'Tasks that wait start again as there is room for them.', 'Go on')}>
                Go on
              </Button>,
            )
          : row(
              'pause',
              'Pause',
              'Tasks at work finish. Nothing new starts until you let the run go on.',
              <Button
                size="sm"
                variant="outline"
                onClick={() => change({ kind: 'control.drain', run: key }, 'Pause the run?', 'Its tasks at work finish, and nothing new starts until you let it go on.', 'Pause')}
              >
                Pause
              </Button>,
            ))}
      {stopping
        ? row('stop', 'Stopping', 'The run ends as soon as its tasks at work are done.')
        : row(
            'stop',
            'Stop after the tasks at work',
            'They finish, then the run ends. You can go on with it later.',
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                change({ kind: 'control.stop', run: key }, 'Stop the run once its tasks at work are done?', 'Nothing new starts, and the run ends without its checks unless every task is merged by then. You can go on with it later.', 'Stop')
              }
            >
              Stop
            </Button>,
          )}
      {row(
        'stop-now',
        'Stop now',
        'Tasks at work are cut off. What they did so far stays in their worktrees.',
        <Button
          size="sm"
          variant="destructive"
          onClick={() =>
            change(
              { kind: 'control.stop', run: key, now: true },
              'Stop the run now?',
              'Its tasks at work are cut off, as with Ctrl C, and the run ends without its checks. You can go on with it later.',
              'Stop now',
              undefined,
              true,
            )
          }
        >
          Stop now
        </Button>,
      )}
    </SettingsGroup>
  )
}

const NEXT_TRY = "It counts from each task's next try."
const NEXT_DECISION = 'It counts from the next time a task fails.'

function Rules({ controls, run, change }: Part) {
  const values = controls.run
  const { level, set } = runLevel(controls)
  const key = run.key
  const id = (name: string) => `ctl-${key}-${name}`
  const setKey = (name: string, value: string, title: string, text: string, done?: () => void) =>
    change({ kind: 'control.set', run: key, key: name, value }, title, text, 'Apply', done)
  const pickLevel = (next: Level | 'default') => {
    if (next === 'default') {
      setKey('qa-threshold', 'default', `Go back to forge's default threshold (P2)?`, `${list(blocking('P2'))} findings will send a task back. ${NEXT_TRY}`)
      return
    }
    const tolerated = LEVELS.filter((l) => !blocking(next).includes(l))
    setKey(
      'qa-threshold',
      next,
      `Block reviews from ${next} instead of ${level}?`,
      `${list(blocking(next))} findings will send a task back${tolerated.length ? `; ${list(tolerated)} findings will not` : ''}. ${NEXT_TRY} Merged tasks stay merged.`,
    )
  }
  // A number and what it is for. n is the name `forge control set` has for it.
  const number = (
    n: string,
    label: string,
    about: string,
    value: string,
    check: Parameters<typeof SetValue>[0]['check'],
    title: (value: string) => string,
    text: string,
  ) => (
    <SettingRow id={`${id(n)}-label`} label={label} about={about} htmlFor={id(n)}>
      <SetValue id={id(n)} label={label} value={value} placeholder="—" width="w-14 text-center" check={check} onSet={(to, done) => setKey(n, to, title(to), text, done)} />
    </SettingRow>
  )
  const shown = (value: number | null) => (value === null ? '' : String(value))
  return (
    <SettingsGroup id="run-rules" title="Rules for what is still to come" about="Each change asks first. What is merged stays merged.">
      <SettingRow id={id('level')} label="Reviews block from" about={`P0 is the gravest, P3 a detail. Now ${list(blocking(level))} findings send a task back.`}>
        <Bank
          label="Reviews block from"
          value={set ? level : 'default'}
          onPick={pickLevel}
          choices={[{ value: 'default', text: 'Default', title: "forge's default, P2" }, ...LEVELS.map((l) => ({ value: l, text: l }))]}
        />
      </SettingRow>
      {controls.live &&
        number(
          'max-parallel',
          'Tasks at once',
          'A lower number stops none that is at work.',
          shown(values.max_parallel),
          parallelOf,
          (n) => `Run at most ${n} ${n === '1' ? 'task' : 'tasks'} at once?`,
          'With a lower number the tasks at work finish: it never stops one.',
        )}
      {controls.live &&
        number(
          'retry-budget',
          'Retries by itself',
          'How often forge tries a failed task again before it asks you. A task can have a number of its own.',
          shown(values.retry_budget),
          countOf,
          (n) => `Give each task ${n} ${n === '1' ? 'retry' : 'retries'}?`,
          `A task with a number of its own keeps it. ${NEXT_DECISION}`,
        )}
      {number(
        'escalate-after',
        'Stronger model after',
        'So many failed tries, then forge gives the task to a stronger one. 0 never does.',
        shown(values.escalate_after),
        countOf,
        (n) => (n === '0' ? 'Never move a task to a stronger model?' : `Move a task to a stronger model after ${n} failed ${n === '1' ? 'try' : 'tries'}?`),
        NEXT_DECISION,
      )}
      <SwitchRow
        label="A last try with more effort"
        about="For a task that failed on the strongest model, before it stops."
        checked={values.escalate_effort === 'on'}
        onChange={(on) =>
          setKey(
            'escalate-effort',
            on ? 'on' : 'off',
            on ? 'Give a task a last try with more effort?' : 'No last try with more effort?',
            on ? `On the strongest model, a task that failed is tried once more at the next effort the model takes. ${NEXT_DECISION}` : `On the strongest model, a task that used up its tries stops. ${NEXT_DECISION}`,
          )
        }
      />
      <SwitchRow
        label="Tests before a review"
        about="A try that fails the tests it touches goes back without a review."
        checked={values.pre_review_tests === 'on'}
        onChange={(on) => setKey('pre-review-tests', on ? 'on' : 'off', on ? 'Run the tests before each review?' : 'Stop running the tests before each review?', NEXT_TRY)}
      />
      {number(
        'timeout',
        'Time limit, in minutes',
        values.timeout === null ? 'For one call of a model. Now each has its own.' : 'For one call of a model. 0 turns it off.',
        minutesOf(values.timeout),
        secondsOf,
        (seconds) => (seconds === '0' ? 'Turn the time limit on model calls off?' : `Stop each model call after ${minutesOf(Number(seconds))} min?`),
        NEXT_TRY,
      )}
      {number(
        'verify-retries',
        'Failed checks again',
        "How often the run's checks run again when they fail, before forge believes them.",
        shown(values.verify_retries),
        countOf,
        (n) => (n === '0' ? 'Believe failed checks at once?' : `Run failed checks again up to ${n} ${n === '1' ? 'time' : 'times'}?`),
        'It counts from the next time the checks run.',
      )}
      {!controls.live && <SettingsNote>Tasks at once and Retries by itself can be changed while the run is at work.</SettingsNote>}
    </SettingsGroup>
  )
}

// NotStarted: the models and agents of the tasks that have not started, by difficulty. A change rewrites the plan's rows
// for those tasks; a started task keeps its model, which its own page changes.
function NotStarted({ controls, run, change }: Part) {
  const [open, setOpen] = useKept<string | null>(`tier-${run.key}`, null)
  const agents = useAgentList(run.key)
  const tiers = TIERS.map((name) => ({ name, tier: controls.tiers[name] })).filter((t) => t.tier && t.tier.pending > 0)
  const total = Object.keys(controls.tasks).length
  const pending = tiers.reduce((n, t) => n + t.tier.pending, 0)
  if (!tiers.length) return null
  return (
    <SettingsGroup id="run-models" title="Models of the tasks not started" about={`${pending} of ${total} ${pending === 1 ? 'has' : 'have'} not started. A task that has keeps its model.`}>
      {tiers.map(({ name, tier }) => {
        const names = [...new Set([...tier.agents.dwarf, ...tier.agents.qa])].filter((n) => n !== 'none')
        const editing = open === name
        return (
          <div key={name} className="border-b border-rule last:border-b-0">
            <SettingRow id={`tier-${run.key}-${name}`} label={`${TIER_NAME[name]} difficulty`} about={`${tier.pending} ${tier.pending === 1 ? 'task' : 'tasks'}${names.length ? `, with ${names.length === 1 ? 'agent' : 'agents'} ${list(names)}` : ''}`}>
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted-foreground">
                <Specs specs={tier.dwarf} /> reviewed by <Specs specs={tier.qa} />
              </span>
              <Button size="sm" variant="outline" aria-expanded={editing} aria-label={`Change the ${name} tasks`} onClick={() => setOpen(editing ? null : name)}>
                Change
              </Button>
            </SettingRow>
            {editing && (
              <div className="px-4 pb-3">
                <TierEditor controls={controls} run={run} tier={name} pending={tier.pending} agents={agents} change={change} current={{ dwarf: tier.dwarf, qa: tier.qa }} />
              </div>
            )}
          </div>
        )
      })}
    </SettingsGroup>
  )
}
