// A control with its name and shortcut in a tooltip: icon buttons in the page header, the area bar and panel
// headers. The name is also the button's accessible name.
import type * as React from 'react'
import { Kbd } from '@/components/ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

export interface TipProps {
  label: string
  shortcut?: string
  side?: 'top' | 'bottom' | 'left' | 'right'
  children: React.ReactElement<Record<string, unknown>>
}

// Tip wraps one control (passed as the trigger's render element) in a tooltip.
export function Tip({ label, shortcut, side = 'bottom', children }: TipProps) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side={side}>
        <span>{label}</span>
        {shortcut && <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}
