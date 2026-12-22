// What to do with findings: mark them fixed, dismiss, reopen, or keep them to file as a GitHub issue. Each is
// a `forge findings` command, which the dialog shows before it runs; the reason or the title it needs is
// asked here first. Marking one to file sends nothing to GitHub: forge keeps a draft, which `forge issues`
// files once you say so.
import type { FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAsk } from '@/lib/ask'
import type { LibraryRequest } from '@/lib/commands'
import { useKept } from '@/lib/kept'
import { fpOf, isOpen, type Finding } from '@/lib/projects'
import { cn } from '@/lib/utils'

type Action = 'fix' | 'dismiss' | 'reopen' | 'to-file'

const WORDS: Record<Action, { key: string; field?: string; placeholder?: string; title: (what: string) => string; text: (them: string) => string }> = {
  fix: {
    key: 'Mark fixed',
    field: 'Why, or the commit that fixed it',
    placeholder: 'fixed in 3f9a0c1, or how',
    title: (what) => `Mark ${what} fixed?`,
    text: (them) => `forge records ${them} as fixed, with this reason, in the project’s findings.`,
  },
  dismiss: {
    key: 'Dismiss',
    field: 'Why it needs no work',
    placeholder: 'not a problem here because…',
    title: (what) => `Dismiss ${what}?`,
    text: (them) => `forge records ${them} as needing no work, with this reason. Reopen brings ${them} back.`,
  },
  reopen: { key: 'Reopen', title: (what) => `Reopen ${what}?`, text: (them) => `forge marks ${them} open again.` },
  'to-file': {
    key: 'File as an issue',
    field: 'Issue title (optional)',
    placeholder: 'forge writes one from the findings',
    title: (what) => `Keep ${what} to file as a GitHub issue?`,
    text: (them) => `forge keeps a draft issue for ${them}. Nothing goes to GitHub now: filing it is its own command, which shows itself first.`,
  },
}

// FindingActions are the keys for some findings of a project. id is the place that holds them, which keeps
// its own half written reason; what is said of the findings stands before the keys, and clear after them.
export function FindingActions({
  project,
  id,
  rows,
  onDone,
  before,
  after,
  className,
}: {
  project: string
  id: string
  rows: Finding[]
  onDone: () => void
  before?: React.ReactNode
  after?: React.ReactNode
  className?: string
}) {
  const ask = useAsk()
  const [action, setAction] = useKept<Action | null>(`findings:${project}:${id}:do`, null)
  const [text, setText] = useKept(`findings:${project}:${id}:why`, '')
  const fps = [...new Set(rows.map(fpOf).filter((fp): fp is string => fp !== null))]
  const open = rows.filter(isOpen).length
  // What has a use: closing what is open, opening again what is not.
  const actions: Action[] = [...(open ? (['to-file', 'dismiss', 'fix'] as const) : []), ...(open < rows.length ? (['reopen'] as const) : [])]
  const shown = action && actions.includes(action) ? action : null

  const go = (which: Action, value: string) => {
    const words = WORDS[which]
    const said = value.trim()
    const request: LibraryRequest =
      which === 'fix'
        ? { kind: 'findings.fix', project, fps, ...(/^[0-9a-f]{7,40}$/.test(said) ? { commit: said } : { reason: value }) }
        : which === 'dismiss'
          ? { kind: 'findings.dismiss', project, fps, reason: value }
          : which === 'reopen'
            ? { kind: 'findings.reopen', project, fps }
            : { kind: 'findings.to-file', project, fps, ...(said ? { title: said } : {}) }
    ask({
      title: words.title(fps.length === 1 ? 'this finding' : `${fps.length} findings`),
      text: words.text(fps.length === 1 ? 'it' : 'them'),
      action: words.key,
      request,
      onDone,
      closeOnDone: true,
    })
    setAction(null)
    setText('')
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (shown && (shown === 'to-file' || text.trim())) go(shown, text)
  }

  return (
    <div data-slot="finding-actions" className={cn('flex flex-col gap-2', className)}>
      <div className="flex flex-wrap items-center gap-1.5">
        {before}
        {actions.map((which) => (
          <Button
            key={which}
            size="sm"
            variant={shown === which ? 'default' : 'outline'}
            aria-expanded={WORDS[which].field ? shown === which : undefined}
            onClick={() => (WORDS[which].field ? setAction(shown === which ? null : which) : go(which, ''))}
          >
            {WORDS[which].key}
          </Button>
        ))}
        {after}
      </div>
      {shown && WORDS[shown].field && (
        <form onSubmit={submit} className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <label htmlFor={`${id}-finding-text`} className="label-small text-muted-foreground">
            {WORDS[shown].field}
          </label>
          <span className="flex min-w-48 flex-1 items-center gap-1.5">
            <Input
              id={`${id}-finding-text`}
              size="sm"
              autoFocus
              value={text}
              maxLength={shown === 'to-file' ? 200 : 2000}
              placeholder={WORDS[shown].placeholder}
              onChange={(e) => setText(e.target.value)}
              className="min-w-0 flex-1"
            />
            <Button size="sm" type="submit" disabled={shown !== 'to-file' && !text.trim()}>
              Continue
            </Button>
          </span>
        </form>
      )}
    </div>
  )
}
