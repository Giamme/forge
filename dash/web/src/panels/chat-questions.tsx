// What the agent of a chat asks, with answers to press (an extension's page says it over the bridge: chat.context). It is the
// end of the talk until the person says something: one question is answered by one press, several are sent together. Their
// own words in the composer do as well.
import { useId, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import type { Question } from '@/lib/extension-chats'
import { radioKeys } from '@/lib/radio-keys'
import { cn } from '@/lib/utils'
import { counted } from '@/lib/words'

const OPTION = 'flex w-full flex-col gap-0.5 rounded-small border px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-route disabled:opacity-60'

export function Questions({ asks, disabled, onAnswer }: { asks: readonly Question[]; disabled: boolean; onAnswer: (text: string) => void }) {
  const [picked, setPicked] = useState<Readonly<Record<number, string>>>({})
  const alone = asks.length === 1
  const answered = asks.filter((_, i) => picked[i] !== undefined).length
  return (
    <section data-slot="questions" aria-label={alone ? 'A question for you' : 'Questions for you'} className="flex flex-col gap-3.5 rounded-panel border border-rule-2 bg-module px-3 py-3">
      {asks.map((ask, i) => (
        <One
          key={ask.title}
          ask={ask}
          disabled={disabled}
          picked={picked[i]}
          onPick={(title) => (alone ? onAnswer(wordsFor([ask], [title])) : setPicked({ ...picked, [i]: title }))}
          radio={!alone}
        />
      ))}
      {!alone && (
        <div className="flex items-center gap-2.5">
          <Button size="sm" disabled={disabled || !answered} onClick={() => onAnswer(wordsFor(asks, picked))}>
            <Icon name="arrow" size={12} />
            {answered < asks.length && answered ? `Send ${counted(answered, 'answer')}` : 'Send the answers'}
          </Button>
          {answered > 0 && answered < asks.length && <span className="text-[12px] text-muted-foreground">{`${asks.length - answered} still open`}</span>}
        </div>
      )}
    </section>
  )
}

function One({ ask, disabled, picked, onPick, radio }: { ask: Question; disabled: boolean; picked?: string; onPick: (title: string) => void; radio: boolean }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-2">
        <Lamp state="hollow-red" decorative className="mt-[5px]" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 id={id} className="m-0 text-[14px] leading-snug font-medium text-pretty text-ink-strong">
            {ask.title}
          </h3>
          {ask.text && <p className="m-0 text-[13px] leading-snug text-pretty text-ink-2">{ask.text}</p>}
        </div>
      </div>
      {ask.options.length > 0 && (
        <div role={radio ? 'radiogroup' : 'group'} aria-labelledby={id} onKeyDown={radio ? radioKeys : undefined} className="flex flex-col gap-1.5">
          {ask.options.map(({ title, text }, i) => {
            const on = picked === title
            return (
              <button
                key={title}
                type="button"
                role={radio ? 'radio' : undefined}
                aria-checked={radio ? on : undefined}
                tabIndex={radio && !(on || (picked === undefined && i === 0)) ? -1 : 0}
                disabled={disabled}
                onClick={() => onPick(title)}
                className={cn(OPTION, on ? 'border-route bg-key-hover' : 'border-rule-2 bg-transparent not-disabled:hover:bg-key-hover')}
              >
                <span className="text-[13.5px] leading-snug font-medium text-ink-strong">{title}</span>
                {text && <span className="text-[13px] leading-snug text-pretty text-ink-2">{text}</span>}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// wordsFor is what the person says by it: each question that they answered, and its answer on the line below.
function wordsFor(asks: readonly Question[], picked: Readonly<Record<number, string>> | readonly string[]): string {
  return asks.flatMap(({ title }, i) => (picked[i as keyof typeof picked] === undefined ? [] : [`${title}\n${String(picked[i as keyof typeof picked])}`])).join('\n\n')
}
