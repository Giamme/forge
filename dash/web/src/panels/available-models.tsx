// Available models: every model this machine can run, from forge's registry and from the harnesses' own
// lists (forge models --scan asks them), grouped by family. Filter by text and harness, "Latest only"
// keeps the newest version of each family, Scan again asks the harnesses again, Update lists has
// opencode fetch its list from models.dev first. The setup page shows the same list, shorter.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '@/components/icons'
import { Lamp } from '@/components/forge/lamp'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { byFamily, claimAutoScan, DEFAULT_FILTER, filterCatalog, noteOf, scannedAgo, sourceOf, type ModelFilter, type ModelsState } from '@/lib/model-scan'
import type { CatalogRow } from '@/lib/profile-draft'
import { useNow } from '@/lib/time'
import { useScrollFocus } from '@/lib/scroll-focus'
import { cn } from '@/lib/utils'
import { Bar, Choices, Foot } from './library-parts'

const HARNESS_ORDER = ['claude', 'codex', 'openclaude', 'opencode', 'antigravity', 'grok']

export function AvailableModels({ models, compact }: { models: ModelsState; compact?: boolean }) {
  const { scan, error, busy, failed, scanNow } = models
  const [filter, setFilter] = useState<ModelFilter>(DEFAULT_FILTER)
  const set = (part: Partial<ModelFilter>) => setFilter((f) => ({ ...f, ...part }))
  const tried = useRef(false)
  const now = useNow(30_000)
  const scroller = useScrollFocus<HTMLDivElement>()
  const never = !!scan?.catalog && !scan.scanned_at
  const canList = HARNESS_ORDER.some((h) => scan?.harnesses[h]?.path && scan.harnesses[h]?.can_list)
  useEffect(() => {
    if (never && canList && !busy && !tried.current && claimAutoScan()) {
      tried.current = true
      void scanNow('scan')
    }
  }, [never, canList, busy, scanNow])

  const catalog = useMemo(() => scan?.catalog ?? [], [scan])
  const shown = useMemo(() => filterCatalog(catalog, filter), [catalog, filter])
  const hidden = useMemo(() => {
    if (!filter.latest) return new Map<string, number>()
    const counts = new Map<string, number>()
    for (const row of filterCatalog(catalog, { ...filter, latest: false })) if (!row.latest) counts.set(row.family, (counts.get(row.family) ?? 0) + 1)
    return counts
  }, [catalog, filter])

  if (!scan) {
    return <p className="m-0 px-3.5 py-3 text-body text-muted-foreground">{error ? `forge could not list the models: ${error}` : 'Reading the models.'}</p>
  }
  if (!scan.catalog) {
    return <p className="m-0 px-3.5 py-3 text-body text-muted-foreground">This forge cannot list the models its harnesses offer: update it (forge update).</p>
  }
  const here = HARNESS_ORDER.filter((h) => scan.harnesses[h]?.path)
  const live = catalog.filter((r) => r.live)
  const families = byFamily(shown)
  const when = scannedAgo(scan.scanned_at, now)
  const opencode = !!scan.harnesses.opencode?.path

  return (
    <div className={cn('flex min-h-0 flex-col', !compact && 'h-full')}>
      <Bar>
        <span className="relative flex min-w-40 flex-[0_1_240px] items-center">
          <Icon name="search" size={13} className="pointer-events-none absolute left-2 text-muted-foreground" />
          <Input size="sm" aria-label="Filter models" placeholder="Filter by name or family" value={filter.text} onChange={(e) => set({ text: e.target.value })} className="w-full pl-7" />
        </span>
        {here.length > 1 && (
          <Choices<string>
            label="Harness"
            value={filter.harness || 'any'}
            onChange={(next) => set({ harness: next === 'any' ? '' : next })}
            options={[{ value: 'any', label: 'Any' }, ...here.map((h) => ({ value: h, label: h, count: live.filter((r) => r.harness === h).length }))]}
          />
        )}
        <label className="flex items-center gap-1.5 text-[12px] text-ink-2">
          <input type="checkbox" checked={filter.latest} onChange={(e) => set({ latest: e.target.checked })} className="accent-route" />
          Latest only
        </label>
        {!compact && (
          <label className="flex items-center gap-1.5 text-[12px] text-ink-2">
            <input type="checkbox" checked={filter.every} onChange={(e) => set({ every: e.target.checked })} className="accent-route" />
            Not runnable here too
          </label>
        )}
        <span className="flex-1" />
        <span className="mono-meta text-muted-foreground" aria-live="polite">
          {busy ? (busy === 'refresh' ? 'Updating the lists…' : 'Asking the harnesses…') : when ? `Scanned ${when}` : 'Harnesses not asked yet'}
        </span>
        <Tip label="Ask every harness here for the models it offers now">
          <Button size="sm" variant="outline" disabled={!!busy || !canList} onClick={() => void scanNow('scan')}>
            <Icon name="refresh" size={13} />
            Scan again
          </Button>
        </Tip>
        {opencode && !compact && (
          <Tip label="opencode fetches its newest list from models.dev, then every harness is asked again">
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void scanNow('refresh')}>
              Update lists
            </Button>
          </Tip>
        )}
      </Bar>
      <div ref={scroller} role="region" aria-label="The models" className={cn('min-h-0 overflow-auto', compact ? 'max-h-[340px]' : 'flex-1')}>
        {shown.length === 0 ? (
          <p className="m-0 px-3.5 py-3 text-body text-muted-foreground">
            {here.length === 0
              ? 'No harness is on this machine yet: install one first (Harnesses, Marketplace).'
              : catalog.length && (filter.text || filter.harness)
                ? 'No model matches the filter.'
                : 'No model runs here yet.'}
          </p>
        ) : (
          <Table aria-label="Available models" className="text-[13px]">
            <TableHeader>
              <TableRow>
                <TableHead>Model</TableHead>
                <TableHead className="w-16">Version</TableHead>
                <TableHead className="w-28">Harness</TableHead>
                <TableHead>A profile names it</TableHead>
                {!compact && <TableHead>Efforts</TableHead>}
                {!compact && <TableHead>From</TableHead>}
              </TableRow>
            </TableHeader>
            {families.map((f) => (
              <TableBody key={f.family} aria-label={f.family}>
                <TableRow className="hover:bg-transparent">
                  <TableHead scope="rowgroup" colSpan={compact ? 4 : 6} className="h-7 bg-module-2 font-mono text-[12px] text-ink-2">
                    {f.family}
                    {hidden.get(f.family) ? <span className="ml-2 font-sans text-[11px] font-normal text-muted-foreground">{`${hidden.get(f.family)} older hidden`}</span> : null}
                  </TableHead>
                </TableRow>
                {f.rows.map((row) => (
                  <ModelRow key={row.key} row={row} compact={compact} />
                ))}
              </TableBody>
            ))}
          </Table>
        )}
      </div>
      <Foot>
        <span>{`${shown.length} shown · ${live.length} you can use${here.length ? ` through ${here.join(', ')}` : ''}`}</span>
        {failed && <span className="text-warn-ink">{`The scan failed: ${failed}`}</span>}
        {scan.problems.map((p) => (
          <span key={p} className="text-warn-ink">
            {p}
          </span>
        ))}
        {!compact && <span>Found on PATH, not checked: a harness can be installed and still not signed in.</span>}
      </Foot>
    </div>
  )
}

