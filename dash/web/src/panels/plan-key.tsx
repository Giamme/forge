// Plan it: the key that plans what is written, or a goal that a chat drafted, as it is. The small key beside it says how it
// is planned and run (plan-settings.tsx), and, where a goal is being written, has the goals of earlier runs.
import { useState } from 'react'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { EarlierGoals } from './earlier-goals'
import { Settings } from './plan-settings'

interface PlanKeyProps {
  onPlan: () => void
  disabled?: boolean // nothing to plan yet
  title?: string
  also: readonly string[] // the further repositories that the goal is for
  look?: 'default' | 'outline' | 'ghost' // how much it is what comes next
  earlier?: boolean
  goesOn?: boolean // a chat gives it the keys once its goal is there (keys-in-field.ts)
}

export function PlanKey({ onPlan, disabled, title, also, look = 'ghost', earlier = false, goesOn = false }: PlanKeyProps) {
  const [open, setOpen] = useState(false)
  return (
    <span className="inline-flex flex-none items-center">
      <Button size="sm" variant={look} disabled={disabled} onClick={onPlan} title={title} data-goes-on={goesOn || undefined} className="rounded-r-none pr-2">
        Plan it
      </Button>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger render={<Button size="sm" variant={look} aria-label="How it is planned" title="How it is planned" className="rounded-l-none border-l-0 px-1" />}>
          <Icon name="chev-d" size={12} />
        </PopoverTrigger>
        <PopoverContent align="end" side="top" className="w-[400px]">
          <Settings title="How it is planned" also={also} />
          {earlier && (
            <div className="border-t border-rule px-3 py-3" onClick={() => setOpen(false)}>
              <EarlierGoals />
            </div>
          )}
        </PopoverContent>
      </Popover>
    </span>
  )
}
