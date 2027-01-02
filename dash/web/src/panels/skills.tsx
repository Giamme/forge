// Skills (H3, #342, board 16 top): the skills on this machine, listed by the folder they sit in, each
// folder with the harnesses that read it, and each skill with a column per harness on PATH: loads it, skips
// it, or no. The picked one shows in full in the Skill pane (skill-detail.tsx). A machine can hold hundreds
// of skills, so the list filters by text, by harness and by what needs a look, and moves with the arrow keys.
// Rescan runs `forge skills scan`. The foot carries the doctor's result in one line.
import { PathWords } from '@/components/forge/path-words'
import { SearchField } from '@/components/search-field'
import { useAddressPick } from '@/workbench/library-picks'
import { useCallback, useEffect, useId, useMemo, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Reading, Say } from '@/components/say'
import { Tip } from '@/components/tooltip-button'
import { Button, buttonVariants } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { useAsk } from '@/lib/ask'
import { brokenLinks, groupSkills, harnessesHere, needsLook, skillKey, whySkipped } from '@/lib/skill-groups'
import { doctorLines, rescan, useCatalogue, useInstalledPick, useMarket, useSkillsVersion, useSkillsView, type Market, type Skill, type SkillsView } from '@/lib/skills'
import { useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { listed, upper } from '@/lib/words'
import { useCommands } from '@/workbench/context'
import { Bar, Choices, Foot } from './library-parts'
import { UpdateSummary } from './skills-parts'

type Show = 'all' | 'look' | 'updates'

export default function SkillsPanel() {
  const { view, failure } = useSkillsView()
  const [version, changed] = useSkillsVersion()
  const [catalogue] = useCatalogue(version)
  const [market] = useMarket(0)
  const [text, setText] = useState('')
  const [harness, setHarness] = useState('')
  const [show, setShow] = useState<Show>('all')
  const [picked, setPicked] = useInstalledPick()
  useAddressPick('skill', setPicked)
  const commands = useCommands()
  const ask = useAsk()
  const now = useNow(60_000) / 1000
  const again = useCallback(() => changed(), [changed])
  const c = catalogue.value
  const marketValue = market.value ?? null

  const rows = useMemo(() => {
    if (!view || !c) return []
    const found = view.filterSkills(c.skills, { text, harness })
    if (show === 'look') return found.filter((e) => needsLook(e, view, harnessesHere(c, view)))
    if (show === 'updates') return found.filter((e) => view.updateOf(e, marketValue))
    return found
  }, [view, c, text, harness, show, marketValue])
  const groups = useMemo(() => (view && c ? groupSkills(rows, c, view) : []), [view, c, rows])
  const order = useMemo(() => groups.flatMap((g) => g.skills), [groups])
  // Before any pick the pane shows the first one, so it is the one picked here.
  const current = order.find((e) => skillKey(e) === picked) ?? (picked === null ? order[0] : null) ?? null

  if (!view || !c)
    return <Reading what="the skills" note="The first time it looks through every skills folder, which can take a few seconds." error={catalogue.error} failure={failure} />
  const home = c.home ?? null
  const ups = c.skills.map((e) => view.updateOf(e, marketValue)).filter((u) => u !== null)
  const here = harnessesHere(c, view)
  const look = c.skills.filter((e) => needsLook(e, view, here)).length
  const installed = view.HARNESSES.filter((h) => c.installed?.[h] !== false)
  const missing = view.HARNESSES.filter((h) => c.installed?.[h] === false)
  const docs = here.filter((h) => c.evidence?.[h] === 'docs')
  const age = doctorLines(c, view, now)[0]
  const broken = brokenLinks(c, view)

  const foot = (
    <Foot>
      <span className="inline-flex items-center gap-1.5">
        <Lamp state={age?.ok ? 'green' : 'hollow-amber'} decorative />
        {age && upper(age.text)}
      </span>
      {broken.length > 0 && <BrokenLinks links={broken} />}
      {missing.length > 0 && <span>Not on PATH here: {missing.join(', ')}.</span>}
      {docs.length > 0 && <span>{listed(docs)}: from their docs, not checked against the CLI yet.</span>}
    </Foot>
  )
  // With no skill there is nothing to filter: what a skill is, and where to get one.
  if (!c.skills.length)
    return (
      <div data-slot="skills" className="flex h-full min-h-0 flex-col">
        <Empty>
          <EmptyIcon name="book" />
          <EmptyTitle>No skills yet</EmptyTitle>
          <EmptyDescription>A skill is a folder of instructions that a harness reads when its work calls for them. None is in the folders your harnesses read.</EmptyDescription>
          <EmptyContent>
            <a href="#/library/skills/marketplace" className={buttonVariants({ size: 'sm' })}>
              See the marketplace
            </a>
            <Button size="sm" variant="outline" onClick={() => ask(rescan(again))}>
              Look again
            </Button>
          </EmptyContent>
        </Empty>
        {foot}
      </div>
    )

  return (
    <div data-slot="skills" className="@container flex h-full min-h-0 flex-col">
      <Bar>
        <SearchField label="Filter skills" placeholder="Filter by name or text" value={text} onValue={setText} />
        <Choices<Show>
          label="Show"
          value={show}
          onChange={setShow}
          options={[
            { value: 'all', label: 'All', count: c.skills.length },
            { value: 'look', label: 'Needs a look', count: look },
            ...(ups.length ? [{ value: 'updates' as const, label: 'Updates', count: ups.length }] : []),
          ]}
        />
        <Choices<string>
          label="Loaded by"
          value={harness || 'any'}
          onChange={(next) => setHarness(next === 'any' ? '' : next)}
          options={[{ value: 'any', label: 'Any harness' }, ...installed.map((h) => ({ value: h, label: h }))]}
        />
        <span className="flex-1" />
        {ups.length > 1 && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              ask({
                title: `Update ${ups.length} skills to the marketplace's version?`,
                text: 'A copy changed since it was installed is left as it is.',
                action: 'Update all',
                request: { kind: 'skills.update' },
                summary: (state) => <UpdateSummary state={state} view={view} home={home} />,
                onDone: again,
              })
            }
          >
            Update all ({ups.length})
          </Button>
        )}
        <Tip label="Rescan every skills folder">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Rescan every skills folder"
            onClick={() => ask(rescan(again))}
          >
            <Icon name="refresh" size={14} />
          </Button>
        </Tip>
      </Bar>
      {order.length ? (
        <SkillList
          groups={groups}
          order={order}
          current={current}
          onPick={(e) => setPicked(skillKey(e))}
          onOpen={(e) => {
            setPicked(skillKey(e))
            commands.openPanel('skill-install')
          }}
          view={view}
          home={home}
          market={marketValue}
          harnesses={here}
        />
      ) : (
        <div className="min-h-0 flex-1">
          <Say>No skill matches these filters.</Say>
        </div>
      )}
      {foot}
    </div>
  )
}

