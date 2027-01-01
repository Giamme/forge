// The end of an answer that did not come, or that the user stopped: why, in a sentence, what helps, and Try again, which
// asks the same once more. Only the newest one of a chat has the key.
import { Button } from '@/components/ui/button'
import { failureOf } from '@/lib/chat-failure'
import type { ChatMessage } from '@/lib/chats'
import { useNow } from '@/lib/time'
import { SignInKey, WhyNot } from './failure'

export function Failed({ message, name, onRetry }: { message: ChatMessage; name: string; onRetry?: () => void }) {
  const failure = failureOf(message, useNow(30_000) / 1000)
  return (
    <div data-slot="chat-failed">
      <WhyNot failure={failure} name={`chat-log:${name}:${message.n}`} log="What it said">
        {onRetry && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <SignInKey failure={failure} />
            <Button size="sm" variant="outline" onClick={onRetry} data-goes-on>
              Try again
            </Button>
          </div>
        )}
      </WhyNot>
    </div>
  )
}

// Stopped stands below what the model had said until then, if anything.
export function Stopped({ said, onRetry }: { said: boolean; onRetry?: () => void }) {
  return (
    <div data-slot="chat-stopped" className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <span className="text-body text-muted-foreground">{said ? 'You stopped it here.' : 'You stopped it before it answered.'}</span>
      {onRetry && (
        <Button size="sm" variant="outline" onClick={onRetry} data-goes-on>
          Try again
        </Button>
      )}
    </div>
  )
}
