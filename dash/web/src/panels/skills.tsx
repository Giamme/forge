// Skills (H3, #342, board 16 top): the skills on this machine, listed by the folder they sit in, each
// folder with the harnesses that read it, and the picked skill in full beside the list: which harness
// loads it (or skips it, and why), where it is, where it came from, and its update or removal, each
// through its `forge skills` command, shown first. A machine can hold hundreds of skills, so the list
// filters by text, by harness and by what needs a look, and moves with the arrow keys. Rescan runs
// `forge skills scan`. The foot carries the doctor's result in one line.
import { useAddressPick } from '@/workbench/library-picks'
import { useCallback, useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { useAsk } from '@/lib/ask'
import { brokenLinks, groupSkills, loaders, needsLook } from '@/lib/skill-groups'
import { doctorLines, useCatalogue, useMarket, useSkillsView, type Catalogue, type Market, type Skill, type SkillsView } from '@/lib/skills'
import { useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { Bar, Choices, Foot, Say } from './library-parts'
import { RemoveSummary, UpdateSummary } from './skills-parts'

type Show = 'all' | 'look' | 'updates'

export default function SkillsPanel() {
  const { view, failure } = useSkillsView()
  const [version, setVersion] = useState(0)
  const [catalogue] = useCatalogue(version)
  const [market] = useMarket(0)
  const [text, setText] = useState('')
  const [harness, setHarness] = useState('')
  const [show, setShow] = useState<Show>('all')
  const [picked, setPicked] = useState<string | null>(null)
  useAddressPick('skill', setPicked)
  const ask = useAsk()
  const now = useNow(60_000) / 1000
  const again = useCallback(() => setVersion((n) => n + 1), [])
  const c = catalogue.value
  const marketValue = market.value ?? null

  const rows = useMemo(() => {
    if (!view || !c) return []
    const found = view.filterSkills(c.skills, { text, harness })
    if (show === 'look') return found.filter((e) => needsLook(e, view))
    if (show === 'updates') return found.filter((e) => view.updateOf(e, marketValue))
    return found
  }, [view, c, text, harness, show, marketValue])
  const groups = useMemo(() => (view && c ? groupSkills(rows, c, view) : []), [view, c, rows])
  const order = useMemo(() => groups.flatMap((g) => g.skills), [groups])
  const idOf = (e: Skill) => e.id ?? e.name
  const current = order.find((e) => idOf(e) === picked) ?? order[0] ?? null

  if (failure) return <Say alert>{`forge-ui's skills helpers did not load: ${failure}.`}</Say>
  if (!view || !c)
    return (
      <Say busy={catalogue.loading} alert={!!catalogue.error}>
        {catalogue.error
          ? `forge could not read the skills catalogue: ${catalogue.error}.`
          : 'Reading the catalogue. The first read scans every skills folder, so it can take a few seconds.'}
      </Say>
    )
  const home = c.home ?? null
  const ups = c.skills.map((e) => view.updateOf(e, marketValue)).filter((u) => u !== null)
  const look = c.skills.filter((e) => needsLook(e, view)).length
  const installed = view.HARNESSES.filter((h) => c.installed?.[h] !== false)
  const missing = view.HARNESSES.filter((h) => c.installed?.[h] === false)
  const docs = view.HARNESSES.filter((h) => c.evidence?.[h] === 'docs')
  const age = doctorLines(c, view, now)[0]
  const broken = brokenLinks(c, view)

  return (
    <div data-slot="skills" className="@container flex h-full min-h-0 flex-col">
      <Bar>
        <span className="relative flex min-w-40 flex-[0_1_260px] items-center">
          <Icon name="search" size={13} className="pointer-events-none absolute left-2 text-muted-foreground" />
          <Input size="sm" aria-label="Filter skills" placeholder="Filter by name or text" value={text} onChange={(e) => setText(e.target.value)} className="w-full pl-7" />
        </span>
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
            onClick={() =>
              ask({
                title: 'Rescan every skills folder?',
                text: 'forge reads the folders each harness loads skills from again, and saves what it finds as the catalogue.',
                action: 'Rescan',
                request: { kind: 'skills.scan' },
                closeOnDone: true,
                onDone: again,
              })
            }
          >
            <Icon name="refresh" size={14} />
          </Button>
        </Tip>
      </Bar>
      <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)_minmax(0,auto)] @[760px]:grid-cols-[minmax(0,1fr)_minmax(300px,36%)] @[760px]:grid-rows-1">
        {order.length ? (
          <SkillList groups={groups} order={order} current={current} onPick={(e) => setPicked(idOf(e))} view={view} home={home} market={marketValue} />
        ) : (
          <Say>{c.skills.length ? 'No skill matches these filters.' : 'No skills in the folders the harnesses read. The marketplace installs some.'}</Say>
        )}
        <div className="max-h-[45cqh] min-h-0 overflow-auto border-t border-rule @[760px]:max-h-none @[760px]:border-t-0 @[760px]:border-l">
          {current ? (
            <SkillDetail key={idOf(current)} entry={current} view={view} catalogue={c} market={marketValue} ask={ask} again={again} />
          ) : (
            <Say>Pick a skill to see which harness loads it, where it is and where it came from.</Say>
          )}
        </div>
      </div>
      <Foot>
        <span className="inline-flex items-center gap-1.5">
          <Lamp state={age?.ok ? 'green' : 'amber'} decorative />
          {age?.text}
        </span>
        {broken.length > 0 && <BrokenLinks links={broken} />}
        {missing.length > 0 && <span>Not on PATH here: {missing.join(', ')}.</span>}
        {docs.length > 0 && <span>{docs.join(' and ')}: from their docs, not checked against the CLI yet.</span>}
      </Foot>
    </div>
  )
}

