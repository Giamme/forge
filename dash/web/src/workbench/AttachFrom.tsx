// The panel of an extension that attaches something to the next message (Contract 10), over the composer, to pick in: what
// the user picks there (pieces.pick) is on the composer as chips. The list behind "@" says which there are
// (panels/use-point-at.tsx).
import { useId, type RefObject } from 'react'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTitle } from '@/components/ui/popover'
import type { ContextItem } from '@/lib/chat-desk'
import type { Piece, SlotContext } from '@/lib/extension-pieces'
import { HeaderKeys, PanelMarks } from './HeaderKeys'
import { PieceFrame } from './PieceFrame'
import { Renewed } from './Renewed'

interface AttachPanelProps {
  piece: Piece | null // the one that is open
  context: SlotContext
  anchor: RefObject<HTMLElement | null>
  onClose: () => void
  onPick: (items: ContextItem[]) => void
}

export function AttachPanel({ piece, context, anchor, onClose, onPick }: AttachPanelProps) {
  const face = `attach:${useId()}`
  const picked = (from: Piece) => (items: ContextItem[]) => {
    onClose()
    if (items.length) onPick(items.map((item) => ({ ...item, id: `${from.id}:${item.id}`, icon: item.icon ?? nameOf(from) })))
  }
  return (
    <Popover open={!!piece} onOpenChange={(now) => !now && onClose()}>
      <PopoverContent anchor={anchor} align="start" side="top" className="h-[460px] w-[440px] overflow-hidden">
        {piece && (
          <>
            <div className="flex min-h-10 flex-none items-center gap-2 border-b border-rule pr-1.5 pl-3">
              <Icon name={piece.icon ?? 'puzzle'} size={15} className="flex-none text-ink-2" />
              <PopoverTitle className="min-w-0 truncate text-[13px] font-semibold text-ink-strong">{piece.title}</PopoverTitle>
              <PanelMarks panel={face} />
              <span className="min-w-0 flex-1 truncate mono-meta text-muted-foreground">{piece.extensionName}</span>
              <HeaderKeys panel={face} quiet />
              <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
                <Icon name="close" size={13} />
              </Button>
            </div>
            <div className="relative min-h-0 flex-1 overflow-hidden">
              <Renewed key={piece.src}>
                <PieceFrame piece={piece} context={context} face={face} onPick={picked(piece)} />
              </Renewed>
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}

// nameOf is the provider's icon by its plain name, which is what a message keeps; a drawing of the
// extension's own has none.
const nameOf = (piece: Piece): string | undefined => (piece.icon?.startsWith('url:') ? undefined : piece.icon?.replace(/^kit:/, ''))
