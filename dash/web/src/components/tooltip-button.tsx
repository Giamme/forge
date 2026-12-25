// A control with its name and shortcut in a tooltip: icon buttons in the page header, the area bar and panel
// headers. The name is also the button's accessible name.
import { isValidElement, type ReactElement } from 'react'
import { Kbd } from '@/components/ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { HAS_TIP, isRead } from '@/lib/tips'

export interface TipProps {
  label: string
  shortcut?: string
  side?: 'top' | 'bottom' | 'left' | 'right'
  children: ReactElement<Record<string, unknown>>
}

// isOff: the control cannot be used now. It is told of no pointer then, so its tooltip would never open: what the tip says,
// often why the control is off, is its title instead, which shows in the same way (lib/tips.ts).
const isOff = ({ props }: TipProps['children']): boolean => !!props.disabled || (isValidElement<Record<string, unknown>>(props.render) && isOff(props.render))

// Tip wraps one control (passed as the trigger's render element) in a tooltip.
export function Tip({ label, shortcut, side = 'bottom', children }: TipProps) {
  const told = isOff(children) && { title: label, 'data-keys': shortcut, 'data-tip-side': side, [HAS_TIP]: undefined }
  // A wide search field has its words and its chord to read already; a narrow one is an icon.
  const saysIt = (key?: Element) => !!key && isRead(key, shortcut ? `${label}\n${shortcut}` : label)
  return (
    <Tooltip onOpenChange={(open, about) => open && saysIt(about.trigger) && about.cancel()}>
      <TooltipTrigger render={children} {...told} />
      <TooltipContent side={side}>
        <span>{label}</span>
        {shortcut && <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}
