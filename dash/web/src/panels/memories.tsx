// Memories (H1, board 14 right): what forge has learned in the picked project and gives its agents
// (the checkouts' .forge/memory.md, from their ledgers): checks to run, known traps, findings that
// recur, each kind under its heading with who is told. Each learning says what forge does with it now.
// One is added, edited or forgotten through `forge memory`, shown first; forgetting runs its dry run
// before it changes anything.
import { useCallback, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useAsk } from '@/lib/ask'
import { outputJSON } from '@/lib/commands'
import { useKept } from '@/lib/kept'
import {
  byHand,
  CATEGORIES,
  CATEGORY_HEAD,
  CATEGORY_WORD,
  isCategory,
  keyOf,
  LEARNING_LOOK,
  learningParts,
  learningState,
  onlyInFile,
  ROLES,
  sameLine,
  TOLD,
  useMemories,
  useProject,
  type Category,
  type FileLine,
  type Learning,
  type MemorySource,
  type ProjectRow,
} from '@/lib/projects'
import { ago, useNow } from '@/lib/time'
import { listed } from '@/lib/words'
import { NoProject, ProjectPick } from '@/workbench/PickInPlace'
import { Bar, Choices, Foot, Label, Say } from './library-parts'
import { MemoryLines } from './memory-lines'
import { useProjectHere } from './use-project'

const NO_LINES: FileLine[] = []

// onEscape is a form's key to leave it. In a word that is still being put together, it is the word's.
function onEscape(event: KeyboardEvent, leave: () => void) {
  if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return
  event.preventDefault()
  leave()
}

export default function MemoriesPanel() {
  const { project, projects, loading, own } = useProjectHere()
  if (!project) return <NoProject busy={loading} />
  return <Memory key={project.id} project={project} projects={own ? undefined : projects} />
}

// projects, when given, are the ones to pick from: a project's own page has it in its header.
function Memory({ project: { id }, projects }: { project: ProjectRow; projects: ProjectRow[] | undefined }) {
  const [memories, readAgain] = useMemories(id)
  const [detail] = useProject(id)
  const [category, setCategory] = useState<Category | 'all'>('all')
  const [adding, setAdding] = useKept(`memory:${id}:open`, false)
  const add = useRef<HTMLButtonElement>(null)
  const learnings = useMemo(() => memories.value?.learnings ?? [], [memories.value])
  // What was written into the file by hand. forge writes the file again at each change made here, so what it held then is
  // set aside, and stays on the page.
  const written = useMemo(() => (memories.value ? onlyInFile(memories.value) : NO_LINES), [memories.value])
  const [aside, setAside] = useKept<FileLine[]>(`memory:${id}:aside`, NO_LINES)
  const lines = [...written, ...aside].filter((line, n, all) => all.findIndex((one) => sameLine(one, line)) === n)
  const byHandHere = lines.filter((line) => category === 'all' || line.category === category).map((line) => ({ ...line, dropped: !written.some((one) => sameLine(one, line)) }))
  const without = (gone?: FileLine) => {
    const left = lines.filter((line) => !gone || !sameLine(line, gone))
    setAside(left.length ? left : NO_LINES)
  }
  const changed = (gone?: FileLine) => {
    without(gone)
    readAgain()
  }
  const onDisk = detail.value?.checkouts.some((c) => c.exists) ?? true
  const count = (c: Category | 'all') => (c === 'all' ? learnings.length : learnings.filter((l) => l.category === c).length)
  // A category forge adds later has its learnings listed under its own name.
  const kinds = [...new Set([...CATEGORIES, ...learnings.map((l) => l.category)])].filter((c) => (category === 'all' || c === category) && learnings.some((l) => l.category === c))

  return (
    <div data-slot="memories" className="flex h-full min-h-0 flex-col">
      {(onDisk || learnings.length > 0) && (
        <Bar>
          {projects && <ProjectPick projects={projects} />}
          {learnings.length > 0 && (
            <Choices
              label="Memory for"
              value={category}
              options={(['all', ...CATEGORIES] as const).map((c) => ({ value: c, label: c === 'all' ? 'All' : CATEGORY_HEAD[c], count: count(c) }))}
              onChange={setCategory}
            />
          )}
          <span className="flex-1" />
          <Button ref={add} size="sm" variant={adding ? 'default' : 'outline'} aria-expanded={adding} disabled={!onDisk} onClick={() => setAdding(!adding)}>
            <Icon name="plus" size={13} />
            Add
          </Button>
        </Bar>
      )}
      {adding && <AddForm project={id} onDone={() => (setAdding(false), changed())} onLeave={() => (add.current?.focus(), setAdding(false))} />}
      <div className="min-h-0 flex-1 overflow-auto">
        {!memories.value ? (
          <Say busy={memories.loading} alert={!!memories.error}>
            {memories.error ? `forge could not read the memories: ${memories.error}.` : 'Reading the memories.'}
          </Say>
        ) : learnings.length === 0 && lines.length === 0 ? (
          <Empty>
            <EmptyIcon name="book" />
            <EmptyTitle>{onDisk ? 'Nothing learned here yet' : 'No checkout of this project is here'}</EmptyTitle>
            <EmptyDescription>
              {onDisk
                ? 'As they work, the agents write down the checks to run, the traps they hit and the findings that come back. The next run is told. You can add what they should know from the start.'
                : 'Its memory is in the folder forge ran in, which is gone from this machine.'}
            </EmptyDescription>
          </Empty>
        ) : kinds.length === 0 && byHandHere.length === 0 ? (
          <Say>Nothing of this kind.</Say>
        ) : (
          <>
            {byHandHere.length > 0 && <MemoryLines project={id} lines={byHandHere} editable={onDisk} onKept={changed} onLetGo={without} />}
            {kinds.map((kind) => (
              <Kind key={kind} kind={kind}>
                {learnings
                  .filter((l) => l.category === kind)
                  .map((learning) => (
                    <LearningItem key={keyOf(learning)} project={id} learning={learning} sources={memories.value?.sources ?? []} onChanged={() => changed()} editable={onDisk} />
                  ))}
              </Kind>
            ))}
          </>
        )}
      </div>
      {memories.value && (
        <Foot>
          <span>
            memory.md in {memories.value.sources.length} {memories.value.sources.length === 1 ? 'checkout' : 'checkouts'}
            {memories.value.differs ? ', which differ' : ''}
          </span>
          {(memories.value.notes ?? []).map((note) => (
            <span key={note} className="text-warn-ink">
              {note}
            </span>
          ))}
        </Foot>
      )}
    </div>
  )
}

