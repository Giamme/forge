// Why a model's call gave nothing, as the chat, New run and a task that was not split show it (lib/failure.ts): a sentence,
// what helps, the words of the log, what can be done, and the end of the log for whoever wants it.
import type { ReactNode } from 'react'
import { Fold } from '@/components/fold'
import { Lamp } from '@/components/forge/lamp'
import { ScrollPre } from '@/components/scroll-pre'
import { Button } from '@/components/ui/button'
import type { Failure } from '@/lib/failure'
import { signInLabel } from '@/lib/stops'
import { cn } from '@/lib/utils'
import { signIn } from '@/workbench/by-hand'
import { useCommands } from '@/workbench/context'

// SignInKey opens a terminal with the command that signs one in, where that is what the call lacked. first: it is the one
// key that moves the page on, for without it nothing else there does any good.
export function SignInKey({ failure: { account }, first = false }: { failure: Failure; first?: boolean }) {
  const store = useCommands()
  return account ? (
    <Button size={first ? 'default' : 'sm'} variant={first ? 'default' : 'outline'} onClick={() => void signIn(store, account)}>
      {signInLabel(account)}
    </Button>
  ) : null
}

export function WhyNot({ failure, name, log, large = false, children }: { failure: Failure; name: string; log: string; large?: boolean; children?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-2.5">
      <Lamp state={failure.passes ? 'hollow-amber' : 'red'} decorative className={large ? 'mt-[7px]' : 'mt-[5px]'} />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <p className={cn('m-0 text-ink-strong', large ? 'text-panel' : 'text-item')}>{failure.text}</p>
        {failure.why && <p className="m-0 max-w-[80ch] text-body text-ink-2">{failure.why}</p>}
        {failure.words && <p className="m-0 max-w-full mono-code break-words whitespace-pre-wrap text-ink-2">{failure.words}</p>}
        {children}
        {failure.log && (
          <Fold name={name} title={log} className="mt-1 w-full">
            <ScrollPre label="The end of its log" className="m-0 max-h-60 overflow-auto rounded-small bg-groove px-2.5 py-2 mono-code break-words whitespace-pre-wrap text-ink-2">
              {failure.log}
            </ScrollPre>
          </Fold>
        )}
      </div>
    </div>
  )
}
