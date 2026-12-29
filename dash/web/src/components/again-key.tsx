// The key that reads something again. What comes back is mostly what was there, so the key itself says that it was pressed:
// its arrow goes round once, unless the app is asked for less motion.
import { useState, type Ref } from 'react'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'

export function AgainKey({ label, tip = label, disabled, onAgain, ref }: { label: string; tip?: string; disabled?: boolean; onAgain: () => void; ref?: Ref<HTMLButtonElement> }) {
  const [turns, setTurns] = useState(0)
  const press = () => {
    setTurns((n) => n + 1)
    onAgain()
  }
  return (
    <Tip label={tip}>
      <Button ref={ref} variant="ghost" size="icon-sm" aria-label={label} disabled={disabled} onClick={press}>
        <Icon name="refresh" size={14} style={{ rotate: `${turns * 360}deg` }} className="transition-[rotate] duration-[calc(var(--fd-motion-slow)*2)] ease-out" />
      </Button>
    </Tip>
  )
}
