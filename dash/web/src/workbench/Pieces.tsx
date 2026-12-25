// What the extensions add to the app's own panels, drawn by the app (Contract 10): marks and keys. A title or
// a mark's words are text, and each names its extension; a slot shows two keys of an extension at most and
// keeps the rest in its More menu; every piece can be hidden from its own menu (use-own-menu.tsx). In a list
// the keys stand over the right end of the row the pointer is on, and the keyboard reaches the same through
// the row's menu (RowMenu.tsx).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type SyntheticEvent } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { faceOf, roomFor } from './mark-room'
import { PieceEntries } from './PieceMenu'
import { useOwnMenu } from './use-own-menu'
import { pressable, titleOf, usePress, type Placed, type Shown } from './use-pieces'

const stop = (event: SyntheticEvent) => event.stopPropagation()

// ---- marks

const MARK = 'inline-flex h-[18px] max-w-[200px] min-w-0 flex-none items-center rounded-full border border-rule-2 bg-module-2 px-1.5 text-[11px] leading-none text-ink-2'

// A mark's words while the row, the closest @container, is at least --room wide, and nothing below that: the
// factor makes a step of what would be a slope. --fd-cqi is for a browser that takes the row's width another way
// (lib/container-rules.ts).
const WHERE_ROOM =
  'ml-[clamp(0px,(100cqi*var(--fd-cqi,1)_-_var(--room))*999,4px)] max-w-[clamp(0px,(100cqi*var(--fd-cqi,1)_-_var(--room))*999,200px)]'

interface MarksProps {
  placed: Placed
  plain?: boolean
  beside?: number
  className?: string
}

// PieceMarks are what the extensions say of a thing: a lamp and a few words each. plain is for a list whose
// rows are options, which hold no control: a mark there is pressed with the pointer, or from the row's menu.
// beside is how much of a row's width is for what the row is about, in px: the marks have their words in what
// is left (mark-room.ts).
export function PieceMarks({ placed, plain = false, beside, className }: MarksProps) {
  const [own, menu] = useOwnMenu()
  const press = usePress(placed.context)
  if (!placed.marks.length) return null
  const room = beside === undefined ? null : roomFor(placed.marks, beside)
  return (
    <span data-slot="piece-marks" className={cn('inline-flex min-w-0 items-center gap-1', className)}>
      {placed.marks.map((one, i) => {
        const { piece, state } = one
        const does = pressable(piece)
        const pressed = (event: SyntheticEvent) => {
          event.stopPropagation()
          press(piece)
        }
        const props = {
          'data-piece': piece.id,
          title: `${titleOf(one)} · ${piece.extensionName}`,
          onContextMenu: own(piece),
          className: cn(MARK, does && 'cursor-pointer hover:border-ink-2 hover:text-ink-strong', !state.text && 'px-1'),
          style: room ? ({ '--room': `${room[i]}px` } as CSSProperties) : undefined,
          ...(does ? { onClick: pressed, onDoubleClick: stop } : {}),
        }
        const face = (
          <>
            {state.lamp ? <Lamp state={state.lamp} decorative className="size-[7px]" /> : piece.icon && <Icon name={piece.icon} size={11} className="flex-none" />}
            <span className="sr-only">{titleOf(one)}</span>
            {state.text && <span className={cn('truncate font-mono', faceOf(one) > 0 && (room ? WHERE_ROOM : 'ml-1'))}>{state.text}</span>}
          </>
        )
        return does && !plain ? (
          <button key={piece.id} type="button" {...props}>
            {face}
          </button>
        ) : (
          <span key={piece.id} {...props}>
            {face}
          </span>
        )
      })}
      {menu}
    </span>
  )
}

// ---- keys

const WORDS = 2 // keys that still have room for their words in a header

// PieceKeys are the extensions' keys in a header or a toolbar, and a More menu for the rest. With look
// 'words' they say what they do while there are few of them.
export function PieceKeys({ placed, look = 'icons', className }: { placed: Placed; look?: 'icons' | 'words'; className?: string }) {
  const { keys, more } = placed
  if (!keys.length && !more.length) return null
  return (
    <span data-slot="piece-keys" className={cn('inline-flex flex-none items-center gap-1', className)}>
      <KeysOf placed={placed} words={look === 'words' && keys.length <= WORDS} />
    </span>
  )
}

