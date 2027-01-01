// The tip of Home: one for the whole page, which glides from one widget to the next and says what each has to tell, so that
// opening one is for working with it and not for reading it. Over a tile; beside an open widget for one of its rows, so
// that the others stay in sight. After a press things move under the pointer: none shows until the hand moves again.
import { createContext, useContext, useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { Tooltip as TooltipPrimitive } from '@base-ui/react/tooltip'
import { Strip } from '@/components/forge/strip'
import type { LampState } from '@/components/forge/states'
import { Tooltip, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { usePopupHome } from '@/components/ui/popup-home'
import { cn } from '@/lib/utils'

interface Said {
  side: 'top' | 'right'
  says: ReactNode
}

const newHandle = () => TooltipPrimitive.createHandle<Said>()
const Tips = createContext<ReturnType<typeof newHandle> | null>(null)

export function HomeTips({ children }: { children: ReactNode }) {
  const [handle] = useState(newHandle)
  const [still, setStill] = useState(false)
  useEffect(() => {
    if (!still) return
    const moves = (event: PointerEvent) => Math.hypot(event.movementX, event.movementY) >= 2 && !document.documentElement.dataset.move && setStill(false)
    window.addEventListener('pointermove', moves, { passive: true })
    return () => window.removeEventListener('pointermove', moves)
  }, [still])
  return (
    <TooltipProvider delay={170} closeDelay={60} timeout={350}>
      <Tips value={handle}>
        <div className="contents" onPointerDownCapture={() => setStill(true)}>
          {children}
        </div>
        <Tooltip handle={handle as never} disabled={still} disableHoverablePopup>
          {({ payload }: { payload: unknown }) => <Tip said={payload as Said | undefined} />}
        </Tooltip>
      </Tips>
    </TooltipProvider>
  )
}

function Tip({ said }: { said?: Said }) {
  return (
    <TooltipPrimitive.Portal container={usePopupHome()}>
      <TooltipPrimitive.Positioner side={said?.side} align={said?.side === 'right' ? 'start' : 'center'} sideOffset={8} collisionPadding={8} className="home-tip isolate z-[1002]">
        <TooltipPrimitive.Popup data-slot="tooltip-content" className="w-[330px] overflow-hidden rounded-panel border border-rule-2 bg-module-2 text-[12.5px] text-ink-2 shadow-pop opens">
          <TooltipPrimitive.Viewport className="home-tip-says">{said?.says}</TooltipPrimitive.Viewport>
        </TooltipPrimitive.Popup>
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  )
}

// Tipped is something on Home with a tip of its own. beside: it is a row of an open widget.
export function Tipped({ says, beside = false, ...props }: Omit<ComponentProps<typeof TooltipTrigger>, 'handle' | 'payload'> & { says: ReactNode; beside?: boolean }) {
  const handle = useContext(Tips)
  return <TooltipTrigger handle={(handle ?? undefined) as never} payload={{ side: beside ? 'right' : 'top', says } satisfies Said} {...props} />
}

// ---- what a tip says

// TipPart is what it says of one thing: its name, where it is, how far it came, a line for each thing worth knowing, and
// the numbers at the foot.
export function TipPart({ title, where, tasks, foot, children }: { title: string; where?: ReactNode; tasks?: LampState[]; foot?: (string | null | undefined | false)[]; children?: ReactNode }) {
  const numbers = foot?.filter(Boolean)
  return (
    <section className="border-rule px-3.5 py-3 not-first:border-t">
      <h3 className="m-0 line-clamp-2 text-[13px] leading-[18px] font-semibold text-ink-strong">{title}</h3>
      {where && <p className="m-0 truncate text-[12px] leading-[17px] text-muted-foreground">{where}</p>}
      {!!tasks?.length && <Strip tasks={tasks} count={false} room={300} className="mt-2" />}
      {children && <ul className="m-0 mt-1.5 grid list-none gap-[3px] p-0 empty:hidden">{children}</ul>}
      {!!numbers?.length && (
        <p className="m-0 mt-2 flex justify-between gap-3 text-[12px] leading-[17px] text-ink-2">
          {numbers.map((words, n) => (
            <span key={n} className="truncate">
              {words}
            </span>
          ))}
        </p>
      )}
    </section>
  )
}

// TipLine is one of its lines: a sign, the words, and something small at the end.
export function TipLine({ sign, end, quiet = false, children }: { sign: ReactNode; end?: ReactNode; quiet?: boolean; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[14px_minmax(0,1fr)_auto] items-center gap-x-[7px] leading-[18px]">
      <span className="flex justify-center text-ink-2">{sign}</span>
      <span className={cn('truncate', quiet ? 'text-muted-foreground' : 'text-ink')}>{children}</span>
      {end && <span className="text-[12px] whitespace-nowrap text-muted-foreground">{end}</span>}
    </li>
  )
}
