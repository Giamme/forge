// shadcn's Dialog (Base UI build), as Forge's sheet over the desk: the raised module ground and the pop
// shadow over a scrim, near the top (the palette, the keys sheet) or in the middle. Escape and a click
// on the scrim close it; focus stays inside while it is open and returns to what opened it.
import type * as React from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { useFrameSafeFinalFocus } from '@/lib/frame-focus'
import { KeysGoHome } from '@/lib/keys-home'
import { cn } from '@/lib/utils'
import { usePopupHome } from './popup-home'

function Dialog(props: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogContent({ className, children, top, finalFocus, ...props }: DialogPrimitive.Popup.Props & { top?: boolean }) {
  const backTo = useFrameSafeFinalFocus(finalFocus)
  return (
    <DialogPrimitive.Portal data-slot="dialog-portal" container={usePopupHome()}>
      <KeysGoHome />
      <DialogPrimitive.Backdrop
        data-slot="dialog-overlay"
        className="fixed inset-0 isolate z-50 bg-scrim transition-opacity duration-100 data-ending-style:opacity-0 data-starting-style:opacity-0"
      />
      <DialogPrimitive.Viewport className={cn('fixed inset-0 z-50 flex justify-center overflow-hidden px-6 pb-6', top ? 'items-start pt-14' : 'items-center pt-6')}>
        <DialogPrimitive.Popup
          data-slot="dialog-content"
          className={cn(
            'relative flex max-h-full w-[min(640px,100%)] flex-col overflow-hidden rounded-panel border border-rule-2 bg-module-2 text-ink-2 shadow-pop outline-none transition-[opacity,scale] duration-100 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0',
            className,
          )}
          finalFocus={backTo}
          {...props}
        >
          {children}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Viewport>
    </DialogPrimitive.Portal>
  )
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return <DialogPrimitive.Title data-slot="dialog-title" className={cn('m-0 text-[18px] leading-tight font-semibold text-ink-strong', className)} {...props} />
}

function DialogDescription({ className, ...props }: DialogPrimitive.Description.Props) {
  return <DialogPrimitive.Description data-slot="dialog-description" className={cn('m-0 text-[13px] text-ink-2', className)} {...props} />
}

function DialogClose(props: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="dialog-footer" className={cn('flex flex-wrap items-center gap-1.5 border-t border-rule bg-panel-head px-3 py-2.5', className)} {...props} />
}

export { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle }
