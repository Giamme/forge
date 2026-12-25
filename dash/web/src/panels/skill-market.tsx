// Skill marketplace (H3, #342, board 16 bottom): what the Giamme/forge-skills index offers, one card per
// skill with what it is for and its state here: installed, an update ready, or not installed. A card opens it
// in the Skill pane. Its key asks for the install at once, with what that pane has ticked, dry run first.
import { useRef, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { AgainKey } from '@/components/again-key'
import { Reading, Say, Unread } from '@/components/say'
import { SearchField } from '@/components/search-field'
import { Button } from '@/components/ui/button'
import { useAsk } from '@/lib/ask'
import type { Live } from '@/lib/forgedata'
import { useForgeData, useRead } from '@/lib/live'
import {
  defaultHarnesses,
  Market,
  useCatalogue,
  useInstallChoice,
  usePickedSkill,
  useSkillsVersion,
  useSkillsView,
  whyUnread,
  type MarketEntry,
  type SkillsView,
} from '@/lib/skills'
import { agoSaid, useNow } from '@/lib/time'
import { sentence } from '@/lib/words'
import { useCommands } from '@/workbench/context'
import { Bar, Foot } from './library-parts'
import { installAsk, updateAsk } from './skill-asks'

const ANEW = '/api/skills/market?refresh=1' // the index as it is now, not the copy that forge keeps for an hour

export default function SkillMarketPanel() {
  const { view, failure } = useSkillsView()
  const data = useForgeData()
  const [index, setIndex] = useState<{ read: number; again?: boolean; error?: string | null }>({ read: 0 })
  const [version, changed] = useSkillsVersion() // an install or a removal changes what a card says of this machine
  const [market, readNow] = useRead('/api/skills/market', Market, `${index.read} ${version}`)
  // The cards stay while the index is read again. A copy that forge gives next does not say that this failed.
  const again = async () => {
    setIndex(({ read }) => ({ read, again: true }))
    await data.read(ANEW, Market, {}, true)
    const { value, error } = data.readState(ANEW) as Live<Market>
    setIndex(({ read }) => ({ read: read + 1, error: error ?? value?.error }))
  }
  const [catalogue] = useCatalogue(version)
  const [picked, setPicked] = usePickedSkill()
  const [choiceOf] = useInstallChoice()
  const [text, setText] = useState('')
  const commands = useCommands()
  const ask = useAsk()
  const now = useNow(60_000)
  const againKey = useRef<HTMLButtonElement>(null)
  // Once the cards are here, the key that brought them is gone: the one that reads them again has the keyboard then.
  const tryAgain = async () => {
    if ((await readNow()).value) requestAnimationFrame(() => againKey.current?.focus())
  }

  if (view && !market.value && market.error)
    return (
      <div data-slot="skill-market" className="flex h-full min-h-0 flex-col">
        <Unread title="The marketplace could not be read" why={whyUnread(market.error)} onAgain={tryAgain} />
      </div>
    )
  if (!view || !market.value) return <Reading what="the marketplace" failure={failure} />
  const m = market.value
  const failed = index.error ?? m.error
  const shown = view.filterMarket(m.skills, text)
  const open = (entry: MarketEntry) => {
    setPicked(entry.name)
    commands.openPanel('skill-install')
  }
  // The key on a card. With no harness ticked there is nothing to install it for: the pane says so.
  const press = (entry: MarketEntry) => {
    open(entry)
    const place = { view, home: m.home ?? catalogue.value?.home ?? null, onDone: changed }
    if (view.marketState(entry).state === 'outdated') return ask(updateAsk(entry, place))
    const { harnesses, force } = choiceOf(entry.name)
    const ticked = harnesses ?? defaultHarnesses(entry, catalogue.value ?? null, view.HARNESSES)
    const chosen = view.HARNESSES.filter((h) => ticked.includes(h))
    if (chosen.length) ask(installAsk(entry, chosen, force, place))
  }

  return (
    <div data-slot="skill-market" className="flex h-full min-h-0 flex-col">
      <Bar>
        <SearchField label="Filter the marketplace" placeholder="Filter by name or text" value={text} onValue={setText} />
        <span className="flex-1" />
        <span className="mono-code text-muted-foreground">{m.index ? m.index.replace(/^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/.*$/, '$1') : ''}</span>
        <AgainKey ref={againKey} label="Read the index again" onAgain={() => void again()} />
      </Bar>
      {failed && (
        <p role="alert" className="m-0 border-b border-rule px-3 py-2 text-body text-warn-ink">
          The index could not be read just now, so this is the copy from earlier: {sentence(whyUnread(failed))}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-auto">
        {shown.length ? (
          <ul aria-label="Marketplace skills" className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-2.5 p-3">
            {shown.map((entry) => (
              <Card key={entry.name} entry={entry} view={view} picked={entry.name === picked} onOpen={() => open(entry)} onPress={() => press(entry)} />
            ))}
          </ul>
        ) : (
          <Say>{m.skills.length ? 'Nothing matches.' : 'The index lists no skills.'}</Say>
        )}
      </div>
      <Foot>
        <span>
          {m.skills.length} {m.skills.length === 1 ? 'skill' : 'skills'} in the index
          {typeof m.fetched === 'number' ? `, read ${agoSaid(now - m.fetched * 1000)}` : ''}
          {m.cached ? ' (kept for an hour)' : ''}
        </span>
        {index.again && <span>Reading it again</span>}
        {(m.problems ?? []).map((problem) => (
          <span key={problem}>Index: {problem}</span>
        ))}
      </Foot>
    </div>
  )
}

function Card({ entry, view, picked, onOpen, onPress }: { entry: MarketEntry; view: SkillsView; picked: boolean; onOpen: () => void; onPress: () => void }) {
  const state = view.marketState(entry)
  const what = [entry.repo, entry.version, entry.license].filter(Boolean).join(' · ')
  return (
    <li
      aria-label={entry.name}
      data-picked={picked || undefined}
      className="relative card-key flex min-w-0 flex-col gap-1.5 px-3.5 py-3"
    >
      <span className="flex min-h-key-small items-center gap-2">
        <button type="button" aria-pressed={picked} onClick={onOpen} className="min-w-0 flex-1 cursor-pointer truncate rounded-small text-left font-mono text-[13px] font-semibold text-ink-strong after:absolute after:inset-0" title={entry.name}>
          {entry.name}
        </button>
        {!entry.commit ? (
          <span className="flex-none text-[12px] text-muted-foreground" title="The marketplace pins new entries within a day">
            Not pinned yet
          </span>
        ) : state.state === 'installed' ? (
          <span className="inline-flex flex-none items-center gap-1.5 text-[12px] text-ink-2">
            <Lamp state="green" decorative />
            Installed
          </span>
        ) : (
          <Button size="sm" variant={state.state === 'outdated' ? 'default' : 'outline'} onClick={onPress} aria-label={`${state.state === 'outdated' ? 'Update' : 'Install'} ${entry.name}`} className="relative z-10 flex-none">
            {state.state === 'outdated' ? 'Update' : 'Install'}
          </Button>
        )}
      </span>
      {entry.description && <p className="m-0 line-clamp-3 text-body text-pretty text-ink-2">{entry.description}</p>}
      <span className="mt-auto truncate mono-meta text-muted-foreground" title={what}>
        {what}
      </span>
    </li>
  )
}
