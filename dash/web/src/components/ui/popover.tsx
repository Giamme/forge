// shadcn's Popover (Base UI build), as Forge's raised card: the menu's ground and pop shadow, anchored
// to what opened it. Unlike a menu it holds any controls (board 3's layouts and panels); Escape and a
// click outside close it, and the focus returns to its trigger.
import { useCallback, useRef } from 'react'
import { Popover as PopoverPrimitive } from '@base-ui/react/popover'
import { takeKeys } from '@/lib/dialog-keys'
import { KeysGoHome } from '@/lib/keys-home'
import { cn } from '@/lib/utils'
import { usePopupHome } from './popup-home'

function Popover(props: PopoverPrimitive.Root.Props) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />
}

function PopoverTrigger(props: PopoverPrimitive.Trigger.Props) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

function PopoverContent({
  className,
  align = 'center',
  alignOffset = 0,
  side = 'bottom',
  sideOffset = 4,
  anchor,
  ref,
  initialFocus,
  ...props
}: PopoverPrimitive.Popup.Props & Pick<PopoverPrimitive.Positioner.Props, 'align' | 'alignOffset' | 'side' | 'sideOffset' | 'anchor'>) {
  const popup = useRef<HTMLDivElement | null>(null)
  const hold = useCallback(
    (element: HTMLDivElement | null) => {
      popup.current = element
      if (typeof ref === 'function') ref(element)
      else if (ref) ref.current = element
    },
    [ref],
  )
  return (
    <PopoverPrimitive.Portal container={usePopupHome()}>
      <KeysGoHome />
      <PopoverPrimitive.Positioner className="isolate z-50 outline-none" anchor={anchor} align={align} alignOffset={alignOffset} side={side} sideOffset={sideOffset}>
        <PopoverPrimitive.Popup
          data-slot="popover-content"
          className={cn(
            // The room that is there is measured on the page, which is not scaled as the popover itself is.
            'z-50 flex max-h-[calc(var(--available-height)/var(--fd-zoom,0.9))] w-72 max-w-[calc(var(--available-width)/var(--fd-zoom,0.9))] origin-(--transform-origin) flex-col overflow-y-auto rounded-panel border border-rule-2 bg-module-2 [--tile-fill:var(--fd-key-hover)] text-ink-strong shadow-pop outline-none opens',
            className,
          )}
          ref={hold}
          initialFocus={(how) => takeKeys(popup.current, initialFocus, how)}
          {...props}
        />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  )
}

function PopoverTitle({ className, ...props }: PopoverPrimitive.Title.Props) {
  return <PopoverPrimitive.Title data-slot="popover-title" className={cn('m-0 label-small text-muted-foreground', className)} {...props} />
}

function PopoverDescription({ className, ...props }: PopoverPrimitive.Description.Props) {
  return <PopoverPrimitive.Description data-slot="popover-description" className={cn('m-0 text-[12px] text-ink-2', className)} {...props} />
}

function PopoverClose(props: PopoverPrimitive.Close.Props) {
  return <PopoverPrimitive.Close data-slot="popover-close" {...props} />
}

export { Popover, PopoverClose, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger }
