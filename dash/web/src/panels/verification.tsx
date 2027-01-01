// Verification (E7, board 11 right): how the selected run's verification went, as forge-ui follows it. The checks run on
// the run's own work, and again on the user's branch and that work together as it is taken in: a switch shows either,
// and those that keep the run out of the branch come first.
// The failing tests first, each marked new or known to fail before the run, with the lines of its lane's
// log that name it one click away; then every lane with its state, its time, its command, its counts and
// its reruns, and its output (the whole log or one run's) one click away; a single command's step, last
// line and output. While it runs, each running lane's step and last line, and the silence past five
// minutes. forge-ui's verification view model (verifyview.js) words and counts it, loaded as it is.
// A run in several repositories has checks in each, one section for every one of them.
import { useEffect, useId, useRef, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import type { LampState } from '@/components/forge/states'
import { Strip } from '@/components/forge/strip'
import { Reading } from '@/components/say'
import { ScrollPre } from '@/components/scroll-pre'
import { WordKey } from '@/components/word-key'
import { Button, buttonVariants } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { useFollowEnd } from '@/lib/follow-end'
import { useConfigProject } from '@/lib/config'
import { repoOf, type RunDetail, type TakeIn, type Verification, type VerificationLane } from '@/lib/forge'
import { settingAddress } from '@/lib/settings'
import { useFollow, useRead, useRun } from '@/lib/live'
import { lastTry } from '@/lib/next'
import { sameFolder, useProjects } from '@/lib/projects'
import { triedText } from '@/lib/run-repos'
import { taskLook } from '@/lib/status'
import { agoSaid, duration, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { listed, lower } from '@/lib/words'
import {
  useVerifyView,
  VerificationLines,
  VerificationLog,
  type FailingEntry,
  type LaneView,
  type LogLane,
  type VerifyModel,
  type VerifyView,
  type Within,
} from '@/lib/verification'
import { useCommands, usePickToDraw } from '@/workbench/context'
import { EnvironmentBanner } from './environment-banner'
import { AddressLink } from './home-parts'

const LANE: Record<string, { lamp: LampState; word: string }> = {
  waiting: { lamp: 'off', word: 'Waiting' },
  running: { lamp: 'amber', word: 'Running' },
  pass: { lamp: 'green', word: 'Passed' },
  fail: { lamp: 'red', word: 'Failed' },
  flaky: { lamp: 'hollow-green', word: 'Passed on a rerun' },
  known: { lamp: 'hollow-amber', word: 'Failed, known failures only' },
  skipped: { lamp: 'off', word: 'Skipped' },
  interrupted: { lamp: 'hollow-red', word: 'Interrupted' },
}

// How the checks ended other than with a pass or a fail.
const OTHER: Record<string, { lamp: LampState; word: string }> = {
  INTERRUPTED: { lamp: 'hollow-amber', word: 'Stopped' },
  UNVERIFIED: { lamp: 'off', word: 'No checks to run' },
}

export default function VerificationPanel() {
  const [picked] = usePickToDraw()
  const live = useRun(picked.run)
  const verify = useVerifyView()
  const run = live.value
  if (!run) return <Reading what="the run" error={live.error} />
  if (!verify.module) return <Reading what="the checks" failure={verify.failure} />
  return <RunVerification run={run} view={verify.module} />
}

// ran says whether there is anything to show of these checks: forge ends a run that names none as UNVERIFIED.
const ran = (v: Verification | null | undefined): v is Verification => !!v && !!(v.state || v.status) && !(v.status === 'UNVERIFIED' && v.state !== 'running' && !v.command && !v.lanes?.length)

// Logs are where the output of the checks shown is: the run's own, or those of a try to take it in.
interface Logs {
  run: RunDetail
  view: VerifyView
  within?: string | Within
}

// Own are the checks of one repository, or of the only one, which needs no name.
interface Own {
  repo?: string
  v: Verification | null | undefined
}

// eachOf are the checks of a run, or of a try to take it in, by repository: those that fail come first, then those at work.
function eachOf(all: Verification | null | undefined, repos: { name: string; v: Verification | null | undefined }[] | undefined): Own[] {
  if (!repos?.length) return [{ v: all }]
  const rank = ({ v }: Own) => (v?.status === 'FAIL' ? 0 : v?.state === 'running' ? 1 : 2)
  return repos.map(({ name, v }) => ({ repo: name, v })).sort((a, b) => rank(a) - rank(b))
}

function RunVerification({ run, view }: { run: RunDetail; view: VerifyView }) {
  const last = lastTry(run)
  const tried = last && ran(last.checks) ? last : null
  const own = ran(run.verification) ? run.verification : null
  // What a person picked holds for this try. Another run, or its next try, begins with what matters there: those that keep
  // the run out of the branch come first.
  const [picked, setPicked] = useState<{ of: string; show: 'own' | 'together' } | null>(null)
  const first = tried && (!own || tried.state === 'checks' || tried.checks?.state === 'running') ? 'together' : 'own'
  const together = tried && (picked?.of === tried.name ? picked.show : first) === 'together' ? tried : null
  const shown = together ?? (own ? null : tried)
  const v = shown ? shown.checks : own
  const each = shown
    ? eachOf(v, shown.repos?.map(({ name, checks }) => ({ name, v: checks })))
    : eachOf(v, run.repos?.filter((repo) => repo.changed).map(({ name, verification }) => ({ name, v: verification })))
  const branch = tried && triedText({ ...tried, repo: null })
  return (
    <div data-slot="verification" className="flex h-full min-h-0 flex-col overflow-auto">
      <EnvironmentBanner run={run} />
      {own && tried && (
        <div role="group" aria-label="Which checks" className="flex flex-wrap items-center gap-1 border-b border-rule px-3 py-1.5">
          <Button size="sm" variant="ghost" aria-pressed={!!together} onClick={() => setPicked({ of: tried.name, show: 'together' })} className="max-w-full">
            <span className="truncate">{branch ? `With ${branch}` : tried.repos ? 'With your branches' : 'With your branch'}</span>
          </Button>
          <Button size="sm" variant="ghost" aria-pressed={!together} onClick={() => setPicked({ of: tried.name, show: 'own' })}>
            This run alone
          </Button>
        </div>
      )}
      {v ? each.map((one) => <OfRepo key={`${together?.name ?? ''} ${one.repo ?? ''}`} own={one} logs={{ run, view }} tried={together} />) : <NotVerified run={run} />}
    </div>
  )
}

// OfRepo is the checks of a run, or of one of its repositories under its name.
function OfRepo({ own: { repo, v }, logs, tried }: { own: Own; logs: Logs; tried: TakeIn | null }) {
  if (!repo) return v && <Checks logs={{ ...logs, within: tried?.name }} v={v} tried={tried} />
  const branch = tried?.repos?.find((one) => one.name === repo)?.branch
  const none = v?.status === 'UNVERIFIED'
  return (
    <section aria-label={`Checks of ${repo}`} data-repo={repo} className="flex-none not-first:border-t-4 not-first:border-rule">
      {ran(v) ? (
        <Checks logs={{ ...logs, within: { try: tried?.name, repo } }} v={v} tried={tried && { ...tried, branch: branch ?? null }} repo={repo} />
      ) : (
        <p className="m-0 flex items-center gap-2 border-b border-rule px-3 py-2.5 text-body text-ink-2">
          <Lamp state="off" decorative />
          <span className="font-semibold text-ink-strong">{repo}</span>
          {none ? 'has no checks to run.' : 'was not checked yet.'}
        </p>
      )}
    </section>
  )
}

// tookOf is how long the checks took: from the first of their lanes to the last, or the runs of a single command.
function tookOf(v: Verification): number | null {
  const lanes = (v.lanes ?? []).flatMap((lane) => (lane.started !== null && lane.ended !== null ? [[lane.started, lane.ended]] : []))
  if (lanes.length) return Math.max(...lanes.map(([, end]) => end)) - Math.min(...lanes.map(([start]) => start))
  const runs = (v.runs ?? []).flatMap((r) => r.duration_s ?? [])
  return runs.length ? runs.reduce((sum, took) => sum + took, 0) : null
}

function Checks({ logs, v, tried, repo }: { logs: Logs; v: Verification; tried: TakeIn | null; repo?: string }) {
  const { run, view } = logs
  const running = v.state === 'running'
  const now = useNow(running ? 1000 : 60_000) / 1000
  const model = view.model(v, now)
  // What is open: a lane's output (test null) or the log around a failing test of it.
  const [open, setOpen] = useState<{ lane: string; test: string | null } | null>(null)
  const failingId = useId()
  if (!model) return <NotVerified run={run} />
  const lanes = v.lanes ?? []
  const reruns = lanes.reduce((n, lane) => n + lane.runs.filter((r) => r.kind === 'rerun').length, 0)
  const last = tried ? tookOf(v) : run.timeline.verifications.reduce<number | null>((t, e) => (e.duration_s !== null && e.repo === repo ? e.duration_s : t), null)
  const head = model.running
    ? { lamp: 'amber' as const, word: 'Running' }
    : model.failed
      ? { lamp: 'red' as const, word: 'Failed' }
      : model.passed
        ? { lamp: 'green' as const, word: 'Passed' }
        : (OTHER[v.status ?? ''] ?? { lamp: 'off' as const, word: 'Not run' })
  const fresh = model.groups.reduce((n, g) => n + g.fresh, 0)
  const known = model.groups.reduce((n, g) => n + g.known, 0)
  return (
    <>
      <div className="flex flex-col gap-0.5 border-b border-rule px-3 py-2.5">
        <div className="flex items-center gap-2">
          <Lamp state={head.lamp} label={head.word} pulse={model.running} />
          <h2 className="m-0 min-w-0 flex-1 truncate text-[15px] font-semibold text-ink-strong">{repo ? `${repo}: ${lower(head.word)}` : head.word}</h2>
          <span className="mono-meta text-muted-foreground">{model.live?.elapsed ?? (last !== null ? duration(last) : '')}</span>
        </div>
        {tried && (
          <p className="m-0 pl-[17px] text-[13px] text-ink">
            On {tried.branch ?? 'your branch'} and this run together, {agoSaid((now - tried.at) * 1000)}.
          </p>
        )}
        <div className="pl-[17px] mono-meta text-muted-foreground">
          {model.mode === 'lanes'
            ? [`${lanes.length} ${lanes.length === 1 ? 'lane' : 'lanes'}`, reruns ? `${reruns} ${reruns === 1 ? 'rerun' : 'reruns'}` : null].filter(Boolean).join(' · ')
            : <span className="font-mono whitespace-pre-wrap [overflow-wrap:anywhere]">{v.command?.trim()}</span>}
        </div>
        {model.mutated && <p className="m-0 mt-1 pl-[17px] mono-meta text-warn-ink">The checkout changed under the verification: forge skipped the reruns after it.</p>}
        {model.flaky.length > 0 && <p className="m-0 mt-1 pl-[17px] mono-meta text-warn-ink">Flaky, passed on a rerun: {model.flaky.join(', ')}.</p>}
        {model.known.length > 0 && <p className="m-0 mt-1 pl-[17px] mono-meta text-muted-foreground">Known failures only: {model.known.join(', ')}.</p>}
      </div>
      {model.mode === 'single' ? (
        <SingleCommand logs={logs} v={v} model={model} />
      ) : (
        <>
          {model.groups.length > 0 && (
            <section aria-labelledby={failingId} className="border-b border-rule px-3 py-2.5">
              <h3 id={failingId} className="m-0 mb-1.5 label-small text-muted-foreground">
                Failing tests · {[fresh ? `${fresh} new` : null, known ? `${known} known` : null].filter(Boolean).join(' · ')}
              </h3>
              <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                {model.groups.flatMap((group) =>
                  [...group.entries]
                    .sort((a, b) => (a.badge === b.badge ? 0 : a.badge === 'new' ? -1 : 1))
                    .map((entry, i) => {
                      const test = `${entry.name}#${i}`
                      const shown = open?.lane === group.lane && open.test === test
                      return (
                        <li key={test}>
                          <FailingTestRow lane={group.lane} entry={entry} open={shown} onOpen={(on) => setOpen(on ? { lane: group.lane, test } : null)} />
                          {shown && <LogAround logs={logs} lane={group.lane} line={entry.log_line} />}
                        </li>
                      )
                    }),
                )}
              </ul>
            </section>
          )}
          {model.reportless.length > 0 && (
            <p className="m-0 border-b border-rule px-3 py-2 mono-meta text-muted-foreground">
              Failed without a test report, so only its output says why: {model.reportless.join(', ')}.
            </p>
          )}
          <section aria-label="Lanes">
            {model.lanes.map((row) => {
              const lane = lanes.find((l) => l.name === row.name)
              const shown = open?.lane === row.name && open.test === null
              return (
                <div key={row.name} className="border-b border-rule">
                  <LaneRow row={row} lane={lane} open={shown} onOpen={(on) => setOpen(on ? { lane: row.name, test: null } : null)} />
                  {shown && lane && <LaneOutput logs={logs} lane={lane} />}
                </div>
              )
            })}
          </section>
        </>
      )}
    </>
  )
}

// NotVerified says why there is nothing here yet, and how far the run is from it; of a project with no checks, how it
// gets some.
function NotVerified({ run }: { run: RunDetail }) {
  const [projects] = useProjects()
  const [, showProject] = useConfigProject()
  const store = useCommands()
  const merged = run.tasks.filter((task) => task.status === 'MERGED').length
  const total = run.tasks.length
  const left = total - merged
  if (run.kind === 'solo') {
    return (
      <Empty>
        <EmptyIcon name="check" />
        <EmptyTitle>No checks of its own</EmptyTitle>
        <EmptyDescription>A run of one task ends with its review. Its session has the tests that its dwarf ran.</EmptyDescription>
      </Empty>
    )
  }
  if (total > 0 && left === 0) {
    const project = projects.value?.projects.find((p) => sameFolder(p.root, repoOf(run)))
    const each = run.repos?.filter((repo) => repo.changed).map((repo) => repo.name) ?? []
    return (
      <Empty>
        <EmptyIcon name="check" />
        <EmptyTitle>This run was not verified</EmptyTitle>
        <EmptyDescription>
          {each.length > 1 ? `${listed(each)} name no checks. Give each a verify command` : 'Its project named no checks. Give it a verify command'}, such as the one that runs its tests: forge then runs it on every finished run, and once more together with your branch before the run goes in.
        </EmptyDescription>
        <EmptyContent>
          <AddressLink
            href={settingAddress('forge', 'Verify command')}
            onOpen={() => {
              if (project) showProject(project.id)
              store.go(settingAddress('forge', 'Verify command'))
            }}
            className={cn(buttonVariants({ variant: 'outline' }), 'hover:no-underline')}
          >
            Set its verify command
          </AddressLink>
        </EmptyContent>
      </Empty>
    )
  }
  return (
    <Empty>
      <EmptyIcon name="check" />
      <EmptyTitle>Not verified yet</EmptyTitle>
      <EmptyDescription>
        forge checks the whole run once every task has merged. {total > 0 && `${merged} of ${total} have, ${left} to go.`}
      </EmptyDescription>
      {total > 0 && <Strip tasks={run.tasks.map((task) => taskLook(task).lamp)} room={220} />}
    </Empty>
  )
}

function FailingTestRow({ lane, entry, open, onOpen }: { lane: string; entry: FailingEntry; open: boolean; onOpen: (on: boolean) => void }) {
  const known = entry.badge === 'known'
  const log = entry.log_line !== null ? `log, line ${entry.log_line}` : 'lane output'
  return (
    <div className="flex items-start gap-2">
      <Lamp state={known ? 'hollow-amber' : 'red'} label={known ? 'known' : 'new'} className="mt-1" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-mono text-[12.5px] [overflow-wrap:anywhere] text-ink-strong">{entry.name}</span>
        {entry.message && <span className="text-[13px] [overflow-wrap:anywhere] text-ink-2">{entry.message}</span>}
        <span className="flex flex-wrap items-center gap-x-1.5 mono-meta text-muted-foreground">
          <span>{known ? 'known to fail before this run' : 'new in this run'}</span>
          <span>· {lane}</span>
          {entry.file && <span>· {entry.file}</span>}
          <span>·</span>
          <WordKey aria-expanded={open} onClick={() => onOpen(!open)} className="mono-meta" aria-label={`${log}: ${entry.name}`}>
            {log}
          </WordKey>
        </span>
        {entry.excerpt && (
          <details>
            <summary className="cursor-pointer mono-meta text-muted-foreground">What it printed</summary>
            <ScrollPre label="What it printed" className="m-0 mt-1 max-h-48 overflow-auto rounded-small bg-field p-2 font-mono text-[12px] whitespace-pre-wrap text-ink-2">
              {entry.excerpt}
            </ScrollPre>
          </details>
        )}
      </div>
    </div>
  )
}

function LaneRow({ row, lane, open, onOpen }: { row: LaneView; lane: VerificationLane | undefined; open: boolean; onOpen: (on: boolean) => void }) {
  const look = LANE[row.state] ?? { lamp: 'off' as const, word: row.state }
  const words = [row.state === 'pass' && lane && lane.runs.length > 1 ? `Passed on run ${lane.runs.length}` : look.word, row.counts, row.runs].filter(Boolean)
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={() => onOpen(!open)}
      className={cn(
        'flex w-full cursor-pointer flex-col gap-0.5 border-0 bg-transparent px-3 py-2 text-left outline-none hover:bg-module-2 focus-visible:bg-module-2 focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-inset',
        open && 'bg-module-2',
      )}
    >
      <span className="flex w-full items-center gap-2">
        <Lamp state={look.lamp} label={look.word} pulse={row.running} />
        <span className="flex-1 text-[14px] font-semibold text-ink-strong">{row.name}</span>
        {row.labels.length > 0 && <span className="mono-meta text-muted-foreground">{row.labels.join(' · ')}</span>}
        <span className="mono-meta text-muted-foreground">{row.time}</span>
      </span>
      {lane?.command && <span className="pl-[17px] font-mono text-[12px] [overflow-wrap:anywhere] text-muted-foreground">{lane.command}</span>}
      <span className="pl-[17px] text-[13px] text-ink">{words.join(' · ')}</span>
      {row.running && (row.step || row.last_line) && (
        <span className="pl-[17px] font-mono text-[12px] [overflow-wrap:anywhere] text-ink-2">
          {[row.step ? `step ${row.step}` : null, row.last_line].filter(Boolean).join(' · ')}
        </span>
      )}
      {row.idle && <span className="pl-[17px] mono-meta text-warn-ink">{row.idle}</span>}
    </button>
  )
}

// LaneOutput is a lane's output: its whole log, or one run's when it ran more than once.
function LaneOutput({ logs: { run, view, within }, lane }: { logs: Logs; lane: VerificationLane }) {
  const [k, setK] = useState<number | null>(null)
  const running = lane.state === 'running'
  return (
    <div className="flex flex-col gap-1.5 px-3 pb-2.5">
      {lane.runs.length > 1 && (
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label={`Which output of ${lane.name}`}>
          <Button size="sm" variant="ghost" aria-pressed={k === null} onClick={() => setK(null)}>
            Whole log
          </Button>
          {lane.runs.map((r) => (
            <Button key={r.k} size="sm" variant="ghost" aria-pressed={k === r.k} onClick={() => setK(r.k)}>
              {r.kind === 'rerun' ? `Rerun ${r.k - 1}` : `Run ${r.k}`}
              {r.exit !== null ? ` · exit ${r.exit}` : ''}
            </Button>
          ))}
        </div>
      )}
      <LogTail path={view.logPath(run.key, lane.name, k, within)} view={view} follow={running && k === null} version={run.updated} label={`Output of ${lane.name}`} />
    </div>
  )
}

function SingleCommand({ logs: { run, view, within }, v, model }: { logs: Logs; v: Verification; model: VerifyModel }) {
  const retried = (v.runs ?? []).some((r) => r.kind === 'rerun' && !r.lane)
  const [which, setWhich] = useState<LogLane>(null)
  const liveRetry = v.live?.log === 'verification.retry.log'
  return (
    <div className="flex flex-col gap-2 px-3 py-2.5">
      {model.live && (
        <p className="m-0 font-mono text-[12px] [overflow-wrap:anywhere] text-ink-2">
          {[model.live.step ? `step ${model.live.step}${model.live.stepElapsed ? ` · ${model.live.stepElapsed}` : ''}` : null, model.live.last_line].filter(Boolean).join(' · ')}
        </p>
      )}
      {model.live?.idle && <p className="m-0 mono-meta text-warn-ink">{model.live.idle}</p>}
      {model.endStep && <p className="m-0 text-[13px] text-ink">It ended in step {model.endStep}.</p>}
      {retried && (
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Output">
          <Button size="sm" variant="ghost" aria-pressed={which === null} onClick={() => setWhich(null)}>
            The run
          </Button>
          <Button size="sm" variant="ghost" aria-pressed={which !== null} onClick={() => setWhich(view.RETRY)}>
            The rerun
          </Button>
        </div>
      )}
      <LogTail
        path={view.logPath(run.key, which, null, within)}
        view={view}
        follow={model.running && (which === null) !== liveRetry}
        version={run.updated}
        label={which === null ? 'Output' : "The rerun's output"}
      />
    </div>
  )
}

// LogTail is a log's last 64 KB, numbered when forge-ui counted its lines; followed while it is written,
// at its end, where the newest output is.
function LogTail({ path, view, follow, version, label }: { path: string; view: VerifyView; follow: boolean; version: unknown; label: string }) {
  const log = useFollow(path, VerificationLog, follow ? 2000 : null, version)
  const box = useRef<HTMLPreElement>(null)
  const lines = log.value ? view.tailLines(log.value) : []
  const { log: following } = useFollowEnd(box, path, lines.length, lines.length > 0)
  if (!log.value) {
    return <Reading what="the log" error={log.error} className="p-0" />
  }
  if (!lines.length) return <p className="m-0 mono-meta text-muted-foreground">Nothing in this log yet.</p>
  return (
    <>
      {log.value.truncated && <span className="mono-meta text-muted-foreground">Its last 64 KB, of {log.value.name}.</span>}
      <pre ref={box} aria-label={label} tabIndex={0} data-scroll-key={path} {...following} className="m-0 max-h-72 overflow-auto rounded-small bg-field py-1.5 font-mono text-[12px] leading-[18px] text-ink-2">
        {lines.map((line, i) => (
          <div key={i} className="flex">
            <span aria-hidden className="w-12 flex-none pr-2 text-right text-muted-foreground select-none">{line.n ?? ''}</span>
            <span className="min-w-0 flex-1 pr-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{line.text}</span>
          </div>
        ))}
      </pre>
    </>
  )
}

// LogAround is a lane's log around the line that first names a failing test, that line marked; a test
// no line names gets the lane's output instead.
function LogAround({ logs: { run, view, within }, lane, line }: { logs: Logs; lane: string; line: number | null }) {
  const [lines] = useRead(line !== null ? view.linesPath(run.key, lane, line, within) : null, VerificationLines, run.updated)
  const box = useRef<HTMLPreElement>(null)
  const got = lines.value
  useEffect(() => {
    const mark = box.current?.querySelector<HTMLElement>('[aria-current="true"]')
    if (box.current && mark) box.current.scrollTop = Math.max(0, mark.offsetTop - 40)
  }, [got])
  if (line === null) {
    return (
      <div className="mt-1.5 ml-5">
        <p className="m-0 mb-1 mono-meta text-muted-foreground">No line of the log names this test: here is the lane's output.</p>
        <LogTail path={view.logPath(run.key, lane, null, within)} view={view} follow={false} version={run.updated} label={`Output of ${lane}`} />
      </div>
    )
  }
  if (!got) {
    return (
      <Reading what="the log" error={lines.error} className="mt-1.5 ml-5 p-0" />
    )
  }
  if (!got.lines.length) return <p className="m-0 mt-1.5 ml-5 mono-meta text-muted-foreground">The log ends before line {line}.</p>
  return (
    <pre
      ref={box}
      aria-label={`${got.name} from line ${got.first_line}`}
      tabIndex={0}
      className="m-0 mt-1.5 ml-5 max-h-72 overflow-auto rounded-small bg-field py-1.5 font-mono text-[12px] leading-[18px] text-ink-2"
    >
      {got.lines.map((text, i) => {
        const n = got.first_line + i
        return (
          <div key={n} aria-current={n === line || undefined} className={cn('flex', n === line && 'bg-module-2 text-ink-strong shadow-[inset_0_0_0_1px_var(--color-lamp-red)]')}>
            <span aria-hidden className="w-12 flex-none pr-2 text-right text-muted-foreground select-none">{n}</span>
            <span className="min-w-0 flex-1 pr-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</span>
          </div>
        )
      })}
    </pre>
  )
}
