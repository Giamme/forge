// The end of an answer that did not come, or that the user stopped: why, in a sentence, what helps, and Try again, which
// asks the same once more. Only the newest one of a chat has the key.
import { Fold } from '@/components/fold'
import { Lamp } from '@/components/forge/lamp'
import { Markdown } from '@/components/forge/markdown'
import { ScrollPre } from '@/components/scroll-pre'
import { Button } from '@/components/ui/button'
import { failureOf } from '@/lib/chat-failure'
import type { ChatMessage } from '@/lib/chats'
import { useNow } from '@/lib/time'

export function Failed({ message, name, onRetry }: { message: ChatMessage; name: string; onRetry?: () => void }) {
  const failure = failureOf(message, useNow(30_000) / 1000)
  // One line of log is the reason itself, said above.
  const log = failure.log && failure.log.includes('\n') ? failure.log : undefined
  return (
    <div data-slot="chat-failed" className="flex min-w-0 items-start gap-2.5">
      <Lamp state={failure.passes ? 'hollow-amber' : 'red'} decorative className="mt-[5px]" />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <p className="m-0 text-item text-ink-strong">{failure.text}</p>
        {failure.why && <p className="m-0 text-body text-ink-2">{failure.why}</p>}
        {failure.words && <p className="m-0 max-w-full mono-code break-words whitespace-pre-wrap text-ink-2">{failure.words}</p>}
        {onRetry && (
          <Button size="sm" variant="outline" className="mt-1.5" onClick={onRetry}>
            Try again
          </Button>
        )}
        {log && (
          <Fold name={`chat-log:${name}:${message.n}`} title="What it said" className="mt-1 w-full">
            <ScrollPre label="The end of its log" className="m-0 max-h-60 overflow-auto rounded-small bg-groove px-2.5 py-2 mono-code break-words whitespace-pre-wrap text-ink-2">
              {log}
            </ScrollPre>
          </Fold>
        )}
      </div>
    </div>
  )
}

export function Stopped({ message, onRetry }: { message: ChatMessage; onRetry?: () => void }) {
  return (
    <div data-slot="chat-stopped" className="flex min-w-0 flex-col items-start gap-1.5">
      {message.wrote && <Markdown text={message.wrote} className="text-[14px] leading-[1.6] text-ink" />}
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="text-body text-muted-foreground">{message.wrote ? 'You stopped it here.' : 'You stopped it before it answered.'}</span>
        {onRetry && (
          <Button size="sm" variant="outline" onClick={onRetry}>
            Try again
          </Button>
        )}
      </div>
    </div>
  )
}
