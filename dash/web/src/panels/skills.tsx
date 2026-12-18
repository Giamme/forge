// Skills (H3, #342, board 16 top): the skills on this machine against the harnesses that load them, as
// `forge skills list` shows its matrix: yes, skip (with why) or not read; a clash when two skills answer
// to one name. A skill from the marketplace updates or goes from its row, each through its `forge
// skills` command, shown first. Rescan runs `forge skills scan`. The foot carries the doctor's result.
import { useCallback, useMemo, useState } from 'react'
import { DataGrid } from '@/components/data-grid/data-grid'
import { useDataGrid, type GridColumn } from '@/components/data-grid/grid'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useAsk } from '@/lib/ask'
import { doctorLines, useCatalogue, useMarket, useSkillsView, type Catalogue, type Market, type Skill, type SkillsView } from '@/lib/skills'
import { useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { Bar, Foot, Say } from './library-parts'
import { RemoveSummary, UpdateSummary } from './skills-parts'

export default function SkillsPanel() {
  const { view, failure } = useSkillsView()
  const [version, setVersion] = useState(0)
  const [catalogue] = useCatalogue(version)
  const [market] = useMarket(0)
  const [text, setText] = useState('')
  const [harness, setHarness] = useState('')
  const ask = useAsk()
  const now = useNow(60_000) / 1000
  const again = useCallback(() => setVersion((n) => n + 1), [])
  const rows = useMemo(() => (view && catalogue.value ? view.filterSkills(catalogue.value.skills, { text, harness }) : []), [view, catalogue.value, text, harness])
  const columns = useMemo(
    () => (view && catalogue.value ? skillColumns(view, catalogue.value, market.value ?? null, ask, again) : []),
    [view, catalogue.value, market.value, ask, again],
  )
  const table = useDataGrid({ id: 'skills', columns, data: rows, getRowId: (row) => row.id ?? row.name })

  if (failure) return <Say alert>{`forge-ui's skills helpers did not load: ${failure}.`}</Say>
  if (!view || !catalogue.value)
    return (
      <Say busy={catalogue.loading} alert={!!catalogue.error}>
        {catalogue.error
          ? `forge could not read the skills catalogue: ${catalogue.error}.`
          : 'Reading the catalogue. The first read scans every skills folder, so it can take a few seconds.'}
      </Say>
    )
  const c = catalogue.value
  const ups = c.skills.map((e) => view.updateOf(e, market.value ?? null)).filter((u) => u !== null)
  const missing = view.HARNESSES.filter((h) => c.installed?.[h] === false)
  const docs = view.HARNESSES.filter((h) => c.evidence?.[h] === 'docs')
  const doctor = doctorLines(c, view, now)

  return (
    <div data-slot="skills" className="flex h-full min-h-0 flex-col">
      <Bar>
        <Input size="sm" aria-label="Filter skills" placeholder="Filter" value={text} onChange={(e) => setText(e.target.value)} className="w-40" />
        <label className="flex items-center gap-1.5">
          <span className="label-small text-muted-foreground">Loaded by</span>
          <NativeSelect size="sm" value={harness} onChange={(e) => setHarness(e.target.value)}>
            <NativeSelectOption value="">any harness</NativeSelectOption>
            {view.HARNESSES.map((h) => (
              <NativeSelectOption key={h} value={h}>
                {h}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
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
                summary: (state) => <UpdateSummary state={state} view={view} home={c.home} />,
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
      <div className="min-h-0 flex-1">
        <DataGrid
          table={table}
          label="Installed skills"
          rowHeight={44}
          empty={<Say>{c.skills.length ? 'No skill matches these filters.' : 'No skills in the folders the harnesses read. The marketplace installs some.'}</Say>}
        />
      </div>
      <Foot>
        <span>
          {c.skills.length} {c.skills.length === 1 ? 'skill' : 'skills'}
          {c.repo ? `, with the project folders of ${view.short(c.repo, c.home)}` : ''}
          {ups.length ? ` · ${ups.length} ${ups.length === 1 ? 'update' : 'updates'} available` : ''}
        </span>
        {missing.length > 0 && <span>Not on PATH here: {missing.join(', ')}.</span>}
        {docs.length > 0 && <span>{docs.join(' and ')}: from their docs, not checked against the CLI yet.</span>}
      </Foot>
      <section aria-label="Doctor" className="flex flex-none flex-col gap-0.5 border-t border-rule px-3 py-1.5">
        {doctor.map((line) => (
          <span key={`${line.label}:${line.text}`} className="flex items-center gap-2 mono-meta">
            <Lamp state={line.ok ? 'green' : 'amber'} decorative />
            <span className="w-20 flex-none label-small text-muted-foreground">{line.label}</span>
            <span className={cn('min-w-0 truncate', line.ok ? 'text-muted-foreground' : 'text-ink')} title={line.text}>
              {line.text}
            </span>
          </span>
        ))}
      </section>
    </div>
  )
}

function skillColumns(
  view: SkillsView,
  catalogue: Catalogue,
  market: Market | null,
  ask: ReturnType<typeof useAsk>,
  again: () => void,
): GridColumn<Skill>[] {
  const home = catalogue.home ?? null
  return [
    {
      id: 'name',
      header: 'Skill',
      accessorFn: (row) => row.name,
      size: 260,
      minSize: 160,
      meta: { grow: true },
      enableHiding: false,
      cell: ({ row }) => {
        const e = row.original
        const clash = view.clashes(e)
        return (
          <div className="min-w-0" title={[e.id, ...(e.installs ?? []).map((i) => view.short(String((i as { path?: unknown })?.path ?? ''), home))].filter(Boolean).join('\n')}>
            <div className="flex items-center gap-2">
              <span className="truncate font-mono text-[13px] text-ink-strong">{e.name}</span>
              {clash && <span className="label-small text-warn-ink">clash</span>}
            </div>
            {e.problem && <div className="truncate mono-meta text-warn-ink">{e.problem}</div>}
            {e.description && <div className="truncate mono-meta text-muted-foreground">{e.description}</div>}
          </div>
        )
      },
    },
    ...view.HARNESSES.map(
      (h): GridColumn<Skill> => ({
        id: `h-${h}`,
        header: h,
        accessorFn: (row) => ({ yes: 2, skip: 1, none: 0 })[view.cellOf(row, h, home).state],
        size: 96,
        meta: { title: `Whether ${h} loads it` },
        cell: ({ row }) => {
          const cell = view.cellOf(row.original, h, home)
          if (cell.state === 'none')
            return (
              <span title={cell.title} className="mono-meta text-muted-foreground">
                –
              </span>
            )
          return (
            <span title={cell.title} className="inline-flex items-center gap-1.5">
              <Lamp state={cell.state === 'skip' ? 'hollow-amber' : cell.clash ? 'amber' : 'green'} decorative />
              <span className={cn('font-mono text-[12px]', cell.state === 'skip' ? 'text-warn-ink' : 'text-ink')}>{cell.text}</span>
            </span>
          )
        },
      }),
    ),
    {
      id: 'from',
      header: 'From',
      accessorFn: (row) => view.sourceText(row.source, home),
      size: 220,
      cell: ({ getValue }) => (
        <span className="block truncate mono-meta text-muted-foreground" title={getValue() as string}>
          {getValue() as string}
        </span>
      ),
    },
    {
      id: 'version',
      header: 'Version',
      accessorFn: (row) => row.version ?? (row.source as { version?: string } | null)?.version ?? '',
      size: 90,
      cell: ({ getValue }) => <span className="mono-meta text-ink">{(getValue() as string) || '—'}</span>,
    },
    {
      id: 'actions',
      header: 'Update or remove',
      enableSorting: false,
      size: 200,
      cell: ({ row }) => {
        const e = row.original
        const name = view.marketName(e)
        const up = view.updateOf(e, market)
        const folders = (e.installs ?? []).map((i) => view.short(String((i as { path?: unknown })?.path ?? ''), home)).filter(Boolean)
        return (
          <span className="flex flex-wrap items-center gap-1.5">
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
                {(e.source as { kind?: string } | null)?.kind === 'plugin' ? 'from a plugin: its harness manages it' : 'not from the marketplace'}
              </span>
            )}
          </span>
        )
      },
    },
  ]
}
