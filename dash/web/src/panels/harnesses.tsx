// The Harnesses panel (G3, board 8; the Home layout's right dock in short): forge's eleven agent CLIs on
// this machine. One row each: its lamp, the version installed and "update ready" when its channel offers
// a newer one, the models forge's registry runs on it, what uses it now, and its next key (Update,
// Install, Link forge). Picking a row shows it in This harness. Check now asks the channels again; Scan
// looks at the machine again. Every key that changes something asks first, with the exact lines.
import { useCallback, useRef, useState } from 'react'
import { Icon } from '@/components/icons'
import { Problem } from '@/components/problem'
import { Say } from '@/components/say'
import { Tip } from '@/components/tooltip-button'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAsk } from '@/lib/ask'
import {
  checkHarnesses,
  isHarnessId,
  newestOf,
  scanHarnesses,
  skillNeedsLink,
  useHarnesses,
  useHarnessUsage,
  useScanAgain,
  useSkipped,
  type Found,
  type Report,
  type Use,
} from '@/lib/harnesses'
import { useNarrow } from '@/lib/size'
import { moment, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useCommands } from '@/workbench/context'
import { useAddressPick } from '@/workbench/library-picks'
import type { PanelProps } from '@/workbench/panels'
import { checkedText, installAsk, linkAsk, updateAsk, useInstall, usePicked, usesText } from './harness-logic'
import { HarnessLamp } from './harness-parts'
import { OpenSession } from './open-session'

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

// The next key of a harness: what the row offers first.
type Next = { label: string; act: () => void; primary?: boolean } | null

export default function HarnessesPanel(_props: PanelProps) {
  const report = useHarnesses()
  useScanAgain(report, 60_000)
  const box = useRef<HTMLDivElement>(null)
  const [narrow, measure] = useNarrow(560) // as wide as the table is at least
  const usage = useHarnessUsage(box)
  const root = useCallback(
    (element: HTMLDivElement | null) => {
      box.current = element
      measure(element)
    },
    [measure],
  )
  return (
    <div
      ref={root}
      data-slot="harnesses"
      className="flex h-full min-h-0 flex-col"
      aria-busy={!report || undefined}
    >
      {report ? (
        <Body report={report} narrow={narrow} usage={usage} />
      ) : (
        <Say aria-busy="true">Looking for the harnesses.</Say>
      )}
    </div>
  )
}

