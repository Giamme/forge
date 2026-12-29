// What to do with findings: file them on GitHub, mark them fixed, dismiss or reopen them. Each is a forge command, which
// the dialog shows before it runs; the reason or the title it needs is asked here first. An issue shows as it will stand
// on GitHub before anything goes there (finding-filing.tsx). For later, or where a project is not on GitHub, forge keeps
// a draft of it.
import type { FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAsk } from '@/lib/ask'
import { filingOf, nothingToFile } from '@/lib/filing'
import { useKept } from '@/lib/kept'
import { draftOf, fpOf, isOpen, type Finding } from '@/lib/projects'
import { cn } from '@/lib/utils'
import { FilingSummary } from './finding-filing'

type Action = 'file' | 'dismiss' | 'fix' | 'reopen'

const KEYS: Record<Action, string> = { file: 'File as an issue', dismiss: 'Dismiss', fix: 'Mark fixed', reopen: 'Reopen' }

const FIELDS = {
  dismiss: { label: 'Why it needs no work', placeholder: 'not a problem here because…' },
  fix: { label: 'Why, or the commit that fixed it', placeholder: 'fixed in 3f9a0c1, or how' },
}

const AT_ONCE = 25 // issues that one command files (internal/command/library.go)

const once = (rows: Finding[]) => [...new Set(rows.map(fpOf).filter((fp): fp is string => fp !== null))]

