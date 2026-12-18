// A command to copy: the exact text in mono on the field ground, with a Copy key. The app shows the
// commands it would run, and the ones it asks you to run, the same way everywhere.
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { copyText } from '@/lib/clipboard'

export function CommandLine({ command, className }: { command: string; className?: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const copy = async () => {
    try {
      await copyText(command)
    } catch {
      return // no clipboard here (the page is not a secure context, or it was refused): the text stays selectable
    }
    setCopied(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(false), 1600)
  }
  return (
    <div
      data-slot="command-line"
      className={cn('flex items-center gap-2 rounded-md border border-rule bg-field py-1 pr-1 pl-3', className)}
    >
      <code className="min-w-0 flex-1 overflow-x-auto font-mono text-[12px] whitespace-pre text-ink-strong">
        {command}
      </code>
      <Button variant="ghost" size="sm" onClick={copy} aria-label={copied ? `Copied: ${command}` : `Copy: ${command}`}>
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  )
}
