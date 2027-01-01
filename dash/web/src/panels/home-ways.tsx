// The ways to start, under Home's composer: what one would pick each extension that is on for ("Draw a screen"). A press has
// its agent answer, and the composer asks for what that needs; another one gives it back to Forge. Nothing is sent by it.
import { answerers, sameAgent, type Agent, type Answerer } from '@/lib/chat-who'
import { useInstalledExtensions } from '@/lib/extensions'
import { cn } from '@/lib/utils'
import { chip } from './chip'
import { WhoSign } from './who-chip'

const MOST = 6 // the key that names who answers has the rest

export function Ways({ at, onPick }: { at: Agent | null; onPick: (to: Answerer | null) => void }) {
  const all = answerers(useInstalledExtensions()?.extensions).filter((one) => one.at)
  const ways = all.slice(0, MOST)
  if (!ways.length) return null
  return (
    <div role="group" aria-label="Ways to start" data-moves="leaves" style={{ '--moves-as': 'ways' } as React.CSSProperties} className="flex flex-wrap justify-center gap-1.5">
      {ways.map((one) => {
        const picked = sameAgent(one.at, at)
        return (
          <button
            key={`${one.at!.key} ${one.at!.chat}`}
            type="button"
            aria-pressed={picked}
            title={`${one.agent}, of ${one.name}: ${one.does}`}
            onClick={() => onPick(picked ? null : one)}
            className={cn(chip, 'bg-field/70 px-2.5 aria-pressed:border-route aria-pressed:bg-key-hover aria-pressed:text-ink-strong')}
          >
            <WhoSign who={one} />
            <span className="truncate">{one.start}</span>
          </button>
        )
      })}
    </div>
  )
}