// FindingActions are the keys for some findings of a project. id is the place that holds them, which keeps
// its own half written reason; what is said of the findings stands before the keys, and what else there is to do after
// them. That one is told whether a title or a reason is asked for now: the key that goes on is the main one then.
export function FindingActions({
  project,
  repo,
  id,
  rows,
  onDone,
  before,
  after,
  className,
}: {
  project: string
  repo: string | null | undefined // where on GitHub an issue goes: '' for nowhere, null when forge could not tell
  id: string
  rows: Finding[]
  onDone: () => void
  before?: React.ReactNode
  after?: (asking: boolean) => React.ReactNode
  className?: string
}) {
  const ask = useAsk()
  const [action, setAction] = useKept<Action | null>(`findings:${project}:${id}:do`, null)
  const [text, setText] = useKept(`findings:${project}:${id}:why`, '')
  const fps = once(rows)
  const open = rows.filter(isOpen).length
  // What has a use: closing what is open, opening again what is not.
  const actions: Action[] = [...(open ? (['file', 'dismiss', 'fix'] as const) : []), ...(open < rows.length ? (['reopen'] as const) : [])]
  const shown = action && actions.includes(action) ? action : null

  const files = once(rows.filter((row) => row.fileable && isOpen(row)))
  const canFile = !!repo && files.length > 0
  const said = text.trim()
  const called = (some: string[]) => (some.length === 1 ? 'this finding' : `${some.length} findings`)
  const them = fps.length === 1 ? 'it' : 'them'
  const done = () => {
    setAction(null)
    setText('')
  }

  const file = () => {
    const now = files.slice(0, AT_ONCE)
    ask({
      title: `File ${called(now)} on GitHub?`,
      text: (
        <>
          In <strong className="font-semibold text-ink-strong">{repo}</strong>, as the account that gh is signed in with. Nothing is there before you
          confirm what it says.
        </>
      ),
      action: 'File on GitHub',
      dryRun: 'now',
      nothing: nothingToFile,
      request: { kind: 'findings.file', project, fps: now, ...(said ? { title: said } : {}) },
      summary: (state) => {
        const filing = filingOf(state)
        return filing && <FilingSummary filing={filing} />
      },
      onDone,
    })
    done()
  }
  const keep = () => {
    ask({
      title: `Keep a draft of ${called(fps)}?`,
      text: `forge keeps a draft issue for ${them}. Nothing goes to GitHub${repo ? ': “File as an issue” sends it, once you have seen what it says' : ''}.`,
      action: 'Keep a draft',
      request: { kind: 'findings.to-file', project, fps, ...(said ? { title: said } : {}) },
      onDone,
      closeOnDone: true,
    })
    done()
  }
  const close = (how: 'fix' | 'dismiss') => {
    const what = called(fps)
    ask({
      title: how === 'fix' ? `Mark ${what} fixed?` : `Dismiss ${what}?`,
      text:
        how === 'fix'
          ? `forge records ${them} as fixed, with this reason, in the project’s findings.`
          : `forge records ${them} as needing no work, with this reason. Reopen brings ${them} back.`,
      action: KEYS[how],
      request:
        how === 'fix'
          ? { kind: 'findings.fix', project, fps, ...(/^[0-9a-f]{7,64}$/.test(said) ? { commit: said } : { reason: text }) }
          : { kind: 'findings.dismiss', project, fps, reason: text },
      onDone,
      closeOnDone: true,
    })
    done()
  }
  const reopen = () => {
    ask({ title: `Reopen ${called(fps)}?`, text: `forge marks ${them} open again.`, action: KEYS.reopen, request: { kind: 'findings.reopen', project, fps }, onDone, closeOnDone: true })
    done()
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (shown === 'file') (canFile ? file : keep)()
    else if (said && (shown === 'fix' || shown === 'dismiss')) close(shown)
  }
  const field =
    shown === 'file'
      ? rows.length === 1
        ? { label: 'Issue title (optional)', placeholder: draftOf(rows[0]) || 'forge writes one from the finding' }
        : { label: 'One title for all (optional)', placeholder: 'without it, an issue for each' }
      : shown && shown !== 'reopen'
        ? FIELDS[shown]
        : null
  const note = shown === 'file' ? whatGoes(fps.length, files.length, repo) : null

  return (
    <div data-slot="finding-actions" className={cn('flex flex-col gap-2', className)}>
      <div className="flex flex-wrap items-center gap-1.5">
        {before}
        {actions.map((which) => (
          <Button
            key={which}
            size="sm"
            variant="outline"
            className={cn(shown === which && 'border-ink-2 bg-key-hover text-ink-strong shadow-none')}
            aria-expanded={which === 'reopen' ? undefined : shown === which}
            onClick={() => (which === 'reopen' ? reopen() : setAction(shown === which ? null : which))}
          >
            {KEYS[which]}
          </Button>
        ))}
        {after?.(field !== null)}
      </div>
      {field && (
        <form onSubmit={submit} className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          {note && <p className="m-0 w-full text-[12.5px] leading-[18px] text-ink-2">{note}</p>}
          <label htmlFor={`${id}-finding-text`} className="label-small text-muted-foreground">
            {field.label}
          </label>
          <Input
            id={`${id}-finding-text`}
            size="sm"
            autoFocus
            value={text}
            maxLength={shown === 'file' ? 200 : 2000}
            placeholder={field.placeholder}
            onChange={(e) => setText(e.target.value)}
            className="min-w-48 flex-1"
          />
          <span className="flex flex-none items-center gap-1.5">
            <Button size="sm" type="submit" disabled={shown !== 'file' && !said}>
              {shown === 'file' && !canFile ? 'Keep a draft' : 'Continue'}
            </Button>
            {shown === 'file' && canFile && (
              <Button size="sm" variant="outline" onClick={keep}>
                Only keep a draft
              </Button>
            )}
          </span>
        </form>
      )}
    </div>
  )
}

// whatGoes says which of n findings forge can file, where that is not all of them. It files what the review of a finished
// task left open, of the runs that are still here.
function whatGoes(n: number, files: number, repo: string | null | undefined): string | null {
  if (repo === '') return 'This project is not on GitHub, so forge can only keep a draft.'
  if (!repo) return 'forge could not find out where on GitHub this project is, so it can only keep a draft now.'
  if (!files) return `${n === 1 ? 'Its task has not passed yet, or its run is gone' : 'Their tasks have not passed yet, or their runs are gone'}: forge can only keep a draft now.`
  if (files > AT_ONCE) return `forge files ${AT_ONCE} at once: the first ${AT_ONCE} of the ${files} go now.`
  if (files < n) return `forge can file ${files} of these ${n}: the tasks of the others have not passed yet, or their runs are gone.`
  return null
}
