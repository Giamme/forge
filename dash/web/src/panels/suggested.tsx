// The card that Forge suggests an extension with, at the end of an answer: what it would do, one key that hands the chat over
// with that as the first thing to do, and "Not now". Nothing happens until one is pressed. Left for now it is a line, still with
// its key, and once it is taken the talk goes on without it.
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { answerersOf, notOn, type Answerer } from '@/lib/chat-who'
import { useInstalledExtensions, type Extension } from '@/lib/extensions'
import { keyOf, type Suggested } from '@/lib/suggested'
import { waitsForOk } from './extension-words'
import { TurnOn } from './turn-on'
import { WhoSign } from './who-chip'

interface SuggestedCardProps {
  suggested: Suggested
  disabled?: boolean // somebody answers, or the app is read-only
  onTake?: (to: Answerer, ask: string) => void // none where the chat is only read
  onLeave?: (extension: string) => void
}

export function SuggestedCard({ suggested: { suggestion, stands }, disabled, onTake, onLeave }: SuggestedCardProps) {
  const extensions = useInstalledExtensions()?.extensions ?? []
  const [asked, setAsked] = useState<Extension | null>(null)
  const off = notOn(extensions).find(({ id }) => id === suggestion.extension)
  const from = extensions.find(({ id, state }) => id === suggestion.extension && state === 'on') ?? off
  const who = from && answerersOf(from)[0]
  if (!who) return null // it is gone, or was never there
  const take = () => (off ? setAsked(off) : onTake?.(who, suggestion.ask))
  if (stands === 'taken') return null // the line below it says who answers from there
  const key = onTake && (
    <Button size="sm" variant={stands === 'open' ? 'default' : 'ghost'} disabled={disabled} onClick={take}>
      {keyOf(suggestion, who)}
    </Button>
  )
  return (
    <>
      {stands === 'open' ? (
        <section data-slot="suggested" aria-label={`Forge suggests ${who.name}`} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-panel border border-rule-2 bg-module px-3.5 py-3">
          <span className="row-span-2 grid size-8 place-items-center rounded-small border border-rule bg-key text-ink-strong">
            <WhoSign who={who} size={16} />
          </span>
          <h3 className="m-0 text-[14px] leading-snug font-semibold text-balance text-ink-strong">{suggestion.title}</h3>
          <p className="m-0 text-[13px] leading-[1.5] text-pretty text-ink-2">
            {suggestion.text}
            {off && <span className="text-muted-foreground"> {waitsForOk(off) ? `${who.name} is not turned on yet: you are asked first.` : `This turns ${who.name} on.`}</span>}
          </p>
          <div className="col-start-2 mt-2 flex flex-wrap items-center gap-1.5">
            {key}
            {onLeave && (
              <Button size="sm" variant="ghost" title={`Forge does not suggest ${who.name} again in this chat`} onClick={() => onLeave(suggestion.extension)}>
                Not now
              </Button>
            )}
          </div>
        </section>
      ) : (
        <p data-slot="suggested" className="m-0 flex min-h-key-small flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted-foreground">
          <WhoSign who={who} />
          <span className="min-w-0">
            {suggestion.title}. Left for now.
          </span>
          {key}
        </p>
      )}
      {asked && (
        <TurnOn
          extension={asked}
          onClose={() => setAsked(null)}
          onOn={(extension) => {
            setAsked(null)
            const [first] = answerersOf(extension)
            if (first) onTake?.(first, suggestion.ask)
          }}
        />
      )}
    </>
  )
}
