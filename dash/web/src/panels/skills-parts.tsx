// What the Skills panels share: what an install's dry run would write, and what an install, an update or
// a removal did, each from the JSON forge printed, worded by forge-ui's skillsview.js.
import { PathWords } from '@/components/forge/path-words'
import type { CommandState } from '@/lib/commands'
import { outputJSON } from '@/lib/commands'
import type { OutcomeLine, SkillsView } from '@/lib/skills'
import { cn } from '@/lib/utils'

function Lines({ lines, empty }: { lines: OutcomeLine[]; empty: string }) {
  if (!lines.length) return <span className="text-muted-foreground">{empty}</span>
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {lines.map((line, i) => (
        <li key={`${line.folder}:${i}`} className={cn('flex flex-col', line.ok ? 'text-ink' : 'text-warn-ink')}>
          {line.folder && <span className="font-mono text-[12px] wrap-anywhere"><PathWords text={line.folder} /></span>}
          <span className="mono-meta">{line.text}</span>
        </li>
      ))}
    </ul>
  )
}

// InstallSummary: a dry run's folders ("Would write"), or what the install did.
export function InstallSummary({ state, view, home, force }: { state: CommandState; view: SkillsView; home?: string | null; force: boolean }) {
  const answer = outputJSON(state)[0] as { done?: unknown; targets?: unknown; notes?: unknown } | undefined
  if (!answer) return null
  if (Array.isArray(answer.done)) return <Lines lines={view.installLines(answer, home)} empty="Nothing was installed." />
  const targets = view.targetLines(answer, home)
  const notes = Array.isArray(answer.notes) ? answer.notes.filter((n): n is string => typeof n === 'string') : []
  const kept = targets.filter((t) => t.keep)
  return (
    <div className="flex flex-col gap-2">
      <span className="label-small text-muted-foreground">Would write</span>
      <Lines lines={targets.map((t) => ({ folder: t.folder, text: `for ${t.for.join(', ') || '—'}: ${t.text}`, ok: !t.keep || force }))} empty="No folder: tick a harness." />
      {notes.map((note) => (
        <span key={note} className="mono-meta text-muted-foreground">
          {note}
        </span>
      ))}
      {kept.length > 0 && !force && (
        <span className="text-warn-ink">
          {kept.length === 1 ? 'One folder is' : `${kept.length} folders are`} left as {kept.length === 1 ? 'it is' : 'they are'}: tick “Replace folders installed by
          hand too” to replace {kept.length === 1 ? 'it' : 'them'}.
        </span>
      )}
    </div>
  )
}

export function UpdateSummary({ state, view, home }: { state: CommandState; view: SkillsView; home?: string | null }) {
  const answer = outputJSON(state)[0]
  if (!answer) return null
  const rows = view.updateLines(answer, home)
  if (!rows.length) return <span className="text-muted-foreground">No skill from the marketplace is installed.</span>
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {rows.map((row) => (
        <li key={row.name} className={cn('flex flex-col', row.ok ? 'text-ink' : 'text-warn-ink')}>
          <span>{row.text}</span>
          {row.skipped.map((line) => (
            <span key={line} className="mono-meta text-muted-foreground">
              {line}
            </span>
          ))}
        </li>
      ))}
    </ul>
  )
}

export function RemoveSummary({ state, view, home }: { state: CommandState; view: SkillsView; home?: string | null }) {
  const answer = outputJSON(state)[0]
  if (!answer) return null
  return <Lines lines={view.removeLines(answer, home)} empty="Nothing was removed." />
}
