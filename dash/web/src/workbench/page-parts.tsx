// What the pages the dock draws itself are made of (all workspaces, a Terminals view with no tile): a column that
// scrolls, and in it blocks, each with its heading, what it is about, and a field at the right.
import { useId, type ReactNode } from 'react'
import { useScrollFocus } from '@/lib/scroll-focus'

export function PageColumn({ name, slot, children }: { name: string; slot: string; children: ReactNode }) {
  const scroller = useScrollFocus<HTMLDivElement>()
  return (
    <div ref={scroller} role="region" aria-label={name} data-slot={slot} className="@container h-full overflow-y-auto">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-7 px-5 py-5">{children}</div>
    </div>
  )
}

export function PageBlock({ title, count, about, action, children }: { title: string; count?: number; about?: ReactNode; action?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <div className="min-w-0 flex-[1_1_360px]">
          <h2 id={id} className="m-0 text-panel text-ink-strong">
            {title} {count !== undefined && <span className="ml-1 font-mono text-[12px] font-normal text-muted-foreground">{count}</span>}
          </h2>
          {about && <p className="m-0 mt-0.5 max-w-[78ch] text-body text-ink-2">{about}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

// Cards is a row of cards that wraps.
export function Cards({ children }: { children: ReactNode }) {
  return <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(236px,1fr))] gap-3 p-0">{children}</ul>
}
