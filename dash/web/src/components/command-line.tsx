// A command to copy: the exact text in mono on the field ground, with a Copy key. The app shows the
// commands it would run, and the ones it asks you to run, the same way everywhere. In a narrow place it goes on in the
// next line: all of it is there to read, and no scroll bar lies over it (Safari draws it on the words).
import { PathWords } from '@/components/forge/path-words'
import { Shown } from '@/components/forge/shown'
import { Button } from '@/components/ui/button'
import { useScrollFocus } from '@/lib/scroll-focus'
import { useTyped } from '@/lib/typed'
import { useCopied } from '@/lib/use-copied'
import { cn } from '@/lib/utils'

// CommandWords keeps the words of a command whole at the end of a line, where a browser parts --dry-run after its hyphens.
// One that is longer than the line goes on in the next. A letter that nobody would see stands there by its number: what
// is read is what runs. What is copied is the command as it is. It stands in every place that shows a command in full.
export function CommandWords({ text }: { text: string }) {
  return text.split(/(\s+)/).map((word, i) =>
    i % 2 || !word ? (
      <Shown key={i} text={word} />
    ) : (
      <span key={i} className="inline-block max-w-full">
        <Shown text={word} plain={(part) => <PathWords text={part} />} />
      </span>
    ),
  )
}

// CommandLine is a command to type, or several of which each runs once the one before it has gone well.
export function CommandLine({ command: given, className }: { command: string | string[]; className?: string }) {
  const command = useTyped(given)
  const line = useScrollFocus<HTMLElement>()
  const { copied, copy } = useCopied()
  return (
    <div
      data-slot="command-line"
      className={cn('flex items-start gap-2 rounded-md border border-rule bg-field py-1 pr-1 pl-3', className)}
    >
      <code
        ref={line}
        role="group"
        aria-label="Command"
        className="max-h-[122px] min-w-0 flex-1 overflow-y-auto py-1 font-mono text-[12px] leading-[19px] [overflow-wrap:anywhere] whitespace-pre-wrap text-ink-strong outline-offset-[-1px]"
      >
        <CommandWords text={command} />
      </code>
      <Button variant="ghost" size="sm" onClick={() => copy(command)} aria-label={copied ? `Copied: ${command}` : `Copy: ${command}`}>
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  )
}
