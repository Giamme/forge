// shadcn's Tooltip (Base UI build): a control's name and its shortcut, on the raised ground.
import { Tooltip as TooltipPrimitive } from '@base-ui/react/tooltip'
import { fit, HAS_TIP } from '@/lib/tips'
import { cn } from '@/lib/utils'
import { Kbd } from './kbd'
import { usePopupHome } from './popup-home'

function TooltipProvider({ delay = 400, ...props }: TooltipPrimitive.Provider.Props) {
  return <TooltipPrimitive.Provider delay={delay} {...props} />
}

function Tooltip(props: TooltipPrimitive.Root.Props) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

function TooltipTrigger(props: TooltipPrimitive.Trigger.Props) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...{ [HAS_TIP]: '' }} {...props} />
}

function TooltipContent({
  className,
  anchor,
  side = 'bottom',
  sideOffset = 6,
  align = 'center',
  children,
  ...props
}: TooltipPrimitive.Popup.Props & Pick<TooltipPrimitive.Positioner.Props, 'align' | 'anchor' | 'side' | 'sideOffset'>) {
  return (
    <TooltipPrimitive.Portal container={usePopupHome()}>
      {/* Above all else: what it names is on top, or the pointer could not be on it (the window's own buttons are). */}
      <TooltipPrimitive.Positioner anchor={anchor} side={side} sideOffset={sideOffset} align={align} className="isolate z-[1002]">
        <TooltipPrimitive.Popup
          data-slot="tooltip-content"
          className={cn(
            'flex w-fit max-w-[320px] items-center gap-2 rounded-small border border-rule-2 bg-module-2 px-2 py-1 text-[12px] text-pretty wrap-anywhere whitespace-pre-line text-ink-strong shadow-toast opens',
            className,
          )}
          {...props}
        >
          {children}
        </TooltipPrimitive.Popup>
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  )
}

// TipWords are what a tip says, with the keys that do the same.
function TipWords({ text, keys }: { text: string; keys?: string }) {
  return (
    <>
      <span key={text} ref={fit}>
        {text}
      </span>
      {keys && <Kbd>{keys}</Kbd>}
    </>
  )
}

export { TipWords, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger }
