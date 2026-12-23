// The Marketplace (G5, board 9): forge's six harnesses, installed or not. A card for each, as the skills have: what it
// is best at, who makes it and under which licence, how many of forge's models run on it and its efforts, and Manage or
// Install. A press anywhere on the card shows it in This harness, as Manage does; Install asks for it too, with the
// exact lines. Below, side by side, what each does with forge. Every claim links to the page it was read from (the
// app's catalogue, internal/harness/catalogue.json).
import { Lamp, type LampState } from '@/components/forge/lamp'
import { Problem } from '@/components/problem'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useAsk } from '@/lib/ask'
import { OFFER_ROWS, useCatalogue, useHarnesses, type CatalogueEntry, type Found, type Offer } from '@/lib/harnesses'
import { followOutside } from '@/lib/outside'
import { usePref } from '@/lib/prefs'
import { cn } from '@/lib/utils'
import { useCommands } from '@/workbench/context'
import type { PanelProps } from '@/workbench/panels'
import { installAsk, useInstall, usePicked } from './harness-logic'
import { HarnessLamp, Source } from './harness-parts'

function isFilter(value: unknown): value is 'all' | 'missing' {
  return value === 'all' || value === 'missing'
}

// The words of the side-by-side table, and their lamps: green it does, hollow green it does in part
// (as files, alongside its own), unlit it does not.
const OFFER_WORDS: Record<string, { word: string; lamp: LampState }> = {
  yes: { word: 'Yes', lamp: 'green' },
  no: { word: 'No', lamp: 'off' },
  additive: { word: 'Additive', lamp: 'hollow-green' },
  attached: { word: 'Attached', lamp: 'green' },
  'as-files': { word: 'As files', lamp: 'hollow-green' },
}

export default function MarketplacePanel(_props: PanelProps) {
  const report = useHarnesses()
  const catalogue = useCatalogue()
  const [picked, pick] = usePicked(report)
  const [filter, setFilter] = usePref<'all' | 'missing'>('harness.market.filter', 'all', isFilter)
  const commands = useCommands()
  const ask = useAsk()
  const [installOf] = useInstall(report)
  const entries = catalogue.value?.harnesses ?? []
  const foundOf = (id: string): Found | undefined => report?.harnesses.find((f) => f.id === id)
  const shown = entries.filter((entry) => filter === 'all' || foundOf(entry.id)?.state === 'missing')

  const show = (id: string) => {
    pick(id)
    commands.openPanel('harness')
  }
  const install = (id: string) => {
    show(id)
    const action = installOf(id)
    if (action && !action.manual) ask(installAsk(id, action))
  }

  if (catalogue.error) {
    return (
      <div data-slot="marketplace" className="h-full overflow-auto">
        <Problem text={`The catalogue could not be read: ${catalogue.error}`} className="px-3 py-3" />
      </div>
    )
  }

  return (
    <div data-slot="marketplace" className="flex h-full min-h-0 flex-col" aria-busy={!catalogue.value || undefined}>
      <div className="flex min-h-9 items-center gap-2 border-b border-rule px-2.5 py-1">
        <span className="min-w-0 flex-1 truncate mono-meta text-muted-foreground" title={catalogue.value?.about}>
          {catalogue.value ? `forge's ${entries.length} harnesses · read ${catalogue.value.checked}` : 'reading…'}
        </span>
        <ToggleGroup size="sm" aria-label="Which harnesses" value={[filter]} onValueChange={(value) => isFilter(value[0]) && setFilter(value[0])}>
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          <ToggleGroupItem value="missing">Not installed</ToggleGroupItem>
        </ToggleGroup>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {catalogue.value && shown.length === 0 ? (
          <Empty className="min-h-full">
            <EmptyIcon name="term" />
            <EmptyTitle>Every harness is installed</EmptyTitle>
            <EmptyDescription>All six of forge's harnesses are on this machine. All shows them.</EmptyDescription>
          </Empty>
        ) : (
          <ul aria-label="Harnesses" className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-2.5 p-3">
            {shown.map((entry) => (
              <Card key={entry.id} entry={entry} found={foundOf(entry.id)} picked={entry.id === picked} onShow={() => show(entry.id)} onInstall={() => install(entry.id)} />
            ))}
          </ul>
        )}
        {entries.length > 0 && <SideBySide entries={entries} />}
      </div>
    </div>
  )
}

