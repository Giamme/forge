// A control with its name and shortcut in a tooltip: icon buttons in the page header, the area bar and panel
// headers. The name is also the button's accessible name.
import { isValidElement, type ReactElement } from 'react'
import { Kbd } from '@/components/ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

export interface TipProps {
  label: string
  shortcut?: string
  side?: 'top' | 'bottom' | 'left' | 'right'
  children: ReactElement<Record<string, unknown>>
}

// isOff: the control cannot be used now. The browser tells it of no pointer then, so the tooltip would never open: what the
// tip says, often why the control is off, is the browser's own tooltip instead.
const isOff = ({ props }: TipProps['children']): boolean => !!props.disabled || (isValidElement<Record<string, unknown>>(props.render) && isOff(props.render))

// Tip wraps one control (passed as the trigger's render element) in a tooltip.
export function Tip({ label, shortcut, side = 'bottom', children }: TipProps) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} title={isOff(children) ? label : undefined} />
      <TooltipContent side={side}>
        <span>{label}</span>
        {shortcut && <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}
