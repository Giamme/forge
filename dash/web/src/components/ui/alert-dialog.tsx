// shadcn's Alert Dialog (Base UI build), as Forge's dialog that asks first: the raised module ground and
// the pop shadow over a scrim, the question as its title, the keys under it, the main one first. Escape and
// Cancel close it; focus stays inside while it is open and returns to what opened it. One that comes up by
// itself (guarded) takes nothing the person meant for something else (lib/unasked.ts).
import * as React from 'react'
import { AlertDialog as AlertDialogPrimitive } from '@base-ui/react/alert-dialog'
import { Button } from '@/components/ui/button'
import { DialogOpen, useDialogKeys } from '@/lib/dialog-keys'
import { KeysGoHome } from '@/lib/keys-home'
import { useHeld } from '@/lib/unasked'
import { cn } from '@/lib/utils'
import { usePopupHome } from './popup-home'

function AlertDialog(props: AlertDialogPrimitive.Root.Props) {
  return (
    <DialogOpen value={!!props.open}>
      <AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} />
    </DialogOpen>
  )
}

function AlertDialogTrigger(props: AlertDialogPrimitive.Trigger.Props) {
  return <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />
}

interface AlertDialogContentProps extends Omit<AlertDialogPrimitive.Popup.Props, 'ref'> {
  guarded?: boolean
  ref?: React.RefObject<HTMLDivElement | null>
}

function AlertDialogContent({ className, children, initialFocus, finalFocus, guarded = false, ref, ...props }: AlertDialogContentProps) {
  const own = React.useRef<HTMLDivElement>(null)
  const popup = ref ?? own // who opens it may want the box too
  const keys = useDialogKeys(popup, guarded ? popup : (initialFocus ?? ((how: string) => firstKeys(popup.current, how))), finalFocus)
  const held = useHeld(guarded, () => popup.current?.ownerDocument.defaultView)
  return (
    <AlertDialogPrimitive.Portal data-slot="alert-dialog-portal" container={usePopupHome()}>
      <KeysGoHome />
      <AlertDialogPrimitive.Backdrop
        data-slot="alert-dialog-overlay"
        data-scrim
        className="fixed inset-0 isolate z-50 bg-scrim transition-opacity duration-(--fd-motion-base) data-ending-style:opacity-0 data-starting-style:opacity-0"
      />
      <AlertDialogPrimitive.Popup
        data-slot="alert-dialog-content"
        className={cn(
          'fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100%-2*var(--sheet-edge)/var(--fd-zoom,0.9))] w-[min(520px,calc(100%-32px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-panel border border-rule-2 bg-module-2 [--tile-fill:var(--fd-key-hover)] text-ink-2 shadow-pop outline-none opens',
          className,
        )}
        ref={popup}
        {...keys}
        {...props}
      >
        {guarded ? (
          <div className="contents" inert={held}>
            {children}
          </div>
        ) : (
          children
        )}
      </AlertDialogPrimitive.Popup>
    </AlertDialogPrimitive.Portal>
  )
}

// firstKeys is what has the keyboard as the question opens: its first control, but Cancel where the main key takes
// something away, so that an Enter too many does not press it. A finger has the box, so that no keyboard comes up.
function firstKeys(box: HTMLElement | null, how: string) {
  if (how === 'touch') return box
  const takes = box?.querySelector('[data-slot=alert-dialog-footer] [data-variant=destructive]')
  return (takes && box?.querySelector<HTMLElement>('[data-slot=alert-dialog-cancel]')) || true
}

function AlertDialogBody({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-body"
      className={cn('flex min-h-0 flex-col gap-2.5 overflow-y-auto px-5 pt-[18px] pb-3.5', className)}
      {...props}
    />
  )
}

// notHeld: an Enter that is held down since it opened the question is no answer to it.
const notHeld = (event: React.KeyboardEvent) => event.key === 'Enter' && event.repeat && event.preventDefault()

function AlertDialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn('flex flex-wrap items-center gap-1.5 px-5 pt-1 pb-[18px]', className)}
      onKeyDown={notHeld}
      {...props}
    />
  )
}

function AlertDialogTitle({ className, ...props }: AlertDialogPrimitive.Title.Props) {
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={cn('m-0 text-[17px] leading-tight font-semibold text-ink-strong', className)}
      {...props}
    />
  )
}

function AlertDialogDescription({ className, ...props }: AlertDialogPrimitive.Description.Props) {
  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      className={cn('m-0 text-[13px] text-ink-2', className)}
      {...props}
    />
  )
}

function AlertDialogCancel({
  className,
  variant = 'outline',
  ...props
}: AlertDialogPrimitive.Close.Props & Pick<React.ComponentProps<typeof Button>, 'variant'>) {
  return (
    <AlertDialogPrimitive.Close
      data-slot="alert-dialog-cancel"
      className={className}
      render={<Button variant={variant} />}
      {...props}
    />
  )
}

export {
  AlertDialog,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
}
