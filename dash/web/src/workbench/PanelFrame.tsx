// What stands around every panel's body: its code loading the first time it opens, an error that
// stops one panel and not the page, the place it was scrolled to, and, for the panels that show the
// selected run, the run itself.
import { Component, Suspense, useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ComponentType, type ErrorInfo, type ReactNode } from 'react'
import type { DockviewPanelApi } from 'dockview-react'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { useRun } from '@/lib/live'
import { useCommands, useSelection } from './context'
import { keepScroll, type ScrollKeeper } from './kept-scroll'
import { PickRun } from './PickInPlace'
import type { PanelDef, PanelProps } from './panels'
import { instanceOf } from './registry'

export function PanelFrame({ def, Body, api, params }: { def: PanelDef; Body: ComponentType<PanelProps>; api?: DockviewPanelApi; params?: Record<string, unknown> }) {
  useLeastHeight(def, api)
  // An instance (Z19) is told its own key and parameters.
  const key = def.instances && api ? instanceOf(api.id)?.key : undefined
  const instance = key && api ? { id: api.id, key, params: params ?? {} } : undefined
  return (
    <PanelBoundary def={def}>
      <KeptScroll panel={api?.id ?? def.id}>
        <Suspense fallback={<div data-slot="panel-loading" className="h-full" aria-busy="true" />}>
          {def.needsRun ? (
            <RunGate def={def}>
              <Body def={def} instance={instance} api={api} />
            </RunGate>
          ) : (
            <Body def={def} instance={instance} api={api} />
          )}
        </Suspense>
      </KeptScroll>
    </PanelBoundary>
  )
}

// KeptScroll puts the panel back where the user had scrolled it, when its page or its tab shows again
// (kept-scroll.ts). It has no box of its own.
function KeptScroll({ panel, children }: { panel: string; children: ReactNode }) {
  const store = useCommands()
  const item = useSyncExternalStore(store.subscribe, () => store.itemShown())
  const root = useRef<HTMLDivElement>(null)
  const keeper = useRef<ScrollKeeper | null>(null)
  useLayoutEffect(() => {
    const own = keepScroll(root.current!)
    keeper.current = own
    const off = store.subscribe(own.check)
    return () => {
      off()
      own.stop()
    }
  }, [store])
  useLayoutEffect(() => keeper.current?.show(`${item} ${panel}`), [item, panel])
  return (
    <div ref={root} className="contents">
      {children}
    </div>
  )
}

// useLeastHeight keeps a panel's group at least def.minHeight high, in whichever group it moves to, so
// a short window shrinks the other groups first. Constraints are not saved with a layout: this sets them
// again on every load.
function useLeastHeight(def: PanelDef, api: DockviewPanelApi | undefined) {
  useEffect(() => {
    if (!api || !def.minHeight) return
    const least = def.minHeight
    const apply = () => api.group?.api.setConstraints({ minimumHeight: least })
    apply()
    const moved = api.onDidGroupChange(apply)
    return () => moved.dispose()
  }, [api, def.minHeight])
}

// RunGate shows its panel once a run is picked; until then it offers the latest runs to pick, in place.
function RunGate({ def, children }: { def: PanelDef; children: ReactNode }) {
  const [picked] = useSelection()
  const run = useRun(picked.run)
  if (!picked.run || run.error === 'not found') {
    return (
      <div data-slot="run-gate" className="h-full overflow-auto">
        <Empty className="min-h-full">
          <EmptyIcon name="pulse" />
          <EmptyTitle>{picked.run ? 'This run is gone' : 'No run picked'}</EmptyTitle>
          {picked.run && (
            <EmptyDescription>forge no longer lists the run this panel showed: it was deleted, or its folder moved.</EmptyDescription>
          )}
          <PickRun what={def.title} />
        </Empty>
      </div>
    )
  }
  return children
}

// A panel's code comes from the app when the panel first opens. An app updated since this page was loaded has it under
// another name, so every try fails until the page is loaded again. (What Chrome, Firefox, Safari and Vite say then.)
const NOT_LOADED = /dynamically imported module|Importing a module script failed|Unable to preload CSS/i

interface BoundaryState {
  error: Error | null
}

// PanelBoundary keeps a panel that fails to the panel: it says what happened and can start again.
export class PanelBoundary extends Component<{ def: PanelDef; children: ReactNode }, BoundaryState> {
  override state: BoundaryState = { error: null }

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`The ${this.props.def.title} panel stopped.`, error, info.componentStack)
  }

  override render() {
    const { error } = this.state
    if (!error) return this.props.children
    if (NOT_LOADED.test(error.message)) {
      return (
        <div data-slot="panel-error" className="h-full overflow-auto">
          <Empty className="min-h-full">
            <EmptyIcon name="refresh" />
            <EmptyTitle>{this.props.def.title} did not load</EmptyTitle>
            <EmptyDescription>The app was updated while this page was open, or it is not running. Load the page again to go on with the app as it is now.</EmptyDescription>
            <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
              Load the page again
            </Button>
          </Empty>
        </div>
      )
    }
    return (
      <div data-slot="panel-error" className="h-full overflow-auto">
        <Empty className="min-h-full">
          <EmptyIcon name="kit:alert" />
          <EmptyTitle>{this.props.def.title} stopped</EmptyTitle>
          <EmptyDescription>
            Something in it went wrong: <span className="mono-code wrap-anywhere">{error.message}</span>
          </EmptyDescription>
          <Button variant="outline" size="sm" onClick={() => this.setState({ error: null })}>
            Try again
          </Button>
        </Empty>
      </div>
    )
  }
}
