// Add panel, in the page header: every panel that is not on this page, with what it shows, to find by typing. The
// one chosen lands in its usual place, the main area, the detail pane or the drawer, and its tab can be dragged
// anywhere from there. Ctrl Enter adds one and keeps the list open, to fill a workspace in one go.
import { useMemo, useRef, useState, type RefObject } from 'react'
import { Autocomplete } from '@base-ui/react/autocomplete'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { lands, panelGroups, partShown, type PanelGroup } from './add-panel'
import { describe } from './keys'
import type { PanelDef } from './panels'
import { isExtensionPanel } from './registry'
import type { WorkbenchStore } from './store'

const KEY = 'relative @max-[720px]/head:px-2'

// PanelKey is the page header's key for panels: Add panel, or on a locked page the word that it is locked, which unlocks
// it. A page that holds no panels has no such key.
export function PanelKey({ store }: { store: WorkbenchStore }) {
  if (!store.holdsPanels()) return null
  if (!store.locked()) return <AddPanel store={store} />
  return (
    <Tip label="Nothing on this page moves. Unlock it">
      <Button variant="ghost" size="sm" className={KEY} aria-label="Locked: unlock this page" onClick={() => store.setLocked(false)}>
        <Icon name="lock" size={13} />
        <span className="@max-[720px]/head:sr-only">Locked</span>
      </Button>
    </Tip>
  )
}

function AddPanel({ store }: { store: WorkbenchStore }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tip label="Add a panel to this page">
        <PopoverTrigger render={<Button variant="ghost" size="sm" className={KEY} />}>
          <Icon name="plus" size={13} />
          <span className="@max-[720px]/head:sr-only">Add panel</span>
        </PopoverTrigger>
      </Tip>
      <PanelPicker store={store} onDone={() => setOpen(false)} />
    </Popover>
  )
}

// AddPanelFrom is the same list, opened by something else and standing at anchor.
export function AddPanelFrom({ store, open, anchor, onClose }: { store: WorkbenchStore; open: boolean; anchor: RefObject<Element | null>; onClose: () => void }) {
  return (
    <Popover open={open} onOpenChange={(now) => !now && onClose()}>
      <PanelPicker store={store} anchor={anchor} onDone={onClose} />
    </Popover>
  )
}

function PanelPicker({ store, anchor, onDone }: { store: WorkbenchStore; anchor?: RefObject<Element | null>; onDone: () => void }) {
  return (
    <PopoverContent align="end" anchor={anchor} className="max-h-[min(600px,var(--available-height))] w-[460px] max-w-[94vw] overflow-hidden">
      <PopoverTitle className="sr-only">Add a panel to this page</PopoverTitle>
      <Panels store={store} onDone={onDone} />
    </PopoverContent>
  )
}

function Panels({ store, onDone }: { store: WorkbenchStore; onDone: () => void }) {
  const [query, setQuery] = useState('')
  const highlighted = useRef<PanelDef | undefined>(undefined)
  const addable = store.addable()
  const here = partShown(store.resolved)
  const groups = useMemo(() => panelGroups(addable, here, query), [addable, here, query])
  const total = groups.reduce((sum, group) => sum + group.items.length, 0)
  const add = (def: PanelDef | undefined, another: boolean) => {
    if (!def) return
    store.addFromHeader(def.id)
    if (!another) onDone()
  }
  return (
    <Autocomplete.Root
      open
      inline
      items={groups}
      filter={null}
      value={query}
      onValueChange={(value, details) => details.reason !== 'item-press' && setQuery(value)}
      itemToStringValue={(def: PanelDef) => def.title}
      onItemHighlighted={(def: PanelDef | undefined) => (highlighted.current = def)}
      autoHighlight="always"
      keepHighlight
    >
      <div className="flex flex-none items-center gap-2 border-b border-rule-2 px-3 py-2">
        <Icon name="search" size={15} className="text-muted-foreground" />
        <Autocomplete.Input
          aria-label="Find a panel"
          placeholder="Find a panel by its name or what it shows"
          className="min-w-0 flex-1 border-0 bg-transparent text-[14px] text-ink-strong outline-none placeholder:text-muted-foreground"
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return
            event.preventBaseUIHandler()
            event.preventDefault()
            add(highlighted.current, true)
          }}
        />
      </div>
      <div className="min-h-0 flex-[0_1_auto] overflow-y-auto overscroll-contain">
        <Autocomplete.Empty>
          <p className="m-0 px-3 py-4 text-body text-muted-foreground">{addable.length ? `No panel matches “${query.trim()}”.` : 'Every panel is on this page.'}</p>
        </Autocomplete.Empty>
        <Autocomplete.List className="pb-1.5">
          {(group: PanelGroup) => (
            <Autocomplete.Group key={group.value} items={group.items}>
              <Autocomplete.GroupLabel className="px-3 pt-2.5 pb-1 label-small text-muted-foreground">{group.value}</Autocomplete.GroupLabel>
              <Autocomplete.Collection>
                {(def: PanelDef) => {
                  const where = lands(def)
                  return (
                    <Autocomplete.Item
                      key={def.id}
                      value={def}
                      onClick={(event) => add(def, event.ctrlKey || event.metaKey)}
                      className="mx-1.5 flex cursor-pointer items-start gap-2.5 rounded-key px-1.5 py-1.5 outline-none select-none data-highlighted:bg-key-hover"
                    >
                      <Icon name={def.icon} size={15} className="mt-0.5 flex-none text-muted-foreground" />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="flex min-w-0 items-baseline gap-2">
                          <span className="truncate text-[13.5px] font-semibold text-ink-strong">{def.title}</span>{' '}
                          {isExtensionPanel(def) && <span className="flex-none mono-meta text-muted-foreground">{def.extensionName}</span>}{' '}
                          {where && (
                            <span className="ml-auto inline-flex flex-none items-center gap-1 text-[11.5px] text-muted-foreground">
                              <Icon name={where.icon} size={12} />
                              {where.words}
                            </span>
                          )}
                        </span>{' '}
                        <span className="line-clamp-2 text-[12px] leading-[1.4] text-muted-foreground">{def.summary}</span>
                      </span>
                    </Autocomplete.Item>
                  )
                }}
              </Autocomplete.Collection>
            </Autocomplete.Group>
          )}
        </Autocomplete.List>
      </div>
      <div className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-t border-rule-2 bg-panel-head px-3 py-1.5 mono-meta text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <Kbd>Enter</Kbd>add
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Kbd>{describe({ ctrl: true, code: 'Enter' })}</Kbd>add another
        </span>
        <span className="flex-1" />
        <span aria-live="polite">{total === 1 ? '1 panel' : `${total} panels`}</span>
      </div>
    </Autocomplete.Root>
  )
}