function SkillList({
  groups,
  order,
  current,
  onPick,
  view,
  home,
  market,
}: {
  groups: ReturnType<typeof groupSkills>
  order: Skill[]
  current: Skill | null
  onPick: (entry: Skill) => void
  view: SkillsView
  home: string | null
  market: Market | null
}) {
  const base = useId().replace(/:/g, '')
  const optionId = (e: Skill) => `${base}-skill-${(e.id ?? e.name).replace(/[^A-Za-z0-9_-]/g, '_')}`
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
      className="min-h-0 overflow-auto outline-offset-[-2px]"
    >
      {groups.map((group, n) => (
        <div key={group.key} role="group" aria-labelledby={`${base}-group-${n}`}>
          <div
            id={`${base}-group-${n}`}
            className="sticky top-0 z-[1] flex items-baseline gap-2 border-b border-rule bg-panel px-3 py-1.5"
          >
            <span className="min-w-0 truncate font-mono text-[12px] text-ink-strong" title={group.key}>
              {group.label}
            </span>
            <span className="mono-meta text-muted-foreground">{group.skills.length}</span>
            <span className="flex-1" />
            <span className="truncate mono-meta text-muted-foreground">{group.readers.length ? `read by ${group.readers.join(', ')}` : 'no harness reads it'}</span>
          </div>
          {group.skills.map((entry) => {
            const selected = entry === current
            const why = needsLook(entry, view)
            const up = view.updateOf(entry, market)
            return (
              <div
                key={entry.id ?? entry.name}
                id={optionId(entry)}
                role="option"
                aria-selected={selected}
                onClick={() => onPick(entry)}
                className={cn(
                  'flex cursor-default items-center gap-3 border-b border-rule/60 px-3 py-1.5',
                  selected ? 'bg-key-hover' : 'hover:bg-ink/[0.03]',
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-mono text-[13px] text-ink-strong">{entry.name}</span>
                    {why && <span className="flex-none label-small text-warn-ink">{view.clashes(entry) ? 'clash' : 'look'}</span>}
                    {up && <span className="flex-none label-small text-route">update</span>}
                  </span>
                  <span className="block truncate text-[12px] text-muted-foreground">{entry.problem ?? entry.description ?? '—'}</span>
                </span>
                <Loaders entry={entry} view={view} home={home} />
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

function Loaders({ entry, view, home }: { entry: Skill; view: SkillsView; home: string | null }) {
  const list = loaders(entry, view, home)
  if (!list.length) return <span className="flex-none mono-meta text-warn-ink">not loaded</span>
  return (
    <span className="flex flex-none flex-wrap justify-end gap-x-2.5 gap-y-0.5">
      {list.map((l) => (
        <span key={l.harness} title={l.title} className={cn('inline-flex items-center gap-1 font-mono text-[11px]', l.state === 'skip' ? 'text-warn-ink' : 'text-ink-2')}>
          <Lamp state={l.state === 'skip' ? 'hollow-amber' : l.clash ? 'amber' : 'green'} decorative />
          {l.harness}
          {l.state === 'skip' && ' skips'}
        </span>
      ))}
    </span>
  )
}

function SkillDetail({
  entry,
  view,
  catalogue,
  market,
  ask,
  again,
}: {
  entry: Skill
  view: SkillsView
  catalogue: Catalogue
  market: Market | null
  ask: ReturnType<typeof useAsk>
  again: () => void
}) {
  const home = catalogue.home ?? null
  const name = view.marketName(entry)
  const up = view.updateOf(entry, market)
  const why = needsLook(entry, view)
  const folders = (entry.installs ?? []).map((i) => view.short(String((i as { path?: unknown })?.path ?? ''), home)).filter(Boolean)
  const from = view.sourceText(entry.source, home)
  const version = entry.version ?? (entry.source as { version?: string } | null)?.version ?? null
  return (
    <section aria-label={`Skill ${entry.name}`} className="flex flex-col gap-3.5 px-4 py-3">
      <header className="flex flex-col gap-1">
        <h3 className="m-0 font-mono text-[15px] font-semibold break-all text-ink-strong">{entry.name}</h3>
        {why && (
          <span className="flex items-center gap-1.5 text-[12px] text-warn-ink">
            <Lamp state="amber" decorative />
            {why}
          </span>
        )}
      </header>
      {entry.description && <p className="m-0 text-body text-ink">{entry.description}</p>}
      <Part title="Loaded by">
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {view.HARNESSES.map((h) => {
            const cell = view.cellOf(entry, h, home)
            const absent = catalogue.installed?.[h] === false
            return (
              <li key={h} className="flex items-start gap-2 text-[12px]">
                <Lamp
                  className="mt-[3px]"
                  state={cell.state === 'yes' ? (cell.clash ? 'amber' : 'green') : cell.state === 'skip' ? 'hollow-amber' : 'off'}
                  decorative
                />
                <span className={cn('w-24 flex-none font-mono', cell.state === 'none' ? 'text-muted-foreground' : 'text-ink')}>{h}</span>
                <span className={cn('min-w-0', cell.state === 'skip' ? 'text-warn-ink' : 'text-muted-foreground')}>
                  {cell.state === 'yes' ? (cell.clash ? 'loads it, but another skill has its name' : 'loads it') : cell.state === 'skip' ? cell.title.replace(`${h} skips it: `, 'skips it: ') : 'not in a folder it reads'}
                  {absent && ' · not on PATH here'}
                </span>
              </li>
            )
          })}
        </ul>
      </Part>
      <Part title="Where">
        {folders.length ? (
          folders.map((f) => (
            <span key={f} className="block font-mono text-[12px] break-all text-ink">
              {f}
            </span>
          ))
        ) : (
          <span className="text-[12px] text-muted-foreground">—</span>
        )}
      </Part>
      <Part title="From">
        <span className="font-mono text-[12px] break-all text-ink">{from || '—'}</span>
        {(version || entry.license) && (
          <span className="mono-meta text-muted-foreground">{[version && `version ${version}`, entry.license && `licence ${entry.license}`].filter(Boolean).join(' · ')}</span>
        )}
      </Part>
      <div className="flex flex-wrap items-center gap-2">
        {up && (
          <Button
            size="sm"
            onClick={() =>
              ask({
                title: `Update ${up.name} from ${up.from} to ${up.version}?`,
                text: 'A copy changed since it was installed is left as it is.',
                action: 'Update',
                request: { kind: 'skills.update', names: [up.name] },
                summary: (state) => <UpdateSummary state={state} view={view} home={home} />,
                onDone: again,
              })
            }
          >
            Update to {up.version}
          </Button>
        )}
        {name ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              ask({
                title: `Remove ${name}${folders.length ? ` (${folders.join(', ')})` : ''}?`,
                text: `Every harness that reads ${folders.length === 1 ? 'that folder' : 'those folders'} stops loading it.`,
                action: 'Remove',
                destructive: true,
                request: { kind: 'skills.remove', name },
                summary: (state) => <RemoveSummary state={state} view={view} home={home} />,
                onDone: again,
              })
            }
          >
            Remove
          </Button>
        ) : (
          <span className="mono-meta text-muted-foreground">
            {(entry.source as { kind?: string } | null)?.kind === 'plugin' ? 'From a plugin: its harness manages it.' : 'Not from the marketplace: forge leaves it as it is.'}
          </span>
        )}
      </div>
    </section>
  )
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="label-small text-muted-foreground">{title}</span>
      {children}
    </div>
  )
}

function BrokenLinks({ links }: { links: ReturnType<typeof brokenLinks> }) {
  return (
    <Popover>
      <PopoverTrigger className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm text-warn-ink underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-route">
        <Lamp state="amber" decorative />
        {links.length} broken {links.length === 1 ? 'link' : 'links'}
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="max-h-72 w-[28rem] gap-1 overflow-auto p-3">
        <PopoverTitle>Links whose target is gone</PopoverTitle>
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {links.map((l) => (
            <li key={l.path} className="flex flex-col">
              <span className="font-mono text-[12px] break-all text-ink">{l.path}</span>
              <span className="mono-meta break-all text-muted-foreground">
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
