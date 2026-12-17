// Skill marketplace (H3, #342, board 16 bottom): what the Giamme/forge-skills index offers, one card per
// skill with its state here: installed, an update ready, or not installed. A card opens it in the
// Install panel, which runs the install's dry run first.
import { useState } from 'react'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useRead } from '@/lib/live'
import { Market, usePickedSkill, useSkillsView, type MarketEntry, type SkillsView } from '@/lib/skills'
import { ago, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useCommands } from '@/workbench/context'
import { Bar, Foot, Say } from './library-parts'

export default function SkillMarketPanel() {
  const { view, failure } = useSkillsView()
  const [refresh, setRefresh] = useState(0)
  // Read again asks forge-ui to fetch the index anew; it keeps a copy for an hour otherwise.
  const [market] = useRead(refresh ? '/api/skills/market?refresh=1' : '/api/skills/market', Market, refresh)
  const [picked, setPicked] = usePickedSkill()
  const [text, setText] = useState('')
  const commands = useCommands()
  const now = useNow(60_000)

  if (failure) return <Say alert>{`forge-ui's skills helpers did not load: ${failure}.`}</Say>
  if (!view || !market.value)
    return (
      <Say busy={market.loading} alert={!!market.error}>
        {market.error ? `forge could not read the marketplace: ${market.error}.` : 'Reading the marketplace index.'}
      </Say>
    )
  const m = market.value
  const shown = view.filterMarket(m.skills, text)
  const open = (entry: MarketEntry) => {
    setPicked(entry.name)
    commands.openPanel('skill-install')
  }

  return (
    <div data-slot="skill-market" className="flex h-full min-h-0 flex-col">
      <Bar>
        <Input size="sm" aria-label="Filter the marketplace" placeholder="Filter" value={text} onChange={(e) => setText(e.target.value)} className="w-40" />
        <span className="flex-1" />
        <span className="mono-meta text-muted-foreground">{m.index ? m.index.replace(/^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/.*$/, '$1') : ''}</span>
        <Tip label="Read the index again">
          <Button variant="ghost" size="icon-sm" aria-label="Read the index again" onClick={() => setRefresh((n) => n + 1)}>
            <Icon name="refresh" size={14} />
          </Button>
        </Tip>
      </Bar>
      {m.error && (
        <p role="alert" className="m-0 border-b border-rule px-3 py-2 text-body text-warn-ink">
          The index could not be read just now, so this is the copy from earlier: {m.error}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-auto">
        {shown.length ? (
          <ul aria-label="Marketplace skills" className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-1.5 p-2.5">
            {shown.map((entry) => (
              <Card key={entry.name} entry={entry} view={view} picked={entry.name === picked} onOpen={() => open(entry)} />
            ))}
          </ul>
        ) : (
          <Say>{m.skills.length ? 'Nothing matches.' : 'The index lists no skills.'}</Say>
        )}
      </div>
      <Foot>
        <span>
          {m.skills.length} {m.skills.length === 1 ? 'skill' : 'skills'} in the index
          {typeof m.fetched === 'number' ? `, read ${ago(now - m.fetched * 1000)}` : ''}
          {m.cached ? ' (kept for an hour)' : ''}
        </span>
        {(m.problems ?? []).map((problem) => (
          <span key={problem}>Index: {problem}</span>
        ))}
      </Foot>
    </div>
  )
}

function Card({ entry, view, picked, onOpen }: { entry: MarketEntry; view: SkillsView; picked: boolean; onOpen: () => void }) {
  const state = view.marketState(entry)
  const pinned = !!entry.commit
  return (
    <li
      aria-label={entry.name}
      className={cn(
        'flex min-h-11 min-w-0 items-center gap-2.5 rounded-md border bg-module-2 px-3 py-1.5',
        picked ? 'border-route' : 'border-rule',
      )}
    >
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 cursor-pointer text-left" title={entry.description ?? undefined}>
        <span className="block truncate font-mono text-[13px] text-ink-strong">{entry.name}</span>
        <span className="block truncate mono-meta text-muted-foreground">
          {entry.repo ?? ''}
          {entry.version ? ` · ${entry.version}` : ''}
        </span>
      </button>
      {!pinned ? (
        <span className="label-small text-[11px] text-muted-foreground" title="The marketplace pins new entries within a day">
          Not pinned yet
        </span>
      ) : picked ? (
        <span className="label-small text-[11px] text-warn-ink">Open</span>
      ) : state.state === 'installed' ? (
        <span className="label-small text-[11px] text-muted-foreground">Installed</span>
      ) : (
        <Button size="sm" variant={state.state === 'outdated' ? 'default' : 'outline'} onClick={onOpen} aria-label={`${state.state === 'outdated' ? 'Update' : 'Install'} ${entry.name}`}>
          {state.state === 'outdated' ? 'Update' : 'Install'}
        </Button>
      )}
    </li>
  )
}
