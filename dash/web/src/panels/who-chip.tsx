// WhoChip names who answers in a chat, and gives the chat to another: Forge, or the agent of an extension. The list has those
// that are on, with a field that finds one; the extensions that are off stand behind one line, and are turned on from here,
// after their usual question (turn-on.tsx).
import { useRef, useState } from 'react'
import { Mark } from '@/components/forge/mark'
import { Icon } from '@/components/icons'
import { PickField, PickRows, type PickRow } from '@/components/pick-rows'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { answererOf, answerers, answerersOf, notOn, sameAgent, type Agent, type Answerer, type Who } from '@/lib/chat-who'
import { useInstalledExtensions, type Extension } from '@/lib/extensions'
import { useAppStatus } from '@/lib/live'
import { useOptionKeys } from '@/lib/option-keys'
import { cn } from '@/lib/utils'
import { chip } from './chip'
import { TurnOn } from './turn-on'

// WhoSign is the sign of who answers: Forge's own mark, or the extension's icon.
export function WhoSign({ who, size = 13 }: { who: Who; size?: number }) {
  return who.extension || who.icon !== 'chat' ? <Icon name={who.icon} size={size} className="flex-none" /> : <Mark size={size + 1} className="flex-none" />
}

const within = (text: string, words: readonly string[]) => words.every((word) => text.toLowerCase().includes(word))

interface WhoChipProps {
  at: Agent | null // who has the chat; null: Forge
  gone?: Who // who had it, where that one is not on
  disabled?: boolean
  onPick: (who: Answerer) => void
}

export function WhoChip({ at, gone, disabled, onPick }: WhoChipProps) {
  const extensions = useInstalledExtensions()?.extensions
  const readOnly = useAppStatus()?.read_only ?? false
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [more, setMore] = useState(false)
  const [asked, setAsked] = useState<Extension | null>(null) // the one that is being turned on
  const field = useRef<HTMLInputElement>(null)
  const all = answerers(extensions)
  const now: Who = gone ?? answererOf(at, all)
  const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const pick = (who: Answerer) => {
    setOpen(false)
    onPick(who)
  }
  const off = readOnly ? [] : notOn(extensions)
  const rows: PickRow[] = all
    .filter((who) => within(`${who.name} ${who.agent ?? ''} ${who.does} ${who.start}`, words))
    .map((who) => ({
      id: who.at ? `${who.at.key} ${who.at.chat}` : 'forge',
      icon: <WhoSign who={who} />,
      name: who.name,
      about: who.start || who.does,
      picked: !gone && sameAgent(who.at, at),
      title: who.agent ? `${who.agent}: ${who.does}` : who.does,
      pick: () => pick(who),
    }))
  if (off.length && (words.length || more)) {
    for (const extension of off) {
      const [first] = answerersOf(extension)
      if (!first || !within(`${first.name} ${first.agent ?? ''} ${first.does} ${first.start}`, words)) continue
      rows.push({
        id: `off ${extension.key}`,
        icon: <WhoSign who={first} />,
        name: first.name,
        about: first.start,
        end: 'Turn on',
        quiet: true,
        title: `${first.name} is not on`,
        pick: () => {
          setOpen(false)
          setAsked(extension)
        },
      })
    }
  } else if (off.length) {
    rows.push({ id: 'more', icon: 'plus', name: `${off.length} more ${off.length === 1 ? 'is' : 'are'} not turned on`, quiet: true, pick: () => setMore(true) })
  }
  const keys = useOptionKeys({ count: rows.length, first: words.length ? true : Math.max(0, rows.findIndex((row) => row.picked)), onPick: (n) => rows[n].pick() })
  return (
    <>
      <Popover
        open={open}
        onOpenChange={(to) => {
          setTyped('')
          setMore(false)
          keys.again()
          setOpen(to)
        }}
      >
        <PopoverTrigger className={cn(chip, (now.extension || gone) && 'border-rule-2 text-ink-strong')} disabled={disabled} title={now.agent ? `Who answers: ${now.agent}, of ${now.name}` : 'Who answers'}>
          <WhoSign who={now} size={12} />
          <span className="sr-only">Who answers: </span>
          <span className="truncate">{now.name}</span>
          <Icon name="chev-d" size={11} />
        </PopoverTrigger>
        <PopoverContent align="start" side="top" initialFocus={field} className="w-80 gap-1 p-2">
          <PopoverTitle className="sr-only">Who answers</PopoverTitle>
          <PickField ref={field} keys={keys} label="Find who answers" placeholder="Find an extension" value={typed} onChange={setTyped} />
          {rows.length > 0 ? (
            <PickRows rows={rows} keys={keys} label="Who can answer" className="max-h-[280px]" />
          ) : (
            <p className="m-0 px-1.5 py-1 text-[12px] text-muted-foreground">No extension here does that.</p>
          )}
        </PopoverContent>
      </Popover>
      {asked && (
        <TurnOn
          extension={asked}
          onClose={() => setAsked(null)}
          onOn={(extension) => {
            setAsked(null)
            const [first] = answerersOf(extension)
            if (first) onPick(first)
          }}
        />
      )}
    </>
  )
}