function KeysOf({ placed, words = false, quiet = false, onHeld }: { placed: Placed; words?: boolean; quiet?: boolean; onHeld?: (open: boolean) => void }) {
  const press = usePress(placed.context)
  const [own, menu, owns] = useOwnMenu()
  const [more, setMore] = useState(false)
  const held = owns || more
  useEffect(() => onHeld?.(held), [held, onHeld])
  const tab = quiet ? { tabIndex: -1 } : {}
  return (
    <>
      {placed.keys.map((one) => (
        <PieceKey key={one.piece.id} shown={one} words={words} onPress={() => press(one.piece)} onMenu={own(one.piece)} {...tab} />
      ))}
      {placed.more.length > 0 && (
        <DropdownMenu open={more} onOpenChange={setMore}>
          <Tip label="More from extensions">
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="More from extensions" {...tab} />}>
              <Icon name="more" size={15} />
            </DropdownMenuTrigger>
          </Tip>
          <DropdownMenuContent align="end" className="max-w-80 min-w-52">
            <PieceEntries shown={placed.more} press={press} />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {menu}
    </>
  )
}

// PieceKey is one key of an extension's: its icon, with its words where there is room. What its state says
// at more length (why it is off, say) is its tip.
export function PieceKey({ shown, words, onPress, onMenu, ...props }: { shown: Shown; words?: boolean; onPress: () => void; onMenu?: (event: MouseEvent) => void } & Pick<React.ComponentProps<typeof Button>, 'tabIndex' | 'aria-expanded' | 'aria-haspopup' | 'disabled'>) {
  const { piece, state } = shown
  const title = titleOf(shown)
  const { lamp } = state
  return (
    <Tip label={`${title} · ${piece.extensionName}`}>
      <Button
        {...props}
        variant={words ? 'outline' : 'ghost'}
        size={words ? 'sm' : 'icon-sm'}
        data-piece={piece.id}
        aria-label={words ? undefined : title}
        disabled={props.disabled || state.disabled}
        onClick={onPress}
        onContextMenu={onMenu}
        className={cn('relative', words && 'max-w-52')}
      >
        <Icon name={piece.icon ?? 'puzzle'} size={words ? 14 : 15} />
        {words && <span className="truncate">{state.text ?? piece.title}</span>}
        {lamp && <Lamp state={lamp} decorative className={cn('size-[7px]', !words && 'absolute top-0.5 right-0.5')} />}
      </Button>
    </Tip>
  )
}

// RowPieces are what the extensions add at the right end of a row in a table: their marks, and their keys while
// the pointer is on the row. The keys stand just before the marks, and the title beside them gives way: whoever
// reads it has the pointer on the row. They are in the middle of the cell's height, the closest box that is
// `relative`, so that the cell cuts none of them.
export function RowPieces({ placed, beside, className }: { placed: Placed; beside: number; className?: string }) {
  const [keys, setKeys] = useState(0)
  if (!placed.marks.length && !placed.keys.length && !placed.more.length) return null
  return (
    <span data-slot="row-pieces" className={cn('flex-none', className)} style={{ paddingLeft: keys && keys + 4 }}>
      <RowKeys placed={placed} onWide={setKeys} className="top-1/2 -translate-x-full -translate-y-1/2 pr-1" />
      <PieceMarks placed={placed} plain beside={beside} />
    </span>
  )
}

// RowKeys are the keys of a list's row, over its right end while the pointer is on the row (the closest
// element with data-row, which is the one they are placed in). className places them, off the row's marks,
// which take a press too. They are for the pointer alone: the row's menu has the same for the keyboard, and
// an option of a list holds no control. onWide hears how wide they are, which is 0 while they do not show.
export function RowKeys({ placed, onWide, className }: { placed: Placed; onWide?: (wide: number) => void; className?: string }) {
  const [over, setOver] = useState(false)
  const [held, setHeld] = useState(false)
  const keys = useRef<HTMLSpanElement>(null)
  const any = placed.keys.length > 0 || placed.more.length > 0
  // Each time they are drawn: an extension can change its keys while the pointer rests on the row.
  useLayoutEffect(() => onWide?.(keys.current?.offsetWidth ?? 0))
  const attach = useCallback((place: HTMLSpanElement | null) => {
    const row = place?.closest('[data-row]')
    if (!row) return
    const enter = () => setOver(true)
    const leave = () => setOver(false)
    // An extension that answers late has its keys come under a pointer that is on the row already, and rests there.
    setOver(row.matches(':hover'))
    row.addEventListener('pointerenter', enter)
    row.addEventListener('pointerleave', leave)
    return () => {
      row.removeEventListener('pointerenter', enter)
      row.removeEventListener('pointerleave', leave)
    }
  }, [])
  if (!any) return null
  return (
    <span ref={attach} aria-hidden="true" onClick={stop} onDoubleClick={stop} className={cn('absolute z-[1] flex', className)}>
      {(over || held) && (
        <span ref={keys} data-slot="row-keys" className="inline-flex items-center gap-0.5 rounded-key border border-rule-2 bg-module-2 shadow-key">
          <KeysOf placed={placed} quiet onHeld={setHeld} />
        </span>
      )}
    </span>
  )
}