function Body({ report, narrow, usage }: { report: Report; narrow: boolean; usage: { uses?: Use[]; detail?: string } }) {
  const [picked, pick] = usePicked(report)
  useAddressPick('harness', (id) => isHarnessId(id) && pick(id))
  const skipped = useSkipped()
  const ask = useAsk()
  const commands = useCommands()
  const now = useNow(30_000)
  const [error, setError] = useState<string | null>(null)
  const [installOf] = useInstall(report)

  const usesOf = (id: string): Use[] => (usage.uses ?? []).filter((use) => use.harness === id)
  const installed = report.harnesses.filter((f) => f.state !== 'missing')
  const show = (id: string) => {
    pick(id)
    commands.openPanel('harness')
  }
  const next = (f: Found): Next => {
    if (f.state === 'missing') {
      const action = installOf(f.id)
      return {
        label: 'Install',
        act: () => {
          show(f.id)
          if (action && !action.manual) ask(installAsk(f.id, action))
        },
      }
    }
    const newest = newestOf(report, f.id, skipped[f.id])
    const update = report.update[f.id]
    if (newest?.state === 'ready') {
      // A key on a row also picks it: This harness follows what is being changed, during and after.
      if (update?.lines?.length && !update.manual)
        return {
          label: 'Update',
          act: () => {
            pick(f.id)
            ask(updateAsk(f, newest, usesOf(f.id)))
          },
          primary: true,
        }
      return { label: 'Update', act: () => show(f.id) }
    }
    if (skillNeedsLink(f.skill) && report.link)
      return {
        label: 'Link forge',
        act: () => {
          pick(f.id)
          ask(linkAsk())
        },
      }
    if (f.state === 'off-path' || !f.version) return { label: 'Why', act: () => show(f.id) }
    return null
  }
  const run = (action: () => Promise<unknown>) => action().then(() => setError(null), (failure: unknown) => setError(message(failure)))

  const toolbar = (
    <div className="flex min-h-9 flex-wrap items-center gap-1.5 border-b border-rule px-2.5 py-1">
      <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2" title={report.last_check ? moment(report.last_check) : undefined}>
        {checkedText(report, now)}
      </span>
      <Tip label="Ask each installed harness's channel for its newest version now">
        <Button variant="outline" size="sm" disabled={report.checking || installed.length === 0} onClick={() => run(checkHarnesses)}>
          Check now
        </Button>
      </Tip>
      <Tip label="Look at this machine again: PATH and the usual folders">
        <Button variant="outline" size="sm" disabled={report.scanning} onClick={() => run(scanHarnesses)}>
          {report.scanning ? 'Scanning…' : 'Scan'}
        </Button>
      </Tip>
    </div>
  )

  return (
    <>
      {toolbar}
      <Problem text={error} className="border-b border-rule px-3 py-1.5" />
      <div className="min-h-0 flex-1 overflow-auto">
        {installed.length === 0 && !report.scanning ? (
          <Empty className="min-h-full">
            <EmptyIcon name="term" />
            <EmptyTitle>No harness on this machine</EmptyTitle>
            <EmptyDescription>
              forge works with eleven agent CLIs, and none was found on PATH or in the usual folders. The Marketplace says what each offers, and installs one.
            </EmptyDescription>
            <EmptyContent>
              <Button onClick={() => commands.openPanel('marketplace')}>Open the Marketplace</Button>
            </EmptyContent>
          </Empty>
        ) : narrow ? (
          <ul aria-label="Harnesses" className="m-0 list-none p-0">
            {report.harnesses.map((f) => (
              <ShortRow key={f.id} found={f} report={report} picked={f.id === picked} next={next(f)} onPick={() => pick(f.id)} skipped={skipped[f.id]} />
            ))}
          </ul>
        ) : (
          <Table aria-label="Harnesses" className="min-w-[560px]">
            <TableHeader>
              <TableRow>
                <TableHead className="w-[26%] pl-3.5">Harness</TableHead>
                <TableHead className="w-[30%]">Version</TableHead>
                <TableHead className="w-[12%]">Models</TableHead>
                <TableHead className="w-[17%]">In use</TableHead>
                <TableHead className="w-[15%]">
                  <span className="sr-only">Next</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.harnesses.map((f) => {
                const uses = usesOf(f.id)
                const key = next(f)
                const selected = f.id === picked
                return (
                  <TableRow
                    key={f.id}
                    aria-selected={selected}
                    data-harness={f.id}
                    presses
                    onClick={() => pick(f.id)}
                  >
                    <TableHead scope="row" className="pl-3.5">
                      <span className="flex items-center gap-2">
                        <HarnessLamp found={f} />
                        <button
                          type="button"
                          className={cn('cursor-pointer text-[15px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-route', f.state === 'missing' ? 'text-ink-2' : 'text-ink-strong')}
                          aria-pressed={selected}
                          onClick={(event) => {
                            event.stopPropagation()
                            pick(f.id)
                          }}
                        >
                          {f.id}
                        </button>
                      </span>
                    </TableHead>
                    <TableCell>
                      <Version found={f} report={report} skipped={skipped[f.id]} />
                    </TableCell>
                    <TableCell className="tabular-nums text-ink">{f.models?.length ?? 0}</TableCell>
                    <TableCell>
                      {f.state === 'missing' ? null : uses.length ? (
                        <span className="text-ink-strong" title={uses.map((use) => use.title).join('\n')}>
                          {usesText(uses)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">{usage.uses ? 'idle' : ''}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {key ? (
                        <Button
                          size="sm"
                          variant={key.primary ? 'default' : 'outline'}
                          aria-label={`${key.label} ${f.id}`}
                          onClick={(event) => {
                            event.stopPropagation()
                            key.act()
                          }}
                        >
                          {key.label}
                        </Button>
                      ) : (
                        <OpenSession harness={f.id} size="sm" variant="outline" disabled={report.read_only} aria-label={`Open ${f.id}`} onPick={() => pick(f.id)}>
                          Open
                        </OpenSession>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </div>
      <Footer report={report} usageDetail={usage.detail} onMarket={() => commands.openPanel('marketplace')} />
    </>
  )
}

function Version({ found, report, skipped }: { found: Found; report: Report; skipped?: string }) {
  if (found.state === 'missing') return <span className="text-muted-foreground">Not installed</span>
  const newest = newestOf(report, found.id, skipped)
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-[13px] text-ink">
      {found.version ? <span>{found.version}</span> : <span className="relative text-muted-foreground" title={found.broken}>no version</span>}
      {newest?.state === 'ready' && newest.version && <Badge variant="warn">{newest.version} ready</Badge>}
      {found.state === 'off-path' && <span className="text-muted-foreground">not on PATH</span>}
    </span>
  )
}

// ShortRow is a harness in a narrow dock: lamp, name, version and the next key.
function ShortRow({
  found,
  report,
  picked,
  next,
  onPick,
  skipped,
}: {
  found: Found
  report: Report
  picked: boolean
  next: Next
  onPick: () => void
  skipped?: string
}) {
  return (
    <li
      data-harness={found.id}
      className={cn('relative flex min-h-9 items-center gap-2 border-b border-rule px-3', picked ? 'tile-on' : 'hover:bg-module-2/60')}
    >
      <HarnessLamp found={found} />
      <button
        type="button"
        aria-pressed={picked}
        className={cn('min-w-0 flex-1 cursor-pointer truncate text-left font-semibold outline-none after:absolute after:inset-0 focus-visible:ring-2 focus-visible:ring-route', found.state === 'missing' ? 'text-ink-2' : 'text-ink-strong')}
        onClick={onPick}
      >
        {found.id}
      </button>
      <Version found={found} report={report} skipped={skipped} />
      {next && (
        <Button size="sm" variant={next.primary ? 'default' : 'outline'} aria-label={`${next.label} ${found.id}`} onClick={next.act} className="relative">
          {next.label}
        </Button>
      )}
    </li>
  )
}

function Footer({ report, usageDetail, onMarket }: { report: Report; usageDetail?: string; onMarket: () => void }) {
  const looked = report.looked ?? []
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-rule px-3 py-2 mono-meta text-muted-foreground">
      <span title={looked.length ? looked.join('\n') : undefined}>
        Looked in PATH{looked.length ? ` and ${looked.length} known ${looked.length === 1 ? 'folder' : 'folders'}` : ''}
      </span>
      {report.doctor && <span className="text-warn-ink">{report.doctor}</span>}
      {usageDetail && <span className="text-warn-ink">{usageDetail}</span>}
      <span className="flex-1" />
      <Button variant="link" size="sm" onClick={onMarket}>
        <Icon name="blocks" size={13} />
        Marketplace
      </Button>
    </div>
  )
}