function SkillList({
  groups,
  order,
  current,
  onPick,
  onOpen,
  view,
  home,
  market,
  harnesses,
}: {
  groups: ReturnType<typeof groupSkills>
  order: Skill[]
  current: Skill | null
  onPick: (entry: Skill) => void
  onOpen: (entry: Skill) => void // double click, or Enter: its pane too, where it is not on screen
  view: SkillsView
  home: string | null
  market: Market | null
  harnesses: string[]
}) {
  const base = useId().replace(/:/g, '')
  const optionId = (e: Skill) => `${base}-skill-${skillKey(e).replace(/[^A-Za-z0-9_-]/g, '_')}`
  // The harnesses are columns where there is room for them beside the name, else a line under it.
  const wide = harnesses.length > 8 ? WIDE.every : harnesses.length > 6 ? WIDE.all : harnesses.length > 3 ? WIDE.many : WIDE.few
  const index = current ? order.indexOf(current) : -1
  const activeId = current ? optionId(current) : undefined
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' })
  }, [activeId])
  const go = (to: number) => {
    const next = order[Math.max(0, Math.min(order.length - 1, to))]
    if (next) onPick(next)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const page = 10
    switch (event.key) {
      case 'ArrowDown':
        go(index + 1)
        break
      case 'ArrowUp':
        go(index < 0 ? 0 : index - 1)
        break
      case 'PageDown':
        go(index + page)
        break
      case 'PageUp':
        go(index - page)
        break
      case 'Home':
        go(0)
        break
      case 'End':
        go(order.length - 1)
        break
      case 'Enter':
        if (current) onOpen(current)
        break
      default:
        return
    }
    event.preventDefault()
  }
  return (
    <div
      role="listbox"
      aria-label="Installed skills"
      tabIndex={0}
      aria-activedescendant={activeId}
      onKeyDown={onKeyDown}
      data-scroll-key="skills"
      style={{ '--harnesses': harnesses.length } as CSSProperties}
      className="min-h-0 flex-1 overflow-auto outline-offset-[-2px]"
    >
      <div aria-hidden="true" className={cn('sticky top-0 z-[2] h-7 border-b border-rule bg-module px-3 label-small text-muted-foreground', wide.head)}>
        <span>Skill</span>
        {harnesses.map((h) => (
          <span key={h} className="mono-code">
            {h}
          </span>
        ))}
      </div>
      {groups.map((group, n) => (
        <div key={group.key} role="group" aria-labelledby={`${base}-group-${n}`}>
          <div
            id={`${base}-group-${n}`}
            className={cn('group-head sticky top-0 z-[1] flex items-baseline gap-2', wide.group)}
          >
            <span className="min-w-0 truncate font-mono text-[12px] text-ink-strong" title={group.key}>
              {group.label}
            </span>
            <span className="mono-meta text-muted-foreground">{group.skills.length}</span>
            <span className="flex-1" />
            <span className="truncate mono-meta text-muted-foreground">{group.readers.length ? `Read by ${group.readers.join(', ')}` : 'No harness reads it'}</span>
          </div>
          {group.skills.map((entry) => {
            const selected = entry === current
            const look = needsLook(entry, view, harnesses)
            const up = view.updateOf(entry, market)
            return (
              <div
                key={skillKey(entry)}
                id={optionId(entry)}
                role="option"
                aria-selected={selected}
                onClick={() => onPick(entry)}
                onDoubleClick={() => onOpen(entry)}
                className={cn('grid cursor-default grid-cols-1 items-center gap-y-0.5 border-b border-rule/60 px-3 py-1.5', wide.row, selected ? 'tile-on' : 'hover:bg-ink/[0.03]')}
              >
                <span className="min-w-0 pr-3">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-mono text-[13px] text-ink-strong">{entry.name}</span>
                    {/* A harness that skips it says so in its own column. */}
                    {look && look.kind !== 'skipped' && (
                      <span className="flex-none mono-meta text-warn-ink" title={look.why}>
                        {upper(look.kind)}
                      </span>
                    )}
                    {up && <span className="flex-none mono-meta text-route">Update</span>}
                  </span>
                  <span className="block truncate text-[12px] text-muted-foreground">{entry.problem ?? entry.description ?? '—'}</span>
                </span>
                <span className={cn('flex flex-wrap gap-x-2.5 gap-y-0.5', wide.cells)}>
                  {harnesses.map((h) => (
                    <Loads key={h} harness={h} entry={entry} view={view} home={home} wide={wide} />
                  ))}
                </span>
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

// The two layouts of the list, by the width of the panel: with up to three harnesses their columns fit
// sooner. (Tailwind reads class names as they are written, so each is written out.)
interface Layout {
  head: string
  row: string
  cells: string
  group: string
  wideOnly: string
  wideHidden: string
  wideBegins: string // in a column of its own the word begins with a capital
}
const WIDE: Record<'few' | 'many' | 'all' | 'every', Layout> = {
  few: {
    head: 'hidden items-center @min-[560px]:grid @min-[560px]:grid-cols-[minmax(0,1fr)_repeat(var(--harnesses),84px)]',
    row: '@min-[560px]:grid-cols-[minmax(0,1fr)_repeat(var(--harnesses),84px)]',
    cells: '@min-[560px]:contents',
    group: '@min-[560px]:top-7',
    wideOnly: 'hidden @min-[560px]:inline',
    wideHidden: '@min-[560px]:sr-only',
    wideBegins: '@min-[560px]:first-letter:uppercase',
  },
  many: {
    head: 'hidden items-center @min-[860px]:grid @min-[860px]:grid-cols-[minmax(0,1fr)_repeat(var(--harnesses),84px)]',
    row: '@min-[860px]:grid-cols-[minmax(0,1fr)_repeat(var(--harnesses),84px)]',
    cells: '@min-[860px]:contents',
    group: '@min-[860px]:top-7',
    wideOnly: 'hidden @min-[860px]:inline',
    wideHidden: '@min-[860px]:sr-only',
    wideBegins: '@min-[860px]:first-letter:uppercase',
  },
  all: {
    head: 'hidden items-center @min-[1060px]:grid @min-[1060px]:grid-cols-[minmax(0,1fr)_repeat(var(--harnesses),84px)]',
    row: '@min-[1060px]:grid-cols-[minmax(0,1fr)_repeat(var(--harnesses),84px)]',
    cells: '@min-[1060px]:contents',
    group: '@min-[1060px]:top-7',
    wideOnly: 'hidden @min-[1060px]:inline',
    wideHidden: '@min-[1060px]:sr-only',
    wideBegins: '@min-[1060px]:first-letter:uppercase',
  },
  every: {
    head: 'hidden items-center @min-[1320px]:grid @min-[1320px]:grid-cols-[minmax(0,1fr)_repeat(var(--harnesses),84px)]',
    row: '@min-[1320px]:grid-cols-[minmax(0,1fr)_repeat(var(--harnesses),84px)]',
    cells: '@min-[1320px]:contents',
    group: '@min-[1320px]:top-7',
    wideOnly: 'hidden @min-[1320px]:inline',
    wideHidden: '@min-[1320px]:sr-only',
    wideBegins: '@min-[1320px]:first-letter:uppercase',
  },
}

// Loads is whether one harness loads a skill: under its name in the columns, with its name in a line.
function Loads({ harness, entry, view, home, wide }: { harness: string; entry: Skill; view: SkillsView; home: string | null; wide: Layout }) {
  const cell = view.cellOf(entry, harness, home)
  if (cell.state === 'none')
    return (
      <span title={upper(cell.title)} className={cn('text-[12px] text-muted-foreground', wide.wideOnly)}>
        <span className="sr-only">{harness} </span>No
      </span>
    )
  const skips = cell.state === 'skip'
  return (
    <span title={skips ? `${harness} ${whySkipped(cell.title, harness)}` : cell.title} className={cn('inline-flex items-center gap-1.5 text-[12px]', skips ? 'text-warn-ink' : 'text-ink-2')}>
      <Lamp state={skips || cell.clash ? 'hollow-amber' : 'green'} decorative />
      <span className={wide.wideHidden}>{harness} </span>
      <span className={cn(wide.wideBegins, !skips && wide.wideOnly)}>{skips ? 'skips' : 'loads'}</span>
    </span>
  )
}

function BrokenLinks({ links }: { links: ReturnType<typeof brokenLinks> }) {
  return (
    <Popover>
      <PopoverTrigger className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm text-warn-ink underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-route">
        <Lamp state="hollow-amber" decorative />
        {links.length} broken {links.length === 1 ? 'link' : 'links'}
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="max-h-72 w-[448px] gap-1 overflow-auto p-3">
        <PopoverTitle>Links whose target is gone</PopoverTitle>
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {links.map((l) => (
            <li key={l.path} className="flex flex-col">
              <span className="font-mono text-[12px] wrap-anywhere text-ink"><PathWords text={l.path} /></span>
              <span className="mono-meta wrap-anywhere text-muted-foreground">
                → {l.target}
                {l.readers.length ? ` · read by ${l.readers.join(', ')}` : ''}
              </span>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  )
}