function Kind({ kind, children }: { kind: string; children: React.ReactNode }) {
  const known = isCategory(kind)
  const title = known ? CATEGORY_HEAD[kind] : kind
  return (
    <section aria-label={title} className="border-b border-rule last:border-b-0">
      <header className="flex flex-wrap items-baseline gap-x-2.5 px-3 pt-3 pb-1">
        <h2 className="m-0 text-[14px] font-semibold text-ink-strong">{title}</h2>
        {known && <span className="text-[12.5px] text-muted-foreground">For {listed(TOLD[kind].map((role) => ROLES[role].toLowerCase()))}</span>}
      </header>
      <ul aria-label={`Learnings: ${title}`} className="m-0 list-none px-3 pb-2">
        {children}
      </ul>
    </section>
  )
}

function LearningItem({
  project,
  learning,
  sources,
  onChanged,
  editable,
}: {
  project: string
  learning: Learning
  sources: MemorySource[]
  onChanged: () => void
  editable: boolean
}) {
  const ask = useAsk()
  const now = useNow(60_000)
  const state = learningState(learning, sources)
  const look = LEARNING_LOOK[state] ?? { word: state, lamp: 'off' as const }
  const key = keyOf(learning)
  const { words, paths } = learningParts(learning.text)
  const [editing, setEditing] = useKept(`learning:${project}:${key}:open`, false)
  const [text, setText] = useKept(`learning:${project}:${key}`, learning.text)
  // Who leaves the edit has the keys on Edit again, where they came from.
  const left = useRef(false)
  const edit = useCallback((button: HTMLButtonElement | null) => {
    if (button && left.current) button.focus()
    left.current = false
  }, [])
  const leave = () => {
    left.current = true
    setEditing(false)
    setText(learning.text)
  }
  const last = learning.last ? Date.parse(learning.last) : NaN
  const from = byHand(learning) ? 'You added it' : `Learned in ${learning.count} ${learning.count === 1 ? 'run' : 'runs'}`

  const forget = () =>
    ask({
      title: 'Forget this learning?',
      text: (
        <>
          <q className="text-ink-strong">{learning.text}</q> leaves the ledger, and forge rebuilds memory.md without it. The dry run says what it would
          drop first.
        </>
      ),
      action: 'Forget',
      destructive: true,
      dryRun: true,
      request: { kind: 'memory.forget', project, keys: [key] },
      summary: forgetSummary,
      onDone: onChanged,
      closeOnDone: true,
    })
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!text.trim() || text === learning.text) return
    ask({
      title: 'Change this learning?',
      text: 'forge replaces its text, keeps its paths, and rebuilds memory.md once.',
      action: 'Change',
      request: { kind: 'memory.edit', project, key, text: text.trim() },
      onDone: () => {
        setEditing(false)
        setText(learning.text)
        onChanged()
      },
      closeOnDone: true,
    })
  }

  return (
    <li data-learning={key} className="flex flex-col gap-1 border-t border-rule py-2 first:border-t-0">
      {editing ? (
        <form onSubmit={save} onKeyDown={(e) => onEscape(e, leave)} className="flex flex-col gap-1.5">
          <Input aria-label="The learning" value={text} maxLength={300} autoFocus onChange={(e) => setText(e.target.value)} />
          <span className="flex gap-1.5">
            <Button size="sm" type="submit" disabled={!text.trim() || text === learning.text}>
              Save
            </Button>
            <Button size="sm" variant="ghost" type="button" onClick={leave}>
              Cancel
            </Button>
          </span>
        </form>
      ) : (
        <div className="flex items-start gap-3">
          <p className="m-0 max-w-[80ch] min-w-0 text-[14px] leading-[21px] break-words text-ink-strong">{words}</p>
          <span className="flex-1" />
          {editable && !learning.dataset_only && (
            <span className="flex flex-none gap-0.5">
              <Button ref={edit} size="sm" variant="ghost" onClick={() => setEditing(true)}>
                Edit
              </Button>
              <Button size="sm" variant="ghost" onClick={forget}>
                Forget
              </Button>
            </span>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <Lamp state={look.lamp} decorative />
          {look.word}
        </span>
        <span>
          {from}
          {Number.isFinite(last) ? `, ${ago(now - last)}` : ''}
        </span>
        {paths.map((path) => (
          <span key={path} className="min-w-0 truncate font-mono text-[12px]" title={`It is about ${path}`}>
            {path}
          </span>
        ))}
      </div>
    </li>
  )
}

// forgetSummary says what a forget did, or would do, in each checkout: forge's
// {dry_run, keys: [{key, rows, found}], memory_lines_removed}.
function forgetSummary(state: Parameters<typeof outputJSON>[0]) {
  const said = outputJSON(state).flatMap((answer) => {
    const a = (answer ?? {}) as { dry_run?: unknown; keys?: unknown; memory_lines_removed?: unknown }
    if (!Array.isArray(a.keys)) return []
    const keys = a.keys as { found?: unknown; rows?: unknown }[]
    const found = keys.filter((k) => k.found === true)
    const rows = found.reduce((sum, k) => sum + (typeof k.rows === 'number' ? k.rows : 0), 0)
    const lines = Array.isArray(a.memory_lines_removed) ? a.memory_lines_removed.length : 0
    const verb = a.dry_run ? 'would leave' : 'left'
    if (found.length === 0) return ['The learning is not in this checkout’s ledger: nothing to forget.']
    return [`${rows} ledger ${rows === 1 ? 'row' : 'rows'} ${verb} the ledger, and ${lines} ${lines === 1 ? 'line' : 'lines'} memory.md.`]
  })
  return said.length ? said.join(' ') : null
}

const KINDS: Record<Category, string> = { verify: 'A check to run', trap: 'A known trap', finding: 'A finding that recurs' }

function AddForm({ project, onDone, onLeave }: { project: string; onDone: () => void; onLeave: () => void }) {
  const ask = useAsk()
  const [category, setCategory] = useKept<Category>(`memory:${project}:kind`, 'trap')
  const [text, setText] = useKept(`memory:${project}`, '')
  const [paths, setPaths] = useKept(`memory:${project}:paths`, '')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!text.trim()) return
    const list = paths
      .split(/[\s,]+/)
      .map((p) => p.trim())
      .filter(Boolean)
    ask({
      title: `Add a ${CATEGORY_WORD[category].toLowerCase()}?`,
      text: 'forge appends it to the ledger of each checkout of this project and rebuilds memory.md: the next agents read it.',
      action: 'Add',
      request: { kind: 'memory.add', project, category, text: text.trim(), ...(list.length ? { paths: list } : {}) },
      onDone: () => {
        setCategory('trap')
        setText('')
        setPaths('')
        onDone()
      },
      closeOnDone: true,
    })
  }
  return (
    <form onSubmit={submit} onKeyDown={(e) => onEscape(e, onLeave)} aria-label="Add a learning" className="flex flex-none flex-col gap-2.5 border-b border-rule bg-module-2 px-3 py-3">
      <div className="flex max-w-[820px] flex-col gap-1">
        <Label htmlFor="memory-text">What forge should know</Label>
        <Input id="memory-text" autoFocus value={text} maxLength={300} placeholder="Money is integer cents everywhere; never a float." onChange={(e) => setText(e.target.value)} />
      </div>
      <div className="flex max-w-[820px] flex-wrap items-end gap-x-3 gap-y-2">
        <span className="flex flex-col gap-1">
          <Label htmlFor="memory-category">Kind</Label>
          <NativeSelect id="memory-category" value={category} onChange={(e) => isCategory(e.target.value) && setCategory(e.target.value)}>
            {CATEGORIES.map((c) => (
              <NativeSelectOption key={c} value={c}>
                {KINDS[c]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </span>
        <span className="flex min-w-48 flex-1 flex-col gap-1">
          <Label htmlFor="memory-paths">About these files (optional)</Label>
          <Input id="memory-paths" value={paths} placeholder="src/payments/refunds.py, tests/" onChange={(e) => setPaths(e.target.value)} />
        </span>
        <Button type="submit" disabled={!text.trim()}>
          Add it
        </Button>
      </div>
      <p className="m-0 text-[12.5px] text-muted-foreground">Read by {listed(TOLD[category].map((role) => ROLES[role].toLowerCase()))} when they start.</p>
    </form>
  )
}
