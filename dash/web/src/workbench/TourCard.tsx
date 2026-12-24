// The tour's card (Z29, tour.ts; named apart from it for case-blind disks): beside what the step names, which wears a ring while the card is on it.
// Next, Back and Skip; Esc skips. It does not hold the page: a click elsewhere leaves it where it is.
// Once the tour ends or is skipped, `tour.done` keeps it from showing on its own again.
import { useEffect, useRef, useState } from 'react'
import { Popover as PopoverPrimitive } from '@base-ui/react/popover'
import { Button } from '@/components/ui/button'
import { KeysGoHome } from '@/lib/keys-home'
import { usePref, usePrefsStore } from '@/lib/prefs'
import { useWorkbench } from './context'
import { written } from './keys'
import { TOUR_DONE, TOUR_DUE, TOUR_STEPS, tour, useTourStep, type TourStep } from './tour'

export function Tour() {
  const step = useTourStep()
  const prefs = usePrefsStore()
  const [due] = usePref(TOUR_DUE, false)
  // Due after the first-launch setup (once the settings arrive), and never once done.
  useEffect(() => {
    if (due !== true) return
    void prefs.set(TOUR_DUE, undefined)
    if (prefs.get(TOUR_DONE) !== true) tour.start()
  }, [prefs, due])
  if (step === null) return null
  return (
    <>
      <KeysGoHome />
      <TourCard key={step} index={step} step={TOUR_STEPS[step]} done={() => void prefs.set(TOUR_DONE, true)} />
    </>
  )
}

function TourCard({ index, step, done }: { index: number; step: TourStep; done: () => void }) {
  const store = useWorkbench()
  const [anchor, setAnchor] = useState<Element | null>(null)
  const next = useRef<HTMLButtonElement>(null)
  const last = index === TOUR_STEPS.length - 1

  // Find what the step marks: on this page, else in the step's area, with its sidebar shown.
  useEffect(() => {
    let frame = 0
    let tries = 0
    let moved = false
    const find = () => {
      const el = document.querySelector(step.target)
      if (!el && !moved && step.area) {
        moved = true
        if (store.area() !== step.area) store.goArea(step.area)
      }
      if (!el && step.id === 'sidebar' && store.hasSidebar() && !store.regionShown('sidebar')) store.toggleRegion('sidebar')
      const found = el ?? (tries > 20 && step.fallback ? document.querySelector(step.fallback) : null)
      if (found || tries > 40) {
        setAnchor(found ?? document.querySelector('[data-slot=page-header]'))
        return
      }
      tries++
      frame = requestAnimationFrame(find)
    }
    find()
    return () => cancelAnimationFrame(frame)
  }, [store, step])

  // The ring on what the step marks.
  useEffect(() => {
    if (!anchor) return
    anchor.setAttribute('data-tour-mark', '')
    return () => anchor.removeAttribute('data-tour-mark')
  }, [anchor])

  const finish = () => {
    done()
    tour.stop()
  }

  if (!anchor) return null
  return (
    <PopoverPrimitive.Root
      open
      modal={false}
      onOpenChange={(open, details) => {
        // Esc skips; a click elsewhere leaves the card where it is.
        if (!open && details.reason === 'escape-key') finish()
      }}
    >
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner className="isolate z-50 outline-none" anchor={anchor} side={step.side} align="start" sideOffset={10} collisionPadding={12}>
          <PopoverPrimitive.Popup
            data-slot="tour"
            aria-label={`Tour, ${index + 1} of ${TOUR_STEPS.length}: ${step.title}`}
            initialFocus={next}
            finalFocus={false}
            className="flex w-80 flex-col gap-2 rounded-panel border border-rule-2 bg-module-2 p-3.5 text-ink-strong shadow-pop outline-none"
          >
            <span className="label-small text-muted-foreground">
              Tour · {index + 1} of {TOUR_STEPS.length}
            </span>
            {/* Not Popover.Title: its aria-labelledby would drop "Tour, i of n" from the card's name. */}
            <h2 className="m-0 text-item font-normal text-ink-strong">{step.title}</h2>
            <PopoverPrimitive.Description className="m-0 text-body text-ink-2">{written(step.text)}</PopoverPrimitive.Description>
            <div className="mt-1 flex items-center gap-1.5">
              <Button variant="ghost" size="sm" onClick={finish}>
                Skip the tour
              </Button>
              <span className="flex-1" />
              {index > 0 && (
                <Button variant="outline" size="sm" onClick={() => tour.back()}>
                  Back
                </Button>
              )}
              <Button ref={next} size="sm" onClick={() => (last ? finish() : tour.next())}>
                {last ? 'Done' : 'Next'}
              </Button>
            </div>
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}
