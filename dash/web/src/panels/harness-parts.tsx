// Components the Harnesses panels share: a harness's lamp, the lines a key would run, a line to run by hand and the key that
// opens a terminal with it, short numbered steps, and a claim's source. What is not a component is in harness-logic.
import type { ReactNode } from 'react'
import { CommandLine, CommandWords } from '@/components/command-line'
import { Lamp } from '@/components/forge/lamp'
import { Button } from '@/components/ui/button'
import type { Found, Manual } from '@/lib/harnesses'
import { followOutside } from '@/lib/outside'
import { cn } from '@/lib/utils'
import { sentence } from '@/lib/words'
import { runByHand } from '@/workbench/by-hand'
import { useWorkbench } from '@/workbench/context'
import { useNoTerminal } from '@/workbench/use-tile'
import { harnessLamp } from './harness-logic'

// HarnessLamp says how a harness is. Of one that is not installed the words beside its name say so already.
export function HarnessLamp({ found }: { found: Found }) {
  const lamp = harnessLamp(found)
  return <Lamp state={lamp.state} label={lamp.word} decorative={found.state === 'missing'} />
}

// WillRun shows the lines a key runs, one per step, on glass, as the confirm dialog will.
export function WillRun({ lines, label = 'Will run' }: { lines: string[]; label?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="label-small text-muted-foreground">{label}</span>
      <ol data-glass="" data-slot="will-run" className="m-0 flex list-none flex-col gap-0.5 rounded-md px-3 py-2 font-mono text-[12px] leading-[1.45]">
        {lines.map((line, index) => (
          <li key={index} className="flex gap-2">
            <span aria-hidden="true" className="text-glass-dim">
              $
            </span>
            <code className="min-w-0 flex-1 [overflow-wrap:anywhere] whitespace-pre-wrap">
              <CommandWords text={line} />
            </code>
          </li>
        ))}
      </ol>
    </div>
  )
}

// ManualNote is a step the app does not run: why, and the line to run in a terminal, to copy.
export function ManualNote({ manual }: { manual: Manual }) {
  return (
    <div className="flex flex-col gap-2 text-body text-ink-2">
      <p className="m-0">{sentence(manual.note)}</p>
      {manual.copy && <CommandLine command={manual.copy} />}
    </div>
  )
}

// ByHandKey opens a terminal with that line typed in it, where the person has only to press Enter.
export function ByHandKey({ manual, title, size }: { manual?: Manual; title: string; size?: 'sm' }) {
  const store = useWorkbench()
  const noTerminal = useNoTerminal()
  if (!manual?.copy || !manual.runs) return null
  const line = manual.copy
  return (
    <Button size={size} disabled={noTerminal} onClick={() => void runByHand(store, line, title)}>
      Open a terminal
    </Button>
  )
}

// Steps is a short numbered list: what a key does, in order.
export function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
      {items.map((item, index) => (
        <li key={index} className="flex gap-2.5 text-body text-ink">
          <span className="w-3 flex-none mono-meta text-muted-foreground">{index + 1}</span>
          <span className="min-w-0 flex-1">{item}</span>
        </li>
      ))}
    </ol>
  )
}

// Source links a claim to the page it was read from (in the app's own window, it opens in the user's
// browser: followOutside).
export function Source({ href, children, className }: { href: string; children?: ReactNode; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      onClick={followOutside}
      onAuxClick={followOutside}
      className={cn('text-ink-2 underline decoration-dotted underline-offset-2 hover:text-ink-strong hover:decoration-solid', className)}
    >
      {children ?? 'source'}
    </a>
  )
}
