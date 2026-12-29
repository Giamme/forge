// shadcn's Toast (Base UI build), as Forge's notice: a lamp, one line, and a way to the thing. A notice sits on the
// middle of the status bar, where nothing else is, and takes no more of the page than the edge of its panels: a key down
// there can be pressed while it is up. More of them stack above it, clear of a box for messages: what a person is typing
// stays in sight. The newest three show; one before them is dead to the pointer, so it waits out of sight until there is
// room.
// `toast.add({ title, data: { lamp: 'green' } })` from anywhere. The lamp is for the eye: the words say what happened, so
// it is silent. Hollow amber is a remark, red says that something failed, and amber is for what is at work now.
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { Toast as ToastPrimitive } from '@base-ui/react/toast'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { messageBoxes, onMessageBoxes } from '@/lib/message-boxes'
import { cn } from '@/lib/utils'
import { buttonVariants } from './button'

export interface ToastData {
  lamp?: LampState
}

const toast = ToastPrimitive.createToastManager<ToastData>()

const GAP = 8
const EDGE = 8 // px of the edge of a message box that may be under a notice

// place puts the notices on the middle of the status bar, and above the message boxes they would lie over. Without a
// status bar they are on the window's edge.
function place(notices: HTMLElement) {
  notices.style.bottom = notices.style.left = notices.style.right = ''
  const zoom = notices.getBoundingClientRect().width / notices.offsetWidth // the interface size: the page is measured with it, a style is not
  if (!Number.isFinite(zoom) || !zoom) return
  const bar = notices.ownerDocument.querySelector('[data-slot=status-bar]')?.getBoundingClientRect()
  if (bar?.width) {
    notices.style.left = `${bar.left / zoom}px`
    notices.style.right = `${(window.innerWidth - bar.right) / zoom}px`
  }
  const at = notices.getBoundingClientRect()
  const over = messageBoxes(notices.ownerDocument).filter((box) => box.right > at.left && box.left < at.right && box.bottom > at.top + EDGE && box.top < at.bottom)
  if (over.length) notices.style.bottom = `${(window.innerHeight - Math.min(...over.map((box) => box.top)) + GAP) / zoom}px`
}

const ASKS = 500 // ms

// useInFront has notices go while the user works in an extension's page. Base UI holds them all as long as the window is
// without the keyboard, so that who comes back from another program finds them. But a window is without it too once it is
// in a frame, and there no notice ever went: it lay over that page's keys until the user pressed outside of it.
function useInFront(viewport: RefObject<HTMLDivElement | null>, up: boolean) {
  useEffect(() => {
    if (!up) return
    const timer = setInterval(() => {
      const notices = viewport.current
      const inFrame = document.hasFocus() && document.activeElement instanceof HTMLIFrameElement
      // A focus beside the notices is what Base UI lets them go on by. The pointer on one still holds them.
      if (notices && inFrame && !notices.matches(':hover')) notices.parentElement!.dispatchEvent(new FocusEvent('focus'))
    }, ASKS)
    return () => clearInterval(timer)
  }, [viewport, up])
}

function ToastList({ viewport }: { viewport: RefObject<HTMLDivElement | null> }) {
  const { toasts, close } = ToastPrimitive.useToastManager<ToastData>()
  useInFront(viewport, toasts.length > 0)
  useLayoutEffect(() => {
    const notices = viewport.current
    if (!notices || !toasts.length) return
    place(notices)
    return onMessageBoxes(() => place(notices))
  }, [viewport, toasts])
  return toasts.map((item) => (
    <ToastPrimitive.Root
      key={item.id}
      toast={item}
      data-slot="toast"
      className="pointer-events-auto flex max-w-full items-center gap-2 rounded-key border border-rule-2 bg-module-2 py-px pr-1 pl-3 text-ink-strong shadow-toast outline-none data-limited:hidden transition-[opacity,translate] duration-200 data-ending-style:translate-y-2 data-ending-style:opacity-0 data-starting-style:translate-y-2 data-starting-style:opacity-0"
    >
      {item.data?.lamp && <Lamp state={item.data.lamp} decorative />}
      <ToastPrimitive.Content className="line-clamp-4 min-w-0 py-0.5 text-[13px] leading-[18px]">
        <ToastPrimitive.Title data-slot="toast-title" className="m-0 mr-2 inline text-[13px] font-medium text-ink-strong" />
        <ToastPrimitive.Description data-slot="toast-description" className="m-0 inline text-[13px] text-ink-2" />
      </ToastPrimitive.Content>
      {/* Once its key is pressed, a notice has nothing left to offer. */}
      <ToastPrimitive.Action data-slot="toast-action" onClick={() => close(item.id)} className={cn(buttonVariants({ variant: 'link' }), 'label-key text-[13px] leading-[18px]')} />
      <ToastPrimitive.Close
        data-slot="toast-close"
        aria-label="Dismiss"
        className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })}
      >
        <Icon name="close" size={14} />
      </ToastPrimitive.Close>
    </ToastPrimitive.Root>
  ))
}

function Toaster({ children, toastManager = toast, ...props }: ToastPrimitive.Provider.Props) {
  const viewport = useRef<HTMLDivElement>(null)
  return (
    <ToastPrimitive.Provider toastManager={toastManager} {...props}>
      {children}
      <ToastPrimitive.Portal>
        <ToastPrimitive.Viewport
          ref={viewport}
          data-slot="toast-viewport"
          className="pointer-events-none fixed inset-x-0 bottom-0.5 z-50 mx-auto flex w-max max-w-[min(680px,calc(100%-16px))] flex-col items-center gap-1.5 outline-none"
        >
          <ToastList viewport={viewport} />
        </ToastPrimitive.Viewport>
      </ToastPrimitive.Portal>
    </ToastPrimitive.Provider>
  )
}

export { Toaster, toast }
