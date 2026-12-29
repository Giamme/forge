// Clamp shows the beginning of something long, and a key for the rest of it. The key is there only when something is
// cut, and what takes the focus in the cut part opens it.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { WordKey } from './word-key'

const SPARE = 1.5 // lines: a rest that is no longer stands there too, since the key for it would take as much room

export function Clamp({ children, lines = 4, className }: { children: ReactNode; lines?: number; className?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [cut, setCut] = useState(false)
  useLayoutEffect(() => {
    const outer = box.current
    if (!outer || !inner.current || open) return
    const room = cut ? (lines + SPARE) / lines : 1 // a cut box is as high as its lines, a whole one may have the spare ones
    const measure = () => setCut(outer.scrollHeight > outer.clientHeight * room + 4)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(measure)
    watch.observe(outer)
    watch.observe(inner.current)
    return () => watch.disconnect()
  }, [open, cut, lines])
  return (
    <div className={cn('flex min-w-0 flex-col items-start gap-0.5', className)}>
      <div
        ref={box}
        onFocus={() => cut && setOpen(true)}
        className={cn('w-full min-w-0', !open && 'overflow-hidden', !open && cut && 'mask-[linear-gradient(#000_55%,transparent)]')}
        style={open ? undefined : { maxHeight: `${(cut ? lines : lines + SPARE) * 1.55}em` }}
      >
        <div ref={inner}>{children}</div>
      </div>
      {(cut || open) && (
        <WordKey aria-expanded={open} onClick={() => setOpen(!open)} className="mono-meta">
          {open ? 'Show less' : 'Show all'}
        </WordKey>
      )}
    </div>
  )
}
