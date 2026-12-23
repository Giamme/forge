// Finish line (E14, boards 11 and 21): what a user does with a run once it is over. How it ended; three
// readings (integration, verification, final review); and the keys: Retro (its report and notes), Handoff
// (who drives it, the notes left for the next session, and a new note), Details (its folder, repository,
// settings and forge's version), Export (one HTML file, as forge-ui exports it) and Delete (`forge runs
// rm`: its dry run first, then the delete, each shown before it runs). One of the first three is open from
// the start: the retro of a run that has one, else the notes left for the next session, else the details.
import { useState, type FormEvent, type ReactNode } from 'react'
import { Lamp } from '@/components/forge/lamp'
import type { LampState } from '@/components/forge/states'
import { KeyValue } from '@/components/key-value'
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
import { repoName, repoOf, working, type RunDetail } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { useAppStatus, useRun } from '@/lib/live'
import { runTitle } from '@/lib/runview'
import { saveDownload } from '@/lib/save'
import { clock, span, useNow } from '@/lib/time'
import { useCommands, usePickToDraw } from '@/workbench/context'
import { Note } from './controls-parts'

type Part = 'retro' | 'handoff' | 'details'

const partOf = (run: RunDetail): Part => (run.retro ? 'retro' : run.handoff?.notes.length ? 'handoff' : 'details')

