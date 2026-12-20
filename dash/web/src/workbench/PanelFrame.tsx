// What stands around every panel's body: its code loading the first time it opens, an error that
// stops one panel and not the page, and, for the panels that show the selected run, the run itself.
import { Component, Suspense, useEffect, type ComponentType, type ErrorInfo, type ReactNode } from 'react'
import type { DockviewPanelApi } from 'dockview-react'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyTitle } from '@/components/ui/empty'
import { useRun } from '@/lib/live'
import { useCommands, useSelection } from './context'
import type { PanelDef, PanelProps } from './panels'

export function PanelFrame({ def, Body, api }: { def: PanelDef; Body: ComponentType<PanelProps>; api?: DockviewPanelApi }) {
  useLeastHeight(def, api)
  return (
    <PanelBoundary def={def}>
      <Suspense fallback={<div data-slot="panel-loading" className="h-full" aria-busy="true" />}>
        {def.needsRun ? (
          <RunGate def={def}>
            <Body def={def} />
          </RunGate>
        ) : (
          <Body def={def} />
        )}
      </Suspense>
    </PanelBoundary>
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

// RunGate shows its panel once a run is picked, and says why not otherwise.
function RunGate({ def, children }: { def: PanelDef; children: ReactNode }) {
  const [picked, selection] = useSelection()
  const run = useRun(picked.run)
  const commands = useCommands()
  if (!picked.run || run.error === 'not found') {
    return (
      <div data-slot="run-gate" className="h-full overflow-auto">
        <Empty>
          <EmptyTitle>{picked.run ? 'This run is gone' : 'No run picked'}</EmptyTitle>
          <EmptyDescription>
            {picked.run
              ? 'forge no longer lists the run this panel showed: it was deleted, or its folder moved.'
              : `Pick a run in Runs or Every run, and ${def.title} shows it here.`}
          </EmptyDescription>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (picked.run) selection.pickRun(null)
              commands.openPanel('runs')
            }}
          >
            Open Runs
          </Button>
        </Empty>
      </div>
    )
  }
  return children
}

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
    return (
      <div data-slot="panel-error" className="h-full overflow-auto">
        <Empty>
          <EmptyTitle>{this.props.def.title} stopped</EmptyTitle>
          <EmptyDescription>
            Something in it went wrong: <span className="mono-meta break-all">{error.message}</span>
          </EmptyDescription>
          <Button variant="outline" size="sm" onClick={() => this.setState({ error: null })}>
            Try again
          </Button>
        </Empty>
      </div>
    )
  }
}
