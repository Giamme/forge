// The keys of a composer that attach something from an extension to the next message (Contract 10): one for
// each provider, which opens the extension's panel over the composer to pick in. What the user picks there
// (pieces.pick) is on the composer as chips.
import { useId, useRef, useState } from 'react'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTitle } from '@/components/ui/popover'
import type { ContextItem } from '@/lib/chat-desk'
import type { Piece } from '@/lib/extension-pieces'
import { HeaderKeys, PanelMarks } from './HeaderKeys'
import { PieceFrame } from './PieceFrame'
import { PieceEntries } from './PieceMenu'
import { PieceKey } from './Pieces'
import { useOwnMenu } from './use-own-menu'
import { usePlaced } from './use-pieces'

export function AttachFrom({ project, disabled = false, onPick }: { project: string; disabled?: boolean; onPick: (items: ContextItem[]) => void }) {
  const placed = usePlaced('composer', { project })
  const [open, setOpen] = useState<Piece | null>(null)
  const [own, menu] = useOwnMenu()
  const keys = useRef<HTMLSpanElement>(null)
  const face = `attach:${useId()}`
  if (!placed.keys.length && !placed.more.length) return null
  const picked = (piece: Piece) => (items: ContextItem[]) => {
    setOpen(null)
    if (items.length) onPick(items.map((item) => ({ ...item, id: `${piece.id}:${item.id}`, icon: item.icon ?? nameOf(piece) })))
  }
  return (
    <span ref={keys} data-slot="attach-from" className="inline-flex flex-none items-center">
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
      {menu}
      {placed.more.length > 0 && (
        <DropdownMenu>
          <Tip label="Attach from more extensions">
            <DropdownMenuTrigger disabled={disabled} render={<Button variant="ghost" size="icon-sm" aria-label="Attach from more extensions" />}>
              <Icon name="more" size={15} />
            </DropdownMenuTrigger>
          </Tip>
          <DropdownMenuContent align="start" side="top" className="max-w-80 min-w-52">
            <PieceEntries shown={placed.more} press={setOpen} />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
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
                <PieceFrame key={open.id} piece={open} context={placed.context} face={face} onPick={picked(open)} />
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
