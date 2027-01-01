// What a composer shows for "@" (use-point-at.tsx): the list at the place where one writes, and, behind the words, the marks
// of the places that they point at.
import { Fragment, useLayoutEffect, useRef, useState, type MouseEvent, type RefObject } from 'react'
import { PickRows } from '@/components/pick-rows'
import { Popover, PopoverContent } from '@/components/ui/popover'
import type { Piece } from '@/lib/extension-pieces'
import { isPlace, mentionsIn } from '@/lib/mentions'
import type { useOptionKeys } from '@/lib/option-keys'
import type { PointRow } from './point-rows'

const ROW_HEIGHT = 7 // a row's, in the page's own spacing (components/pick-rows.tsx), as a heading's

const MOST_ROWS = 9.5

interface PointListProps {
  rows: readonly PointRow[]
  keys: ReturnType<typeof useOptionKeys>
  anchor: RefObject<HTMLElement | null>
  late: boolean
  problem: string | null
  foot: string
  onPick: (row: PointRow, inside?: boolean) => void
  onMenu: (piece: Piece) => (event: MouseEvent) => void // a right click on what an extension has
  onClose: (event: Event) => void
}

// PointList is open while it stands. It stays as high as it was with the most in it: one that got shorter with each letter would
// move its rows from under the eyes.
export function PointList({ rows, keys, anchor, late, problem, foot, onPick, onMenu, onClose }: PointListProps) {
  const lines = Math.min(MOST_ROWS, rows.length + new Set(rows.map((row) => row.group)).size)
  const [most, setMost] = useState(lines)
  if (lines > most) setMost(lines)
  const shown = rows.map((row) => ({
    ...row,
    pick: () => onPick(row),
    into: row.inside ? { label: `Look inside ${row.name}`, go: () => onPick(row, true) } : undefined,
    onMenu: row.piece && onMenu(row.piece),
    'data-piece': row.piece?.id,
  }))
  if (!rows.length && !late && !problem) return null
  return (
    <Popover open onOpenChange={(open, { event }) => !open && onClose(event)}>
      {/* The keys stay in the message. */}
      <PopoverContent anchor={anchor} align="start" side="top" sideOffset={6} initialFocus={false} finalFocus={false} className="w-96 gap-0 p-0" data-slot="point-list" onMouseDown={(event) => event.preventDefault()}>
        <div className="flex flex-col p-1.5" style={{ height: `calc(${ROW_HEIGHT * Math.max(most, 1) + 3} * var(--spacing))` }}>
          {rows.length > 0 ? <PickRows rows={shown} keys={keys} label="What this message can point at" /> : <p className="m-0 px-1.5 py-1 text-[12px] text-muted-foreground">{problem ?? 'Looking…'}</p>}
        </div>
        <p className="m-0 flex-none border-t border-rule px-3 py-1.5 text-[12px] text-muted-foreground">{foot}</p>
      </PopoverContent>
    </Popover>
  )
}

interface PointMarksProps {
  text: string
  names: readonly string[] // of the projects
  box: RefObject<HTMLTextAreaElement | null>
  anchor: RefObject<HTMLSpanElement | null>
  at: { from: number; to: number } | null // what is being written
}

// PointMarks is the text of a field once more, behind it, where only the grounds of its marks show: a field has one look for
// all its letters. It wraps as the field does.
export function PointMarks({ text, names, box, anchor, at }: PointMarksProps) {
  const own = useRef<HTMLDivElement>(null)
  const marks = mentionsIn(text).filter(({ path, from }) => from !== at?.from && isPlace(path, names))
  const parts = [...marks.map(({ from, to }) => ({ from, to, mark: true })), ...(at ? [{ ...at, mark: false }] : [])].sort((a, b) => a.from - b.from)
  const some = parts.length > 0
  useLayoutEffect(() => {
    const field = box.current
    if (!some || !field) return
    const follow = () => {
      if (!own.current) return
      own.current.style.width = `${field.clientWidth}px`
      own.current.scrollTop = field.scrollTop
    }
    follow()
    field.addEventListener('scroll', follow)
    const observer = new ResizeObserver(follow)
    observer.observe(field)
    return () => {
      field.removeEventListener('scroll', follow)
      observer.disconnect()
    }
  }, [box, some, text])
  if (!some) return null
  return (
    <div ref={own} aria-hidden="true" data-slot="point-marks" className="pointer-events-none absolute inset-y-0 left-0 overflow-hidden px-3 pt-2.5 pb-1 text-[14px] leading-[1.45] break-words whitespace-pre-wrap text-transparent select-none">
      {parts.map(({ from, to, mark }, n) => (
        <Fragment key={from}>
          {text.slice(n ? parts[n - 1].to : 0, from)}
          <span ref={mark ? undefined : anchor} className={mark ? 'rounded-[3px] bg-ink/[0.09] shadow-[0_0_0_2px] shadow-ink/[0.09]' : undefined}>
            {text.slice(from, to)}
          </span>
        </Fragment>
      ))}
      {text.slice(parts[parts.length - 1].to)}
      {/* A last line with nothing on it has its height too. */}
      {'​'}
    </div>
  )
}
