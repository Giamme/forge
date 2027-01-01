// What stays of a run (E14, boards 11 and 21). RunRecord is the last part of the run page's Controls: its retro, the
// notes for whoever goes on with it, where it lives and how it was made, a copy to share (one HTML file, as forge-ui
// exports it) and its end (`forge runs rm`: its dry run first, then the delete, each shown before it runs). Finish line
// is the same as a panel for a workspace, under how the run ended and what to do with it now.
import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { CopyKey } from '@/components/copy-key'
import { Fold } from '@/components/fold'
import { Reading } from '@/components/say'
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { ScrollPre } from '@/components/scroll-pre'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useAsk } from '@/lib/ask'
import { minutesOf } from '@/lib/controls'
import { reposText, working, type RunDetail } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { useAppStatus, useRun } from '@/lib/live'
import { removalWords, type Removal } from '@/lib/removal'
import { workOf } from '@/lib/runtotals'
import { runTitle } from '@/lib/runview'
import { saveDownload } from '@/lib/save'
import { countTasks } from '@/lib/status'
import { agoSaid, clock, dated, span, useNow } from '@/lib/time'
import { quoted } from '@/lib/words'
import { useCommands, usePickToDraw } from '@/workbench/context'
import { RunNext } from './run-next'
import { SettingRow, SettingsColumn, SettingsGroup } from './setting-parts'

const atWork = (run: RunDetail) => working(run) || !!run.scheduler?.live
const startedOn = dated({ dateStyle: 'medium', timeStyle: 'short' }) // 22 Dec 2026, 13:48

export default function FinishLinePanel() {
  const [picked] = usePickToDraw()
  const live = useRun(picked.run)
  const now = useNow(60_000)
  const run = live.value
  if (!run) return <Reading what="the run" error={live.error} />
  const busy = atWork(run)
  const { total, done } = countTasks(run)
  const took = workOf(run, now / 1000)
  const end = busy ? null : (run.timeline.ended ?? run.updated)
  const facts = [reposText(run), `${done} of ${total} done`, took === null ? null : span(took), end ? `ended ${clock(end, now)}` : null]
  return (
    <SettingsColumn key={run.key} slot="finish-line">
      <div className="flex flex-col gap-2">
        <div>
          <h2 className="m-0 text-panel text-ink-strong">{busy ? 'Still at work' : total > 0 && done === total ? 'Finished' : done ? 'Ended part done' : 'Ended before a task was done'}</h2>
          <p className="m-0 mt-0.5 mono-meta text-muted-foreground">{facts.filter(Boolean).join(' · ')}</p>
        </div>
        <RunNext runKey={run.key} />
      </div>
      <RunRecord run={run} />
    </SettingsColumn>
  )
}