export default function FinishLinePanel() {
  const [picked] = usePickToDraw()
  const commands = useCommands()
  const live = useRun(picked.run)
  // null until the user opens or closes one
  const [chosen, setChosen] = useKept<Part | 'none' | null>(`finish:${picked.run}`, null)
  const [exporting, setExporting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const now = useNow(60_000)
  const run = live.value
  if (!run) return <Note busy={live.loading}>{live.error ? `forge could not read this run: ${live.error}.` : 'Reading the run.'}</Note>
  const busy = working(run) || !!run.scheduler?.live
  const merged = run.tasks.filter((t) => t.status === 'MERGED').length
  const total = run.tasks.length
  const start = run.timeline.started ?? run.created
  const end = busy ? now / 1000 : (run.timeline.ended ?? run.updated)
  const part = chosen === null ? partOf(run) : chosen === 'none' ? null : chosen
  const toggle = (next: Part) => setChosen(part === next ? 'none' : next)
  return (
    <div data-slot="finish-line" className="flex h-full min-h-0 flex-col overflow-auto">
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 px-3.5 pt-3 pb-2.5">
        <div className="min-w-0 flex-[1_1_300px]">
          <h2 className="m-0 text-[15px] leading-5 font-semibold text-ink-strong">
            {busy ? 'Still at work' : total > 0 && merged === total ? 'Finished' : merged ? 'Ended part done' : 'Ended before a task merged'}
          </h2>
          <div className="mt-0.5 mono-meta text-muted-foreground">
            {[
              repoName(repoOf(run)),
              `${merged} of ${total} merged`,
              start && end ? span(end - start) : null,
              !busy && end ? `ended ${clock(end, now)}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <PartKey part="retro" open={part} onClick={toggle}>
            Retro
          </PartKey>
          <PartKey part="handoff" open={part} onClick={toggle}>
            Handoff
          </PartKey>
          <PartKey part="details" open={part} onClick={toggle}>
            Details
          </PartKey>
          <Button size="sm" variant="outline" onClick={() => setExporting(true)}>
            Export
          </Button>
          <Button
            size="sm"
            variant="destructive"
            disabled={busy}
            title={busy ? 'The run is at work: stop it before you delete it' : 'Delete this run, after a dry run'}
            onClick={() => setDeleting(true)}
          >
            Delete
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-stretch gap-1.5 px-3.5 pb-3">
        <Integration run={run} merged={merged} />
        <Verification run={run} />
        <FinalReview run={run} />
      </div>
      {part === 'retro' && <RetroPart run={run} />}
      {part === 'handoff' && <HandoffPart run={run} now={now} />}
      {part === 'details' && <DetailsPart run={run} />}
      <ExportDialog run={run} open={exporting} onOpenChange={setExporting} />
      <DeleteDialog run={run} open={deleting} onOpenChange={setDeleting} onDeleted={() => commands.runDeleted(run.key)} />
    </div>
  )
}

function PartKey({ part, open, onClick, children }: { part: Part; open: Part | null; onClick: (part: Part) => void; children: ReactNode }) {
  return (
    // aria-controls only names a part that is on the page: a closed part is not rendered.
    <Button
      size="sm"
      variant="outline"
      aria-expanded={open === part}
      aria-controls={open === part ? `finish-${part}` : undefined}
      onClick={() => onClick(part)}
    >
      {children}
    </Button>
  )
}

function Reading({ lamp, name, value, detail }: { lamp: LampState; name: string; value: string; detail?: string | null }) {
  return (
    <div className="flex min-w-0 flex-[1_1_150px] flex-col gap-0.5 rounded-small border border-rule bg-module-2 px-3 py-2">
      <div className="flex items-center gap-[7px]">
        <Lamp state={lamp} decorative />
        <span className="label-small text-muted-foreground">{name}</span>
      </div>
      <div className="text-[15px] leading-5 font-semibold text-ink-strong">{value}</div>
      {detail && <div className="truncate mono-meta text-muted-foreground">{detail}</div>}
    </div>
  )
}

const FAILED = new Set(['FAIL', 'ERROR', 'CONFLICT', 'TIMEOUT', 'BLOCKED', 'INCOMPLETE', 'CUTOFF'])

function Integration({ run, merged }: { run: RunDetail; merged: number }) {
  const total = run.tasks.length
  const failed = run.tasks.filter((t) => FAILED.has(t.status)).length
  const lamp: LampState = total > 0 && merged === total ? 'green' : failed ? 'red' : working(run) ? 'amber' : 'off'
  const value = total > 0 && merged === total ? 'Every task merged' : `${merged} of ${total} merged`
  const detail = [failed ? `${failed} failed` : null, run.repo_branch ? `into ${run.repo_branch}` : null].filter(Boolean).join(' · ')
  return <Reading lamp={lamp} name="Integration" value={value} detail={detail} />
}

const VERIFIED: Record<string, [LampState, string]> = {
  PASS: ['green', 'Passed'],
  FAIL: ['red', 'Failed'],
  RUNNING: ['amber', 'Running'],
  ERROR: ['red', 'Error'],
}

function Verification({ run }: { run: RunDetail }) {
  const status = run.verification?.status ?? run.verification_status
  const [lamp, value] = (status && VERIFIED[status]) || ['off', status ? status.toLowerCase() : 'Not run']
  return <Reading lamp={lamp} name="Verification" value={value} detail={run.verification?.command} />
}

function FinalReview({ run }: { run: RunDetail }) {
  const review = run.final_review
  if (!review) return <Reading lamp="off" name="Final review" value="None" />
  const verdict = review.verdict
  const lamp: LampState = verdict === 'PASS' ? 'green' : verdict ? 'red' : review.state === 'running' ? 'amber' : 'off'
  const found = review.findings?.confirmed ?? 0
  const detail = [review.spec, found ? `${found} ${found === 1 ? 'finding' : 'findings'}${review.findings?.worst ? `, worst ${review.findings.worst}` : ''}` : 'no finding', review.outdated ? 'outdated' : null]
    .filter(Boolean)
    .join(' · ')
  return <Reading lamp={lamp} name="Final review" value={verdict ? (verdict === 'PASS' ? 'Pass' : verdict.toLowerCase()) : review.state} detail={detail} />
}

function PartSection({ id, title, children }: { id: Part; title: string; children: ReactNode }) {
  return (
    <section id={`finish-${id}`} aria-label={title} className="flex flex-col gap-2.5 border-t border-rule px-3.5 py-3">
      <h3 className="m-0 text-[15px] leading-5 font-semibold text-ink-strong">{title}</h3>
      {children}
    </section>
  )
}

function RetroPart({ run }: { run: RunDetail }) {
  const retro = run.retro
  if (!retro) {
    return (
      <PartSection id="retro" title="Retro">
        <p className="m-0 text-[13px] text-ink-2">
          This run kept no retro. forge writes one for the runs after <code className="font-mono text-[12px]">forge config set retro on</code>.
        </p>
      </PartSection>
    )
  }
  const counts = [
    `${retro.notes} ${retro.notes === 1 ? 'note' : 'notes'}`,
    retro.user ? `${retro.user} you can fix` : null,
    retro.forge ? `${retro.forge} forge can fix` : null,
    retro.unsure ? `${retro.unsure} unsure` : null,
    retro.blocking ? `${retro.blocking} blocking` : null,
  ].filter(Boolean)
  return (
    <PartSection id="retro" title="Retro">
      <div className="mono-meta text-muted-foreground">{counts.join(' · ')}</div>
      {retro.text ? (
        <ScrollPre label="The retro's report" className="m-0 max-h-[360px] overflow-auto rounded-small border border-rule bg-module-2 p-2.5 font-mono text-[12px] leading-[18px] whitespace-pre-wrap text-ink">
          {retro.text}
        </ScrollPre>
      ) : (
        <p className="m-0 text-[13px] text-ink-2">No report yet: forge writes retro.md when the run ends.</p>
      )}
    </PartSection>
  )
}

function HandoffPart({ run, now }: { run: RunDetail; now: number }) {
  const ask = useAsk()
  const [text, setText] = useKept(`handoff:${run.key}`, '')
  const handoff = run.handoff
  const driver = handoff?.driver
  const add = (event: FormEvent) => {
    event.preventDefault()
    const note = text.trim()
    if (!note) return
    ask({
      title: 'Leave this note for the next session?',
      text: 'forge adds it to the run’s handoff notes, which the next session that takes the run reads first.',
      action: 'Add note',
      request: { kind: 'handoff.note', run: run.key, text: note },
      onDone: () => setText(''),
    })
  }
  return (
    <PartSection id="handoff" title="Handoff">
      <p className="m-0 text-[13px] text-ink-2">
        {driver
          ? `${driver.harness}${driver.session ? ` session ${driver.session}` : ''} drives this run, since ${clock(driver.since, now)}; last seen ${span(now / 1000 - driver.last_seen)} ago${driver.stale ? ', so another session may take it over' : ''}.`
          : 'No session drives this run now.'}
      </p>
      {handoff && handoff.notes.length > 0 ? (
        <ol aria-label="Handoff notes, newest first" className="m-0 flex list-none flex-col gap-1 p-0">
          {handoff.notes.map((note, index) => (
            <li key={`${note.at ?? 0}:${index}`} className="flex gap-2 text-[13px]">
              <span className="min-w-[38px] flex-none mono-meta whitespace-nowrap text-muted-foreground">{clock(note.at, now)}</span>
              <span className="w-[60px] flex-none truncate mono-meta text-muted-foreground">{note.actor ?? '?'}</span>
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere] whitespace-pre-wrap text-ink">{note.text}</span>
            </li>
          ))}
          {handoff.notes_total > handoff.notes.length && (
            <li className="mono-meta text-muted-foreground">and {handoff.notes_total - handoff.notes.length} older, in handoff.notes.jsonl</li>
          )}
        </ol>
      ) : (
        <p className="m-0 mono-meta text-muted-foreground">No note yet.</p>
      )}
      <form className="flex flex-col gap-1.5" onSubmit={add}>
        <label htmlFor={`handoff-${run.key}`} className="sr-only">
          A note for the next session
        </label>
        <Textarea
          id={`handoff-${run.key}`}
          rows={2}
          maxLength={2000}
          placeholder="What the next session should know"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <div>
          <Button type="submit" size="sm" variant="outline" disabled={!text.trim()}>
            Add note
          </Button>
        </div>
      </form>
    </PartSection>
  )
}

function DetailsPart({ run }: { run: RunDetail }) {
  const status = useAppStatus()
  const s = run.settings
  const profile = s.profile ? `${s.profile.name} (${s.profile.level})${s.profile.overridden.length ? `, changed: ${s.profile.overridden.join(', ')}` : ''}` : null
  const rows: [string, ReactNode][] = [
    ['Run', run.run_id ?? run.key],
    ['Kind', run.kind === 'solo' ? 'Solo' : 'Plan'],
    ['Folder', run.path],
    ['Repository', [run.repo_root ?? run.repo, run.repo_branch].filter(Boolean).join(' · ') || '—'],
    ['Started', run.created ? new Date(run.created * 1000).toLocaleString() : '—'],
    ['Threshold', s.qa_threshold ?? '—'],
    ['Timeout', s.timeout === null ? "each model's own" : `${minutesOf(s.timeout)} min`],
    ['At once', s.max_parallel === null ? '—' : String(s.max_parallel)],
    ['Final review', s.final_qa ?? '—'],
    ['Profile', profile ?? '—'],
    ['forge', status?.forge.version ? `${status.forge.version}${status.forge.root ? ` · ${status.forge.root}` : ''}` : '—'],
  ]
  return (
    <PartSection id="details" title="Details">
      <div>
        {rows.map(([name, value]) => (
          <KeyValue key={name} name={name}>
            <span className="min-w-0 font-mono text-[12px] [overflow-wrap:anywhere]">{value}</span>
          </KeyValue>
        ))}
      </div>
    </PartSection>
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
  const href = `/api/runs/${encodeURIComponent(run.key)}/export?texts=${texts ? 1 : 0}&paths=${hide ? 0 : 1}`
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="w-[min(460px,calc(100vw-32px))]">
        <AlertDialogBody>
          <AlertDialogTitle>Export this run</AlertDialogTitle>
          <AlertDialogDescription>
            One HTML file that opens in any browser, without the app: the goal, the tasks, their models and times, and each finding’s headline.
          </AlertDialogDescription>
          <span className="label-small text-muted-foreground">Leave in</span>
          <Check
            id={`export-texts-${run.key}`}
            label="Prompts, reports, logs and diffs"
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
            nativeButton={false}
            render={<a href={href} download />}
            onClick={(event) => {
              if (saveDownload(href)) event.preventDefault()
              setTimeout(() => onOpenChange(false), 300)
            }}
          >
            Export
          </Button>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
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
      text: `${runTitle(run)}. What it taught forge stays in the dataset${archive ? ', and its files go to the archive' : ''}.`,
      action: 'Delete',
      request: { kind: 'runs.rm', run: run.key, archive, worktrees, branches },
      dryRun: true,
      destructive: true,
      onDone: onDeleted,
    })
  }
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="w-[min(460px,calc(100vw-32px))]">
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
