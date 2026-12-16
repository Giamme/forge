// The desk header (board 1): brand, the layout bank, the command field, New run, the dock toggles and
// the Layouts menu, notifications and settings. It wraps below 1180px and holds at 1024px.
import { Icon, type IconName } from '@/components/icons'
import { Lamp } from '@/components/forge/lamp'
import { Plate } from '@/components/forge/plate'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Kbd } from '@/components/ui/kbd'
import { Toggle } from '@/components/ui/toggle'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useAppStatus } from '@/lib/live'
import { isThemeChoice, useTheme } from '@/theme/theme'
import { FOUND_BY } from './blockers'
import { useWorkbench } from './context'
import { shortcut } from './keys'
import type { DockSide } from './layouts'
import { PANELS } from './panels'

const DOCKS: { side: DockSide; icon: IconName }[] = [
  { side: 'left', icon: 'dock-l' },
  { side: 'bottom', icon: 'dock-b' },
  { side: 'right', icon: 'dock-r' },
]

// Without a workbench (forge missing or too old: see ForgeStates), the header keeps only the brand,
// notifications and settings.
export function Header({ workbench = true }: { workbench?: boolean }) {
  const store = useWorkbench()
  const [theme, setTheme] = useTheme()
  const status = useAppStatus()
  const layouts = store.layouts()
  const forge = status?.forge
  return (
    <header
      data-slot="header"
      className="flex min-h-header flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b border-rule bg-desk px-2.5 py-1.5 box-border"
    >
      <Plate size="brand">Forge</Plate>
      {!workbench && <span className="flex-1" />}
      {workbench && (
        <>
          <div className="flex items-center gap-1.5">
            <span className="label-small text-muted-foreground" id="layout-bank-label">
              Layout
            </span>
            <ToggleGroup
              aria-labelledby="layout-bank-label"
              value={[store.layout]}
              onValueChange={(value) => value[0] && store.switchLayout(value[0])}
            >
              {layouts.map((layout, index) => (
                <Tip key={layout.id} label={`${layout.name} layout`} shortcut={shortcut({ kind: 'layout', index })}>
                  <ToggleGroupItem value={layout.id} aria-label={`${layout.name} layout`}>
                    {layout.id === store.layout && <Lamp state="route" decorative />}
                    {layout.name}
                  </ToggleGroupItem>
                </Tip>
              ))}
            </ToggleGroup>
          </div>
          <Tip label="Search or run a command (not built yet)" shortcut={shortcut({ kind: 'palette' })}>
            <button
              type="button"
              aria-disabled="true"
              aria-label="Search or run a command"
              className="mx-auto flex h-key min-w-0 flex-[1_1_180px] max-w-[340px] cursor-default items-center gap-2 rounded-key border border-rule-2 bg-field px-2.5 text-muted-foreground box-border"
            >
              <Icon name="search" size={14} />
              <span className="flex-1 truncate text-left">Search or run a command</span>
              <Kbd>{shortcut({ kind: 'palette' })}</Kbd>
            </button>
          </Tip>
          <Tip label="New run" shortcut={shortcut({ kind: 'new-run' })}>
            <Button onClick={() => store.run({ kind: 'new-run' })}>
              <Icon name="plus" size={13} />
              New run
            </Button>
          </Tip>
          <div className="flex items-center gap-1.5">
            <div role="group" aria-label="Docks" className="inline-flex gap-0.5 rounded-key border border-rule-2 bg-module-2 p-0.5">
              {DOCKS.map(({ side, icon }) => (
                <Tip key={side} label={`Show the ${side} dock`} shortcut={shortcut({ kind: 'dock', side })}>
                  <Toggle
                    size="icon"
                    aria-label={`Show the ${side} dock`}
                    pressed={store.dockVisible(side)}
                    onPressedChange={() => store.toggleDock(side)}
                  >
                    <Icon name={icon} size={15} />
                  </Toggle>
                </Tip>
              ))}
            </div>
            <DropdownMenu>
              <Tip label="Layouts and panels">
                <DropdownMenuTrigger
                  render={<Button variant="ghost" size="icon" aria-label="Layouts and panels" className="border-rule-2" />}
                >
                  <Icon name="layout" size={15} />
                </DropdownMenuTrigger>
              </Tip>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Built in</DropdownMenuLabel>
                  {layouts.map((layout, index) => (
                    <DropdownMenuItem key={layout.id} onClick={() => store.switchLayout(layout.id)}>
                      <Lamp state={layout.id === store.layout ? 'route' : 'off'} decorative />
                      {layout.id === store.layout ? <b className="font-semibold">{layout.name}</b> : layout.name}
                      <DropdownMenuShortcut>{shortcut({ kind: 'layout', index })}</DropdownMenuShortcut>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => store.resetLayout()}>Reset this layout</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Panels in this layout</DropdownMenuLabel>
                  {PANELS.map((def) => (
                    <DropdownMenuCheckboxItem
                      key={def.id}
                      checked={store.hasPanel(def.id)}
                      onCheckedChange={() => store.togglePanel(def.id)}
                      closeOnClick
                    >
                      <Icon name={def.icon} size={14} className="text-muted-foreground" />
                      {def.title}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </>
      )}
      <Tip label="Notifications (not built yet)">
        <Button variant="ghost" size="icon" aria-label="Notifications" aria-disabled="true" className="text-ink-2">
          <Icon name="bell" size={16} />
        </Button>
      </Tip>
      <DropdownMenu>
        <Tip label="Settings">
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Settings" className="text-ink-2" />}>
            <Icon name="sliders" size={16} />
          </DropdownMenuTrigger>
        </Tip>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Theme</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={theme} onValueChange={(value) => isThemeChoice(value) && setTheme(value)}>
              <DropdownMenuRadioItem value="dark" closeOnClick>
                Dark
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="light" closeOnClick>
                Light
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="system" closeOnClick>
                As the system
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
          {forge && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>forge</DropdownMenuLabel>
                <div data-slot="forge-about" className="flex flex-col gap-0.5 px-3 pb-2 text-body text-ink">
                  {forge.state === 'missing' ? (
                    <span>Not found</span>
                  ) : (
                    <>
                      <span>
                        forge {forge.version}
                        {forge.state === 'too-old' && (
                          <span className="text-alert-ink"> (too old: {forge.min_version} or later)</span>
                        )}
                      </span>
                      <span className="mono-meta break-all text-ink-2">{forge.root}</span>
                      {forge.source && FOUND_BY[forge.source] && (
                        <span className="mono-meta text-muted-foreground">{FOUND_BY[forge.source]}</span>
                      )}
                    </>
                  )}
                </div>
              </DropdownMenuGroup>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  )
}