function Card({ entry, found, picked, onShow, onInstall }: { entry: CatalogueEntry; found?: Found; picked: boolean; onShow: () => void; onInstall: () => void }) {
  const installed = !!found && found.state !== 'missing'
  const models = found?.models?.length ?? 0
  return (
    <li
      aria-label={entry.id}
      data-harness={entry.id}
      className={cn('relative flex min-w-0 flex-col gap-1.5 rounded-panel border bg-module-2 px-3.5 py-3 transition-[background-color] hover:bg-key-hover', picked ? 'border-route bg-key' : 'border-rule')}
    >
      <div className="flex min-h-key-small items-center gap-2">
        {found ? <HarnessLamp found={found} /> : <Lamp state="off" label="not looked for yet" />}
        <button type="button" aria-pressed={picked} onClick={onShow} className="cursor-pointer rounded-small text-left text-[14px] font-semibold text-ink-strong after:absolute after:inset-0">
          {entry.id}
        </button>
        <span className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">{installed ? (found?.version ?? 'installed') : 'not installed'}</span>
        <Button size="sm" variant="outline" aria-label={`${installed ? 'Manage' : 'Install'} ${entry.id}`} onClick={installed ? onShow : onInstall} className="relative z-10 flex-none">
          {installed ? 'Manage' : 'Install'}
        </Button>
      </div>
      <p className="m-0 text-body text-pretty text-ink">
        {entry.pitch.text} <Source href={entry.pitch.source} className="relative z-10 mono-meta" />
      </p>
      <p className="m-0 mono-meta text-muted-foreground">
        <Source href={entry.maker.source} className="relative z-10">
          {entry.maker.text}
        </Source>{' '}
        ·{' '}
        <Source href={entry.licence.source} className="relative z-10">
          {entry.licence.text}
        </Source>
      </p>
      <p className="m-0 mt-auto pt-0.5 mono-meta text-muted-foreground">
        <span className="font-medium text-ink-strong">{models}</span> {models === 1 ? 'model' : 'models'} · effort{' '}
        <Source href={entry.efforts.source} className="relative z-10">
          {entry.efforts.text}
        </Source>
      </p>
    </li>
  )
}

function OfferCell({ offer }: { offer: Offer }) {
  const shown = OFFER_WORDS[offer.value] ?? { word: offer.value, lamp: 'off' as LampState }
  return (
    <a
      href={offer.source}
      target="_blank"
      rel="noreferrer"
      onClick={followOutside}
      onAuxClick={followOutside}
      title={`Source: ${offer.source}`}
      className={cn('flex items-center gap-[7px] underline-offset-2 hover:underline', shown.lamp === 'off' ? 'text-muted-foreground' : 'text-ink-strong')}
    >
      <Lamp state={shown.lamp} decorative />
      {shown.word}
    </a>
  )
}

// SideBySide is board 9's table: what each harness does with forge, every cell linked to its source.
function SideBySide({ entries }: { entries: CatalogueEntry[] }) {
  return (
    <section aria-label="Side by side" className="flex flex-col">
      <h2 className="m-0 border-b border-rule px-3.5 py-2 label-small text-muted-foreground">Side by side, with forge</h2>
      <Table className="min-w-[720px]">
        <TableHeader>
          <TableRow>
            <TableHead className="w-[28%] pl-3.5">With forge</TableHead>
            {entries.map((entry) => (
              <TableHead key={entry.id} className="text-ink">
                {entry.id}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {OFFER_ROWS.map((row) => (
            <TableRow key={row.key}>
              <TableHead scope="row" className="pl-3.5 text-ink">
                {row.label}
              </TableHead>
              {entries.map((entry) => (
                <TableCell key={entry.id}>
                  <OfferCell offer={entry.offers[row.key]} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  )
}