function ModelRow({ row, compact }: { row: CatalogRow; compact?: boolean }) {
  const note = noteOf(row)
  const efforts = row.efforts.length > 1 ? `${row.efforts[0]} to ${row.efforts[row.efforts.length - 1]}` : row.efforts[0] ?? '—'
  return (
    <TableRow className={cn(note && 'text-muted-foreground')} title={note ?? undefined}>
      <TableCell className="max-w-0 min-w-48">
        <span className="flex min-w-0 items-center gap-2">
          <span className={cn('truncate font-mono text-[12px]', note ? 'text-muted-foreground' : 'text-ink-strong')} title={row.model}>
            {row.model}
          </span>
          {row.default && <span className="label-small text-muted-foreground">default</span>}
          {!row.latest && <span className="label-small text-muted-foreground">older</span>}
        </span>
        {(row.name || note) && <span className="block truncate text-[11px] text-muted-foreground">{[row.name, note].filter(Boolean).join(' · ')}</span>}
      </TableCell>
      <TableCell className="font-mono text-[12px]">{row.version || '—'}</TableCell>
      <TableCell>
        <span className="inline-flex items-center gap-1.5 font-mono text-[12px]">
          <Lamp state={row.here ? 'green' : 'off'} label={row.here ? `${row.harness} is here` : `${row.harness} is not here`} />
          {row.harness}
        </span>
      </TableCell>
      <TableCell className="max-w-0 min-w-40">
        <span className="block truncate font-mono text-[12px] text-ink-2" title={row.spec ?? undefined}>
          {row.spec ?? '—'}
        </span>
      </TableCell>
      {!compact && <TableCell className="font-mono text-[12px] whitespace-nowrap">{efforts}</TableCell>}
      {!compact && <TableCell className="text-[12px] whitespace-nowrap text-muted-foreground">{sourceOf(row)}</TableCell>}
    </TableRow>
  )
}

