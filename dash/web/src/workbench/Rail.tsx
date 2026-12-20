// The panel rail: one button per panel, down the left edge. Pressing one shows or hides that panel in
// the current layout; the shown ones carry the route bar. Needs you carries a red dot while something
// waits.
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Toggle } from '@/components/ui/toggle'
import { useWorkbench } from './context'
import { shortcut } from './keys'
import { usePanels } from './registry'
import { RAIL_PANELS } from './store'

export function Rail({ waiting = 0 }: { waiting?: number }) {
  const store = useWorkbench()
  // The app's own rail panels have their number keys; an extension's come after them, without one.
  const extra = usePanels().filter((def) => def.rail && !RAIL_PANELS.includes(def))
  return (
    <nav aria-label="Panels" data-slot="rail" className="flex w-rail flex-none flex-col items-center gap-1 border-r border-rule bg-desk py-2 box-border">
      {[...RAIL_PANELS, ...extra].map((def, index) => {
        const shown = store.hasPanel(def.id)
        const label = def.id === 'needs-you' && waiting > 0 ? `${def.title} panel, ${waiting} waiting` : `${def.title} panel`
        return (
          <Tip key={def.id} side="right" label={label} shortcut={index < RAIL_PANELS.length ? shortcut({ kind: 'panel', index }) : undefined}>
            <Toggle
              size="icon"
              aria-label={label}
              pressed={shown}
              onPressedChange={() => store.togglePanel(def.id)}
              className="relative size-8 text-muted-foreground data-pressed:text-ink-strong data-pressed:shadow-[inset_2px_0_0_var(--fd-route)]"
            >
              <Icon name={def.icon} size={18} />
              {def.id === 'needs-you' && waiting > 0 && (
                <span aria-hidden="true" className="absolute top-1 right-1 size-[7px] rounded-full bg-lamp-red" />
              )}
            </Toggle>
          </Tip>
        )
      })}
    </nav>
  )
}
