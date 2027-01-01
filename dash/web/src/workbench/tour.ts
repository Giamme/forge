// The tour of the shell (Z29): four marks, each a short card beside what it names: the bar, the sidebar,
// the page header, and dragging with Undo. It is shown once, after the first-launch setup (the setup
// leaves `tour.due` behind), can be skipped at any step, and is there again from Settings (About) and
// the palette. `tour.done` keeps it from showing on its own a second time.
import { useSyncExternalStore } from 'react'
import type { AreaId } from './pages'

export const TOUR_DUE = 'tour.due'
export const TOUR_DONE = 'tour.done'

export interface TourStep {
  id: string
  title: string
  text: string
  target: string // a selector for what the step marks
  fallback?: string // what it marks when the target is not there
  side: 'right' | 'bottom'
  area?: AreaId // the area to show first when the target is not on the page (Home has no sidebar)
}

export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: 'bar',
    title: 'The bar',
    text: 'Each icon is an area: Home, Runs, Projects, Terminals, the Library, Extensions and Workspaces, with a new chat at the top. Ctrl 1 to 7 go there too. A view of your own can join them at the end.',
    target: '[data-slot=area-bar]',
    side: 'right',
  },
  {
    id: 'sidebar',
    title: 'The sidebar',
    text: 'It lists what the area holds, by name: here, the runs. A click opens one, typing filters the list, and Ctrl B hides it.',
    target: '[data-slot=sidebar]',
    side: 'right',
    area: 'runs',
  },
  {
    id: 'header',
    title: 'The page header',
    text: "Back and Forward, where you are, the page's tabs, search (Ctrl K) and the switches for the sidebar, the detail pane and the drawer. Every view has an address, shown in the status bar.",
    target: '[data-slot=page-header]',
    side: 'bottom',
  },
  {
    id: 'drag',
    title: 'Drag anything, undo it',
    text: "Drag a tab, or a panel by its header, beside another, below it or into the drawer. Each move has an Undo, in its toast and in the page's menu. Reset puts the page back, and Lock keeps it still.",
    target: '[data-slot=page-tabs]',
    fallback: '[data-slot=page-header]',
    side: 'bottom',
  },
]

class Tour {
  private step: number | null = null
  private listeners = new Set<() => void>()

  current = (): number | null => this.step

  start() {
    this.set(0)
  }

  next() {
    if (this.step !== null) this.set(this.step + 1 < TOUR_STEPS.length ? this.step + 1 : null)
  }

  back() {
    if (this.step) this.set(this.step - 1)
  }

  stop() {
    this.set(null)
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private set(step: number | null) {
    if (step === this.step) return
    this.step = step
    for (const listener of [...this.listeners]) listener()
  }
}

// tour is the app's one tour.
export const tour = new Tour()

// useTourStep is the step shown, or null.
export function useTourStep(): number | null {
  return useSyncExternalStore(tour.subscribe, tour.current)
}
