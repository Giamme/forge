// "@" in a composer: it opens a list, at the place where one writes, of what the message can point at. Those are the files and
// folders of the project that it is about, or of any other project, which is read there and never changed, and what an
// extension has to pick from, which goes with the message as a chip (Contract 10). The keys stay in the field all along.
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import type { ContextItem } from '@/lib/chat-desk'
import type { Piece } from '@/lib/extension-pieces'
import { useFolders, wholePath } from '@/lib/folders'
import { asked, writtenAs, type Named } from '@/lib/mentions'
import { useOptionKeys } from '@/lib/option-keys'
import { usePlaces } from '@/lib/places'
import { usePointing } from '@/lib/pointing'
import { AttachPanel } from '@/workbench/AttachFrom'
import { useOwnMenu } from '@/workbench/use-own-menu'
import { usePlaced } from '@/workbench/use-pieces'
import { PointList, PointMarks } from './point-at'
import { foldersLike, isWritten, pointRows, type PointRow } from './point-rows'

interface Points {
  project: string // what the message is about: its paths are those of this repository
  also?: readonly string[] // further ones: then each path begins with its repository's name
  onAttach: (items: ContextItem[]) => void // what was picked from an extension
  disabled?: boolean
}

const NONE: readonly string[] = []

// write puts text over what is selected in a field, as a key would: the person can take it back with the field's own undo.
function write(field: HTMLTextAreaElement, text: string) {
  const page = field.ownerDocument
  if (typeof page.execCommand === 'function' && page.execCommand(text ? 'insertText' : 'delete', false, text)) return
  field.setRangeText(text, field.selectionStart, field.selectionEnd, 'end')
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

// usePointAt gives a composer what it takes for that: for its field box, what is drawn behind the field, and a key for its bar.
export function usePointAt(box: RefObject<HTMLTextAreaElement | null>, text: string, onChange: (text: string) => void, { project, also = NONE, onAttach, disabled = false }: Points) {
  const [at, setAt] = useState<{ from: number; to: number; find: string } | null>(null) // what is being written
  const shut = useRef<number | null>(null) // the sign whose list was sent away: it stays so
  const made = useRef<number | null>(null) // the sign that the key wrote: it goes with the list
  const anchor = useRef<HTMLSpanElement>(null)
  const key = useRef<HTMLSpanElement>(null)
  const [piece, setPiece] = useState<Piece | null>(null)
  const [own, menu, menuOpen] = useOwnMenu()
  const { repos, own: called, others } = usePointing([project, ...also])
  const placed = usePlaced('composer', { project })

  const find = at?.find ?? ''
  const whole = wholePath(find)
  const inside = at && !whole ? [...called, ...others].find(({ name }) => find.toLowerCase().startsWith(`${name.toLowerCase()}/`)) : undefined
  const looked = inside ? find.slice(inside.name.length + 1) : find
  // Where they are looked for, each with the name that its paths begin with.
  const roots: readonly Named[] = !at || whole ? [] : inside ? [inside] : called.length ? (find ? called : []) : repos.map((root) => ({ name: '', root }))
  const { places, late, error } = usePlaces(
    roots.map(({ root }) => root),
    looked,
  )
  const cut = Math.max(find.lastIndexOf('/'), find.lastIndexOf('\\')) + 1
  const listing = useFolders(whole ? find.slice(0, cut) || find : '', false, !!at && whole)

  const close = () => {
    if (at && made.current === at.from && !find) onChange(text.slice(0, at.from) + text.slice(at.to))
    made.current = null
    setAt(null)
  }
  const dismiss = () => {
    shut.current = at?.from ?? null
    close()
  }
  // put writes a place in the stead of what was written of it; stay goes on from there.
  const put = (path: string | null, stay = false) => {
    const field = box.current
    if (!field || !at) return
    const said = path === null ? '' : writtenAs(path)
    const after = text.slice(at.to)
    const quote = after.startsWith('"') && text[at.from + 1] === '"' ? 1 : 0
    const gap = said && !stay && !/^\s/.test(after.slice(quote)) ? ' ' : ''
    made.current = null
    field.focus({ preventScroll: true })
    field.setSelectionRange(at.from, at.to + quote)
    write(field, `${stay && said.endsWith('"') ? said.slice(0, -1) : said}${gap}`)
    if (stay) return
    if (said && !gap) field.setSelectionRange(field.selectionStart + 1, field.selectionStart + 1)
    setAt(null)
  }
  // take is what a pick of a row does; inside goes on with what is in it.
  const take = ({ put: path, piece }: PointRow, inside = false) => {
    put(path ?? null, inside)
    if (piece) setPiece(piece)
  }
  const look = (field: HTMLTextAreaElement, typed: boolean) => {
    const now = field.selectionStart === field.selectionEnd ? asked(field.value, field.selectionStart) : null
    if (!now) shut.current = null
    const open = now && now.from !== shut.current && (typed || at?.from === now.from)
    if (open) setAt({ ...now, to: field.selectionStart })
    else if (at) setAt(null)
    if (typed) keys.again()
  }

  const providers = [...placed.keys, ...placed.more]
  const rows = !at ? [] : whole ? foldersLike(find, listing.listing) : pointRows({ find, looked, inside, called, others, roots, places, late, providers })
  // What is written out already needs no list: Enter sends it.
  const exact = isWritten(find, roots, places)
  const open = !!at && !disabled && !exact && (rows.length > 0 || late || listing.loading)
  const keys = useOptionKeys({ count: open ? rows.length : 0, first: true, onPick: (n) => take(rows[n]) })

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!open || event.shiftKey || event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      return dismiss()
    }
    const row = rows[Math.max(0, keys.at)]
    if (event.key === 'Tab' && row && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      return take(row, !!row.inside)
    }
    keys.field.onKeyDown(event)
  }
  // start is the key's press: it writes the sign, as a person would.
  const start = () => {
    const field = box.current
    if (!field) return
    if (open) return dismiss()
    field.focus({ preventScroll: true })
    const from = field.selectionStart
    const gap = from && !/[\s([{“"']/.test(field.value[from - 1]) ? ' ' : ''
    shut.current = null
    made.current = from + gap.length
    write(field, `${gap}@`)
  }

  const names = useMemo(() => [...called, ...others].map(({ name }) => name), [called, others])
  const label = placed.keys.length || placed.more.length ? 'Point at a file, a folder or a project, or attach from an extension' : 'Point at a file, a folder or a project'
  const shown: { field: object; look: typeof look; onKeyDown: typeof onKeyDown; onBlur: () => void; behind: ReactNode; key: ReactNode } = {
    field: open && rows.length ? { 'aria-autocomplete': 'list', 'aria-controls': keys.field['aria-controls'], 'aria-activedescendant': keys.field['aria-activedescendant'] } : {},
    look,
    onKeyDown,
    onBlur: () => {
      // Another window has the keys for a moment, or the list's own menu.
      if (at && box.current?.ownerDocument.activeElement !== box.current && !menuOpen) close()
    },
    behind: <PointMarks text={text} names={names} box={box} anchor={anchor} at={open ? at : null} />,
    key: (
      <span ref={key} data-slot="point-key" className="inline-flex flex-none items-center">
        <Tip label={label} shortcut="@">
          <Button variant="ghost" size="icon-sm" aria-label={label} disabled={disabled} aria-haspopup="listbox" aria-expanded={open} onMouseDown={(event) => event.preventDefault()} onClick={start}>
            <Icon name="at" size={15} />
          </Button>
        </Tip>
        {open && (
          <PointList
            key={at.from}
            rows={rows}
            keys={keys}
            onPick={take}
            onMenu={own}
            anchor={anchor}
            late={late || listing.loading}
            problem={error ?? listing.error}
            foot={others.length ? 'Tab looks inside. Other projects are read, never changed.' : 'Tab looks inside a folder.'}
            onClose={(event) => {
              if (!(event.target instanceof Node) || !box.current?.closest('[data-slot=composer]')?.contains(event.target)) dismiss()
            }}
          />
        )}
        {menu}
        <AttachPanel piece={piece} context={placed.context} anchor={key} onClose={() => setPiece(null)} onPick={onAttach} />
      </span>
    ),
  }
  return shown
}
