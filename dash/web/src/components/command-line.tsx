// A command to copy: the exact text in mono on the field ground, with a Copy key. The app shows the
// commands it would run, and the ones it asks you to run, the same way everywhere.
import { Button } from '@/components/ui/button'
import { useScrollFocus } from '@/lib/scroll-focus'
import { useCopied } from '@/lib/use-copied'
import { cn } from '@/lib/utils'

export function CommandLine({ command, className }: { command: string; className?: string }) {
  const line = useScrollFocus<HTMLElement>()
  const { copied, copy } = useCopied()
  return (
    <div
      data-slot="command-line"
      className={cn('flex items-center gap-2 rounded-md border border-rule bg-field py-1 pr-1 pl-3', className)}
    >
      <code ref={line} role="group" aria-label="Command" className="min-w-0 flex-1 overflow-x-auto font-mono text-[12px] whitespace-pre text-ink-strong outline-offset-[-1px]">
        {command}
      </code>
      <Button variant="ghost" size="sm" onClick={() => copy(command)} aria-label={copied ? `Copied: ${command}` : `Copy: ${command}`}>
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  )
}
