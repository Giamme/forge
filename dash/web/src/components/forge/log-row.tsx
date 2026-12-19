// LogRow is one line of an agent's log as the Session and Planner panels print it on glass: a label in
// the left column, as a terminal session reads, and the text beside it, each in its tone.
import type { Line, Tone } from '@/lib/transcript'
import { cn } from '@/lib/utils'

const TONE: Record<Tone, string> = {
  dim: 'text-glass-dim',
  ink: 'text-glass-ink',
  strong: 'font-semibold text-glass-ink',
  amber: 'text-glass-amber',
  red: 'text-glass-red',
}

export function LogRow({ line }: { line: Pick<Line, 'label' | 'labelTone' | 'text' | 'tone'> }) {
  return (
    <div className="grid grid-cols-[7ch_minmax(0,1fr)] gap-x-2">
      <span className={TONE[line.labelTone]}>{line.label}</span>
      <span className={cn('break-words whitespace-pre-wrap', TONE[line.tone])}>{line.text}</span>
    </div>
  )
}
