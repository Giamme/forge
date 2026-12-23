// What an extension's open panel says of itself (lib/panel-face.ts), where the app draws it: its keys in the
// page header (or in its own header, when it is docked beside something else), its badge and its unsaved mark
// beside its title, and the AI at work in it.
import { useRef, type MouseEvent } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { MenuItems } from '@/components/extension-menu'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useActivity } from '@/lib/extension-activity'
import { usePanelFace, type HeaderKey } from '@/lib/panel-face'
import { cn } from '@/lib/utils'

// Where the header has no room for them, the words of a key that has an icon give way (head-room.ts).
const GUEST = { key: 'relative in-[[data-short~=guests]]:px-2', words: 'in-[[data-short~=guests]]:sr-only' }
const MAIN = { key: 'relative in-[[data-short~=main]]:px-2', words: 'in-[[data-short~=main]]:sr-only' }

export function HeaderKeys({ panel, quiet = false }: { panel: string | undefined; quiet?: boolean }) {
  const face = usePanelFace(panel)
  if (!face?.keys.length) return null
  return (
    <div
      role="group"
      aria-label={`Keys of ${face.extension}`}
      data-slot="header-keys"
      className="flex flex-none items-center gap-1 in-[[data-short~=rows]]:order-1 in-[[data-short~=rows]]:shrink in-[[data-short~=rows]]:basis-full in-[[data-short~=rows]]:flex-wrap"
    >
      {face.keys.map((key) => (
        <Key key={key.id} def={key} quiet={quiet} press={(item, pasted) => face.press(key.id, item, pasted)} focus={face.focus} />
      ))}
    </div>
  )
}

// A press on a key leaves the keyboard with the extension's page, or gives it to it, as a key in the page
// itself would. Did the press first take it into the app's page, a page that moves the focus as its answer
// could lose it again: a press on Play, and Escape did nothing. (The kit has a field being typed in take its
// value before the press.) Pressed from the keyboard, a key keeps the focus.
function Key({ def, quiet, press, focus }: { def: HeaderKey; quiet: boolean; press(item?: string, pasted?: Promise<string>): void; focus(): void }) {
  const picked = useRef(false)
  const words = def.label && !quiet
  const main = def.primary && !quiet
  const look = main ? 'default' : words ? 'outline' : 'ghost'
  const short = words && def.icon ? (main ? MAIN : GUEST) : undefined
  const face = (
    <>
      {def.icon && <Icon name={def.icon} size={words ? 14 : 16} />}
      {(words || !def.icon) && <span className={short?.words}>{def.label ?? def.title}</span>}
      {def.menu && words && <Icon name="chev-d" size={12} />}
    </>
  )
  const props = {
    variant: look,
    size: def.icon && !words ? 'icon-sm' : 'sm',
    className: short?.key,
    disabled: def.disabled,
    'aria-label': def.title,
    ...(def.on === undefined ? {} : { 'aria-pressed': def.on }),
  } as const
  if (def.menu) {
    const left = (how: string) => {
      if (how === 'keyboard' && !picked.current) return true
      focus()
      return false
    }
    return (
      <DropdownMenu onOpenChange={(open) => open && (picked.current = false)}>
        <Tip label={def.title}>
          <DropdownMenuTrigger render={<Button {...props} />}>{face}</DropdownMenuTrigger>
        </Tip>
        <DropdownMenuContent align="end" className="min-w-44" finalFocus={left}>
          <MenuItems
            items={def.menu}
            pick={({ id, pasted }) => {
              picked.current = true
              press(id, pasted)
            }}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }
  const hold = (event: MouseEvent) => {
    event.preventDefault()
    focus()
  }
  return (
    <Tip label={def.title}>
      <Button {...props} onMouseDown={hold} onClick={() => press()}>
        {face}
      </Button>
    </Tip>
  )
}

// PanelMarks are a panel's badge and unsaved mark, after its title.
export function PanelMarks({ panel, className }: { panel: string; className?: string }) {
  const face = usePanelFace(panel)
  if (!face?.badge && !face?.dirty) return null
  return (
    <span data-slot="panel-marks" className={cn('inline-flex flex-none items-center gap-1.5', className)}>
      {face.badge && <span className="rounded-small bg-key px-1 mono-meta text-[11px] text-ink-2">{face.badge}</span>}
      {face.dirty && (
        <span role="img" aria-label="Not saved" title="Not saved" className="size-[7px] rounded-full bg-ink-2" />
      )}
    </span>
  )
}

// AtWork names the AI that works in the extension through its live tools now, and what it does: on for as
// long as it works, and a moment after. In a narrow window its words give way, not the header's row.
export function AtWork({ extension }: { extension: string }) {
  const work = useActivity(extension)
  if (!work) return null
  return (
    <span
      data-slot="at-work"
      title={`${work.by}: ${work.title}`}
      className={cn('inline-flex max-w-max min-w-0 flex-[1_1_110px] items-center gap-1.5 overflow-hidden rounded-full border border-rule-2 bg-module-2 py-0.5 pr-2.5 pl-2 text-[12px] text-ink-2 transition-opacity', !work.running && 'opacity-70')}
    >
      <Lamp state={work.running ? 'amber' : 'green'} decorative className="size-[7px]" />
      <span className="flex-none font-semibold text-ink-strong">{work.by}</span>
      <span className="max-w-44 min-w-0 truncate">{work.title}</span>
    </span>
  )
}
