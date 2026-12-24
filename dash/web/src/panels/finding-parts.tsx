// FindingState is a finding's state in a word and a lamp, in the list and in the detail pane.
import { Lamp, type LampState } from '@/components/forge/lamp'
import { isOpen, STATE_WORD, type Finding } from '@/lib/projects'
import { cn } from '@/lib/utils'

const LAMP: Record<string, LampState> = {
  open: 'off',
  'to-file': 'route',
  filed: 'hollow-green', // it has an issue: dealt with here, and not mended yet
  fixed: 'green',
  swept: 'green',
  dismissed: 'off',
  duplicate: 'off',
  shadow: 'hollow-amber',
  unlabelled: 'hollow-amber',
  superseded: 'hollow-amber',
}

export function FindingState({ finding }: { finding: Finding }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Lamp state={LAMP[finding.status] ?? 'off'} decorative />
      <span className={cn('truncate text-[13px] leading-[19px]', isOpen(finding) ? 'text-ink' : 'text-muted-foreground')}>{STATE_WORD[finding.status] ?? finding.status}</span>
    </span>
  )
}
