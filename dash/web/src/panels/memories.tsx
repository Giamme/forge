// Memories (H1, board 14 right): what forge has learned in the picked project and gives its dwarves and
// reviewers (the checkouts' .forge/memory.md, from their ledgers): what to verify, known traps,
// findings that recur. Each says what forge does with it now. A learning is added, edited or forgotten
// through `forge memory`, shown first; forgetting runs its dry run before it changes anything.
import { useMemo, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useAsk } from '@/lib/ask'
import { outputJSON } from '@/lib/commands'
import { useKept } from '@/lib/kept'
import {
  CATEGORY_WORD,
  keyOf,
  LEARNING_STATE,
  learningState,
  useMemories,
  usePickedProject,
  useProject,
  useProjects,
  type Learning,
} from '@/lib/projects'
import { cn } from '@/lib/utils'
import { Bar, Choices, Foot, Label, Say } from './library-parts'
import { NoProject } from '@/workbench/PickInPlace'

type Category = 'all' | 'verify' | 'trap' | 'finding'

export default function MemoriesPanel() {
  const [projects] = useProjects()
  const [id] = usePickedProject(projects.value?.projects)
  const [version, setVersion] = useState(0)
  const [memories] = useMemories(id, version)
  const [detail] = useProject(id)
  const [category, setCategory] = useState<Category>('all')
  const [adding, setAdding] = useKept(`memory:${id}:open`, false)
  const learnings = useMemo(() => memories.value?.learnings ?? [], [memories.value])
  const shown = category === 'all' ? learnings : learnings.filter((l) => l.category === category)
  const onDisk = detail.value?.checkouts.some((c) => c.exists) ?? true
  const changed = () => setVersion((n) => n + 1)

  if (!id) return <NoProject busy={projects.loading} />
  const count = (c: Category) => (c === 'all' ? learnings.length : learnings.filter((l) => l.category === c).length)

  return (
    <div data-slot="memories" className="flex h-full min-h-0 flex-col">
      {(onDisk || learnings.length > 0) && (
        <Bar>
          {learnings.length > 0 && (
            <Choices
              label="Memory for"
              value={category}
              options={(['all', 'verify', 'trap', 'finding'] as const).map((c) => ({ value: c, label: c === 'all' ? 'All' : CATEGORY_WORD[c], count: count(c) }))}
              onChange={setCategory}
            />
          )}
          <span className="flex-1" />
          <Button size="sm" variant={adding ? 'default' : 'outline'} disabled={!onDisk} onClick={() => setAdding(!adding)}>
            Add
          </Button>
        </Bar>
      )}
      {adding && <AddForm project={id} onDone={() => (setAdding(false), changed())} />}
      <div className="min-h-0 flex-1 overflow-auto">
        {!memories.value ? (
          <Say busy={memories.loading} alert={!!memories.error}>
            {memories.error ? `forge could not read the memories: ${memories.error}.` : 'Reading the memories.'}
          </Say>
        ) : shown.length === 0 ? (
          <Say>
            {!onDisk
              ? 'No checkout of this project is on this machine, so its memory cannot be read.'
              : learnings.length === 0
                ? 'Nothing learned here yet: runs teach forge checks, traps and recurring findings.'
                : 'Nothing in this category.'}
          </Say>
        ) : (
          <ul aria-label="Learnings" className="m-0 list-none p-0">
            {shown.map((learning) => (
              <LearningItem key={keyOf(learning)} project={id} learning={learning} onChanged={changed} editable={onDisk} />
            ))}
          </ul>
        )}
      </div>
      {memories.value && (
        <Foot>
          <span>
            memory.md in {memories.value.sources.length} {memories.value.sources.length === 1 ? 'checkout' : 'checkouts'}
            {memories.value.differs ? ' · they differ' : ''}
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

const STATE_TONE: Record<string, string> = { in_memory: 'text-ink', waiting: 'text-warn-ink' }

function LearningItem({ project, learning, onChanged, editable }: { project: string; learning: Learning; onChanged: () => void; editable: boolean }) {
  const ask = useAsk()
  const state = learningState(learning)
  const key = keyOf(learning)
  const [editing, setEditing] = useKept(`learning:${project}:${key}:open`, false)
  const [text, setText] = useKept(`learning:${project}:${key}`, learning.text)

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
    <li data-learning={key} className="flex flex-col gap-1 border-b border-rule px-3 py-2">
      {editing ? (
        <form onSubmit={save} className="flex flex-col gap-1.5">
          <Input aria-label="The learning" value={text} maxLength={300} autoFocus onChange={(e) => setText(e.target.value)} />
          <span className="flex gap-1.5">
            <Button size="sm" type="submit" disabled={!text.trim() || text === learning.text}>
              Save
            </Button>
            <Button size="sm" variant="ghost" type="button" onClick={() => (setEditing(false), setText(learning.text))}>
              Cancel
            </Button>
          </span>
        </form>
      ) : (
        <div className="text-body text-ink">{learning.text}</div>
      )}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={cn('label-small', STATE_TONE[state] ?? 'text-muted-foreground')}>{LEARNING_STATE[state] ?? state}</span>
        <span className="mono-meta text-muted-foreground">
          {CATEGORY_WORD[learning.category] ?? learning.category} · seen {learning.count}×
        </span>
        <span className="flex-1" />
        {editable && !learning.dataset_only && !editing && (
          <>
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
              Edit
            </Button>
            <Button size="sm" variant="ghost" onClick={forget}>
              Forget
            </Button>
          </>
        )}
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

function AddForm({ project, onDone }: { project: string; onDone: () => void }) {
  const ask = useAsk()
  const [category, setCategory] = useKept<'verify' | 'trap' | 'finding'>(`memory:${project}:kind`, 'trap')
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
      text: 'forge appends it to the ledger of each checkout of this project and rebuilds memory.md: the next dwarves read it.',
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
    <form onSubmit={submit} aria-label="Add a learning" className="flex flex-col gap-2 border-b border-rule bg-module-2 px-3 py-2.5">
      <span className="flex items-center gap-2">
        <Label htmlFor="memory-category">Kind</Label>
        <NativeSelect id="memory-category" size="sm" value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
          <NativeSelectOption value="verify">Verify: a check to run</NativeSelectOption>
          <NativeSelectOption value="trap">Known trap</NativeSelectOption>
          <NativeSelectOption value="finding">Recurring finding</NativeSelectOption>
        </NativeSelect>
      </span>
      <Label htmlFor="memory-text">What forge should know</Label>
      <Input id="memory-text" value={text} maxLength={300} placeholder="Money is integer cents everywhere; never a float." onChange={(e) => setText(e.target.value)} />
      <Label htmlFor="memory-paths">About these files (optional)</Label>
      <Input id="memory-paths" size="sm" value={paths} placeholder="src/payments/refunds.py, tests/" onChange={(e) => setPaths(e.target.value)} />
      <span className="flex gap-1.5">
        <Button size="sm" type="submit" disabled={!text.trim()}>
          Add
        </Button>
      </span>
    </form>
  )
}