// RunRecord is what stays of a run, and what to do with it.
export function RunRecord({ run }: { run: RunDetail }) {
  const commands = useCommands()
  const [exporting, setExporting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const id = useId()
  const busy = atWork(run)
  return (
    <SettingsGroup id="run-record" title="The run itself">
      {run.retro && (
        <Row>
          <Fold name="run-retro" title="Retro" meta={retroMeta(run.retro)} first>
            <Retro retro={run.retro} />
          </Fold>
        </Row>
      )}
      <Row>
        <Fold name="run-notes" title="Notes for the next session" meta={run.handoff?.notes_total || undefined} first={!!run.handoff?.notes.length}>
          <Notes run={run} />
        </Fold>
      </Row>
      <Row>
        <Fold name="run-facts" title="Where it lives, and how it was made">
          <Facts run={run} />
        </Fold>
      </Row>
      <SettingRow id={`${id}-export`} label="A copy to share" about="One HTML file that opens in any browser, without the app.">
        <Button size="sm" variant="outline" onClick={() => setExporting(true)}>
          Export
        </Button>
      </SettingRow>
      <SettingRow
        id={`${id}-delete`}
        label="Delete the run"
        about={busy ? 'It is at work: stop it first.' : 'Its files go, and what it taught forge stays. First you see what would go.'}
      >
        <Button size="sm" variant="destructive" disabled={busy} onClick={() => setDeleting(true)}>
          Delete
        </Button>
      </SettingRow>
      <ExportDialog run={run} open={exporting} onOpenChange={setExporting} />
      <DeleteDialog run={run} open={deleting} onOpenChange={setDeleting} onDeleted={() => commands.runDeleted(run.key)} />
    </SettingsGroup>
  )
}

const Row = ({ children }: { children: ReactNode }) => <div className="border-b border-rule px-4 py-2 last:border-b-0">{children}</div>

type RetroOf = NonNullable<RunDetail['retro']>

function retroMeta(retro: RetroOf): string {
  return `${retro.notes} ${retro.notes === 1 ? 'note' : 'notes'}`
}

function Retro({ retro }: { retro: RetroOf }) {
  const counts = [
    retro.user ? `${retro.user} for you to fix` : null,
    retro.forge ? `${retro.forge} for forge to fix` : null,
    retro.unsure ? `${retro.unsure} unsure` : null,
    retro.blocking ? `${retro.blocking} blocking` : null,
  ].filter(Boolean)
  return (
    <div className="flex flex-col gap-2">
      {counts.length > 0 && <p className="m-0 mono-meta text-muted-foreground">{counts.join(' · ')}</p>}
      {retro.text ? (
        <ScrollPre label="The retro's report" className="m-0 max-h-[360px] overflow-auto mono-code whitespace-pre-wrap text-ink">
          {retro.text}
        </ScrollPre>
      ) : (
        <p className="m-0 text-body text-ink-2">forge writes its report when the run ends.</p>
      )}
    </div>
  )
}

const APP = 'forge-dash' // this app, as forge names it when it drives a run

// Notes are what sessions leave for the next one that goes on with the run, and the way to leave one.
function Notes({ run }: { run: RunDetail }) {
  const ask = useAsk()
  const [text, setText] = useKept(`handoff:${run.key}`, '')
  const now = useNow(60_000)
  const field = useId()
  const handoff = run.handoff
  const driver = handoff?.driver && handoff.driver.harness !== APP ? handoff.driver : null
  const add = (event: FormEvent) => {
    event.preventDefault()
    const note = text.trim()
    if (!note) return
    ask({
      title: 'Leave this note for the next session?',
      text: 'The next session that goes on with this run reads it first.',
      action: 'Add note',
      request: { kind: 'handoff.note', run: run.key, text: note },
      closeOnDone: true,
      onDone: () => setText(''),
    })
  }
  return (
    <div className="flex flex-col gap-2.5">
      {driver && (
        <p className="m-0 text-body text-ink-2">
          {driver.harness} has driven this run since {clock(driver.since, now)}, and was last seen {agoSaid(now - driver.last_seen * 1000)}.{driver.stale ? ' Another session may take it over.' : ''}
        </p>
      )}
      {handoff && handoff.notes.length > 0 && (
        <ol aria-label="Notes, newest first" className="m-0 flex list-none flex-col gap-1.5 p-0">
          {handoff.notes.map((note, index) => (
            <li key={`${note.at ?? 0}:${index}`} className="flex gap-3 text-body">
              <span className="min-w-[38px] flex-none mono-meta whitespace-nowrap text-muted-foreground">{clock(note.at, now)}</span>
              <span className="min-w-0 flex-1 as-written text-ink">{note.text}</span>
              <span className="max-w-[90px] flex-none truncate mono-meta text-muted-foreground">{note.actor === 'ui' ? 'you' : note.actor}</span>
            </li>
          ))}
          {handoff.notes_total > handoff.notes.length && <li className="mono-meta text-muted-foreground">and {handoff.notes_total - handoff.notes.length} older, in handoff.notes.jsonl</li>}
        </ol>
      )}
      <form className="flex flex-col items-start gap-1.5" onSubmit={add}>
        <label htmlFor={field} className="sr-only">
          A note for the next session
        </label>
        <Textarea id={field} rows={2} maxLength={2000} placeholder="What the next session should know" value={text} onChange={(event) => setText(event.target.value)} />
        <Button type="submit" size="sm" variant="outline" disabled={!text.trim()}>
          Add note
        </Button>
      </form>
    </div>
  )
}

function Facts({ run }: { run: RunDetail }) {
  const status = useAppStatus()
  const s = run.settings
  const start = run.timeline.started ?? run.created
  const took = atWork(run) ? null : workOf(run, 0)
  const profile = s.profile ? `${s.profile.name}${s.profile.overridden.length ? `, with its own ${s.profile.overridden.join(', ')}` : ''}` : null
  type Fact = { name: string; value: string | null | undefined; copy?: string; code?: boolean }
  const where: Fact[] = run.repos?.length
    ? run.repos.flatMap(({ name, root, path, branch }) => [
        { name: `Repository ${name}`, value: root ?? path, copy: `the path of ${name}`, code: true },
        { name: `Branch of ${name}`, value: branch, code: true },
      ])
    : [
        { name: 'Repository', value: run.repo_root ?? run.repo, copy: 'the path of its repository', code: true },
        { name: 'Branch', value: run.repo_branch, code: true },
      ]
  const facts: Fact[] = [
    { name: 'Run', value: run.run_id ?? run.key, copy: 'its id', code: true },
    { name: 'Folder', value: run.path, copy: 'the path of its folder', code: true },
    ...where,
    { name: 'Started', value: start ? startedOn(start * 1000) : null },
    { name: 'Took', value: took === null ? null : span(took) },
    { name: 'Profile', value: profile },
    { name: 'Reviews block from', value: s.qa_threshold },
    { name: 'Time limit', value: s.timeout === null ? null : `${minutesOf(s.timeout)} min` },
    { name: 'Tasks at once', value: s.max_parallel === null ? null : String(s.max_parallel) },
    { name: 'Final review by', value: s.final_qa, code: true },
    { name: 'forge', value: status?.forge.version ?? null },
  ]
  return (
    <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-6 gap-y-1">
      {facts.map(({ name, value, copy, code }) =>
        value ? (
          <div key={name} className="contents">
            <dt className="text-body text-muted-foreground">{name}</dt>
            <dd className={`m-0 min-w-0 [overflow-wrap:anywhere] text-ink ${code ? 'mono-code' : 'text-body'}`}>
              {value}
              {copy && <CopyKey text={value} what={copy} className="-my-1.5 ml-1" />}
            </dd>
          </div>
        ) : null,
      )}
    </dl>
  )
}

function Check({ id, label, help, checked, onChange }: { id: string; label: string; help: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex items-start gap-2">
      <input id={id} type="checkbox" className="mt-[3px] accent-route" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <label htmlFor={id} className="flex flex-col gap-0.5">
        <span className="text-[13px] text-ink-strong">{label}</span>
        <span className="text-[12px] text-muted-foreground">{help}</span>
      </label>
    </div>
  )
}

// ExportDialog: the run as one HTML file, forge-ui's export. Texts and full paths stay out unless asked
// for: an export is made to be passed on.
function ExportDialog({ run, open, onOpenChange }: { run: RunDetail; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [texts, setTexts] = useState(false)
  const [hide, setHide] = useState(true)
  const [busy, setBusy] = useState(false)
  const href = `/api/runs/${encodeURIComponent(run.key)}/export?texts=${texts ? 1 : 0}&paths=${hide ? 0 : 1}`
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="w-[min(460px,calc(100%-32px))]">
        <AlertDialogBody>
          <AlertDialogTitle>Export this run</AlertDialogTitle>
          <AlertDialogDescription>
            One HTML file that opens in any browser, without the app: the goal, the tasks, their models and times, and each finding’s headline.
            For its 3D map it loads three.js from cdn.jsdelivr.net and sends nothing of the run; without a network it shows the run in 2D.
          </AlertDialogDescription>
          <Check
            id={`export-texts-${run.key}`}
            label="With prompts, reports, logs and diffs"
            help="They can hold code, secrets and private notes."
            checked={texts}
            onChange={setTexts}
          />
          <Check
            id={`export-paths-${run.key}`}
            label="Hide local paths"
            help="Paths on this machine keep only their last folder or file name."
            checked={hide}
            onChange={setHide}
          />
          {texts && <p className="m-0 text-[12px] text-warn-ink">Share this file only with people who may read this repository’s code.</p>}
        </AlertDialogBody>
        <AlertDialogFooter>
          <Button
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={async () => {
              setBusy(true)
              const saved = await saveDownload(href)
              setBusy(false)
              if (saved) onOpenChange(false)
            }}
          >
            {busy ? 'Exporting…' : 'Export'}
          </Button>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function Removed({ words }: { words: Removal }) {
  return (
    <>
      <p className="m-0">{words.text}</p>
      {words.lost && <p className="m-0 mt-1 text-alert-ink">{words.lost}</p>}
    </>
  )
}

// DeleteDialog: the choices of a delete. Its key hands them to the confirm dialog, which runs the dry run
// first and shows what would go, and runs the delete, with the same choices, only once asked again.
function DeleteDialog({
  run,
  open,
  onOpenChange,
  onDeleted,
}: {
  run: RunDetail
  open: boolean
  onOpenChange: (open: boolean) => void
  onDeleted: () => void
}) {
  const ask = useAsk()
  const [archive, setArchive] = useState(true)
  const [worktrees, setWorktrees] = useState(false)
  const [branches, setBranches] = useState(false)
  const dryRun = () => {
    onOpenChange(false)
    ask({
      title: 'Delete this run?',
      text: `${quoted(runTitle(run))}. What it taught forge stays.`,
      action: 'Delete',
      request: { kind: 'runs.rm', run: run.key, archive, worktrees, branches },
      dryRun: 'now',
      destructive: true,
      closeOnDone: true, // the run is gone from the page, and from every list
      summary: (state) => {
        const words = state.dry_run ? removalWords(state.output.map((part) => part.text).join(''), { archive, worktrees, branches }) : null
        return words && <Removed words={words} />
      },
      onDone: onDeleted,
    })
  }
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="w-[min(460px,calc(100%-32px))]">
        <AlertDialogBody>
          <AlertDialogTitle>Delete this run?</AlertDialogTitle>
          <AlertDialogDescription>
            First a dry run shows what would go; nothing is deleted until you confirm after it.
          </AlertDialogDescription>
          <Check
            id={`rm-archive-${run.key}`}
            label="Keep an archive"
            help="The transcripts and run files go to forge's archive first. Without it they are lost for good."
            checked={archive}
            onChange={setArchive}
          />
          <Check
            id={`rm-worktrees-${run.key}`}
            label="Remove its worktrees"
            help="The run's clean worktrees go too; one with changes is kept."
            checked={worktrees}
            onChange={setWorktrees}
          />
          <Check
            id={`rm-branches-${run.key}`}
            label="Delete its branches"
            help="The branches its tasks worked on that no worktree has checked out, merged or not."
            checked={branches}
            onChange={setBranches}
          />
        </AlertDialogBody>
        <AlertDialogFooter>
          <Button onClick={dryRun}>Dry run</Button>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
