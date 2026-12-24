// The keys of a composer that attach something from an extension to the next message (Contract 10): one for
// each provider, which opens the extension's panel over the composer to pick in. What the user picks there
// (pieces.pick) is on the composer as chips. More than a few of them are one key with a menu, which says what each is;
// so are several in a narrow composer, as in an extension's detail pane: the model's chip and the send key come first.
import { useId, useRef, useState } from 'react'
import { Icon, type IconName } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTitle } from '@/components/ui/popover'
import type { ContextItem } from '@/lib/chat-desk'
import type { Piece } from '@/lib/extension-pieces'
import { cn } from '@/lib/utils'
import { HeaderKeys, PanelMarks } from './HeaderKeys'
import { PieceFrame } from './PieceFrame'
import { PieceEntries } from './PieceMenu'
import { PieceKey } from './Pieces'
import { Renewed } from './Renewed'
import { useOwnMenu } from './use-own-menu'
import { usePlaced, type Shown } from './use-pieces'

// FEW is how many stand as keys of their own.
const FEW = 3

interface AttachMenuProps {
  label: string
  icon: IconName
  shown: readonly Shown[]
  disabled: boolean
  press: (piece: Piece) => void
  className?: string
}

function AttachMenu({ label, icon, shown, disabled, press, className }: AttachMenuProps) {
  return (
    <DropdownMenu>
      <Tip label={label}>
        <DropdownMenuTrigger disabled={disabled} render={<Button variant="ghost" size="icon-sm" aria-label={label} className={className} />}>
          <Icon name={icon} size={15} />
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="start" side="top" className="max-w-80 min-w-52">
        <PieceEntries shown={shown} press={press} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function AttachFrom({ project, disabled = false, onPick }: { project: string; disabled?: boolean; onPick: (items: ContextItem[]) => void }) {
  const placed = usePlaced('composer', { project })
  const [open, setOpen] = useState<Piece | null>(null)
  const [own, menu] = useOwnMenu()
  const keys = useRef<HTMLSpanElement>(null)
  const face = `attach:${useId()}`
  const all = [...placed.keys, ...placed.more]
  if (!all.length) return null
  const few = all.length <= FEW
  const picked = (piece: Piece) => (items: ContextItem[]) => {
    setOpen(null)
    if (items.length) onPick(items.map((item) => ({ ...item, id: `${piece.id}:${item.id}`, icon: item.icon ?? nameOf(piece) })))
  }
  return (
    <span ref={keys} data-slot="attach-from" className="inline-flex flex-none items-center">
      {few && (
        <span className={cn('inline-flex items-center', all.length > 1 && '@max-[380px]/composer:hidden')}>
          {placed.keys.map((shown) => (
            <PieceKey
              key={shown.piece.id}
              shown={shown}
              disabled={disabled}
              aria-haspopup="dialog"
              aria-expanded={open?.id === shown.piece.id}
              onPress={() => setOpen(open?.id === shown.piece.id ? null : shown.piece)}
              onMenu={own(shown.piece)}
            />
          ))}
          {placed.more.length > 0 && <AttachMenu label="Attach from more extensions" icon="more" shown={placed.more} disabled={disabled} press={setOpen} />}
        </span>
      )}
      {all.length > 1 && (
        <AttachMenu label="Attach from an extension" icon="blocks" shown={all} disabled={disabled} press={setOpen} className={cn(few && 'hidden @max-[380px]/composer:inline-flex')} />
      )}
      {menu}
      <Popover open={!!open} onOpenChange={(now) => !now && setOpen(null)}>
        <PopoverContent anchor={keys} align="start" side="top" className="h-[460px] w-[440px] max-w-[92vw] overflow-hidden">
          {open && (
            <>
              <div className="flex min-h-10 flex-none items-center gap-2 border-b border-rule pr-1.5 pl-3">
                <Icon name={open.icon ?? 'puzzle'} size={15} className="flex-none text-ink-2" />
                <PopoverTitle className="min-w-0 truncate text-[13px] font-semibold text-ink-strong">{open.title}</PopoverTitle>
                <PanelMarks panel={face} />
                <span className="min-w-0 flex-1 truncate mono-meta text-muted-foreground">{open.extensionName}</span>
                <HeaderKeys panel={face} quiet />
                <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={() => setOpen(null)}>
                  <Icon name="close" size={13} />
                </Button>
              </div>
              <div className="relative min-h-0 flex-1 overflow-hidden">
                <Renewed key={open.src}>
                  <PieceFrame piece={open} context={placed.context} face={face} onPick={picked(open)} />
                </Renewed>
              </div>
            </>
          )}
        </PopoverContent>
      </Popover>
    </span>
  )
}

// nameOf is the provider's icon by its plain name, which is what a message keeps; a drawing of the
// extension's own has none.
const nameOf = (piece: Piece): string | undefined => (piece.icon?.startsWith('url:') ? undefined : piece.icon?.replace(/^kit:/, ''))
