// What the extensions add to the app's own panels, drawn by the app (Contract 10): marks, keys and the
// entries of menus. A title or a mark's words are text, and each names its extension; a slot shows two keys
// of an extension at most and keeps the rest in its More menu; every piece can be hidden from its own menu.
// In a list the keys stand over the right end of the row the pointer is on, and the keyboard reaches the same
// through the row's menu (RowMenu.tsx).
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode, type SyntheticEvent } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { Piece } from '@/lib/extension-pieces'
import { cn } from '@/lib/utils'
import { useCommands } from './context'
import { addressOf, hidePiece, kindOf, pointOf, pressable, titleOf, usePress, type Placed, type Point, type Shown } from './use-pieces'

// ---- menus

// PointMenu is a menu open at a point.
export function PointMenu({ point, onClose, children }: { point: Point; onClose: () => void; children: ReactNode }) {
  const anchor = useMemo(() => ({ getBoundingClientRect: () => new DOMRect(point.x, point.y, 0, 0) }), [point])
  return (
    <DropdownMenu open onOpenChange={(open) => !open && onClose()}>
      <DropdownMenuContent side="bottom" align="start" sideOffset={2} anchor={anchor} container={point.at.ownerDocument.body} className="max-w-80 min-w-52">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// OwnEntries is a piece's own menu: whose it is, hiding it, and all that its extension adds.
export function OwnEntries({ piece }: { piece: Piece }) {
  const store = useCommands()
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>From {piece.extensionName}</DropdownMenuLabel>
      <DropdownMenuItem onClick={() => hidePiece(store, piece)}>Hide this {kindOf(piece)}</DropdownMenuItem>
      <DropdownMenuItem onClick={() => store.go(addressOf(piece.extension))}>What {piece.extensionName} adds…</DropdownMenuItem>
    </DropdownMenuGroup>
  )
}

// byExtension groups what a menu lists by the extension it is of, as they come.
function byExtension(shown: readonly Shown[]): Shown[][] {
  const groups = new Map<string, Shown[]>()
  for (const one of shown) groups.set(one.piece.extension, [...(groups.get(one.piece.extension) ?? []), one])
  return [...groups.values()]
}

// PieceEntries are pieces as entries of a menu, under their extensions' names.
export function PieceEntries({ shown, press }: { shown: readonly Shown[]; press: (piece: Piece) => void }) {
  const store = useCommands()
  return (
    <>
      {byExtension(shown).map((group) => (
        <DropdownMenuGroup key={group[0].piece.extension}>
          <DropdownMenuLabel>{group[0].piece.extensionName}</DropdownMenuLabel>
          {group.map((one) => (
            <DropdownMenuItem key={one.piece.id} disabled={one.state.disabled} onClick={() => press(one.piece)}>
              <Icon name={one.piece.icon ?? 'puzzle'} size={14} className="text-ink-2" />
              <span className="min-w-0 truncate">{titleOf(one)}</span>
              {one.state.lamp && <Lamp state={one.state.lamp} className="ml-auto" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => store.go(addressOf())}>What extensions add…</DropdownMenuItem>
    </>
  )
}

const stop = (event: SyntheticEvent) => event.stopPropagation()

// useOwnMenu opens a piece's own menu at a right click on it.
function useOwnMenu(): [(piece: Piece) => (event: MouseEvent) => void, ReactNode, boolean] {
  const [open, setOpen] = useState<{ piece: Piece; point: Point } | null>(null)
  const ask = (piece: Piece) => (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    setOpen({ piece, point: pointOf(event) })
  }
  const menu = open && (
    <PointMenu point={open.point} onClose={() => setOpen(null)}>
      <OwnEntries piece={open.piece} />
    </PointMenu>
  )
  return [ask, menu, !!open]
}

// ---- marks

const MARK = 'inline-flex h-[18px] max-w-[200px] min-w-0 flex-none items-center gap-1 rounded-full border border-rule-2 bg-module-2 px-1.5 text-[11px] leading-none text-ink-2'

// PieceMarks are what the extensions say of a thing: a lamp and a few words each. plain is for a list whose
// rows are options, which hold no control: a mark there is pressed with the pointer, or from the row's menu.
export function PieceMarks({ placed, plain = false, className }: { placed: Placed; plain?: boolean; className?: string }) {
  const [own, menu] = useOwnMenu()
  const press = usePress(placed.context)
  if (!placed.marks.length) return null
  return (
    <span data-slot="piece-marks" className={cn('inline-flex min-w-0 items-center gap-1', className)}>
      {placed.marks.map((one) => {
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
          ...(does ? { onClick: pressed, onDoubleClick: stop } : {}),
        }
        const face = (
          <>
            {state.lamp ? <Lamp state={state.lamp} decorative className="size-[7px]" /> : piece.icon && <Icon name={piece.icon} size={11} className="flex-none" />}
            <span className="sr-only">{titleOf(one)}</span>
            {state.text && <span className="truncate font-mono">{state.text}</span>}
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

// RowKeys are the keys of a list's row, over its right end while the pointer is on the row (the closest
// element with data-row, which is the one they are placed in). className places them, off the row's marks,
// which take a press too. They are for the pointer alone: the row's menu has the same for the keyboard, and
// an option of a list holds no control.
export function RowKeys({ placed, className }: { placed: Placed; className?: string }) {
  const place = useRef<HTMLSpanElement>(null)
  const [over, setOver] = useState(false)
  const [held, setHeld] = useState(false)
  const any = placed.keys.length > 0 || placed.more.length > 0
  useEffect(() => {
    const row = place.current?.closest('[data-row]')
    if (!any || !row) return
    const enter = () => setOver(true)
    const leave = () => setOver(false)
    row.addEventListener('pointerenter', enter)
    row.addEventListener('pointerleave', leave)
    return () => {
      row.removeEventListener('pointerenter', enter)
      row.removeEventListener('pointerleave', leave)
    }
  }, [any])
  if (!any) return null
  return (
    <span ref={place} aria-hidden="true" onClick={stop} onDoubleClick={stop} className={cn('absolute z-[1] flex', className)}>
      {(over || held) && (
        <span data-slot="row-keys" className="inline-flex items-center gap-0.5 rounded-key border border-rule-2 bg-module-2 p-0.5 shadow-key">
          <KeysOf placed={placed} quiet onHeld={setHeld} />
        </span>
      )}
    </span>
  )
}
