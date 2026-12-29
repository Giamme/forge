// A way to get an extension, in the place of the list of them: its heading, what it does, and the key that goes
// back to the list.
import { useId, type ReactNode } from 'react'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'

export function GetPage({ title, about, slot, keys, onClose, children }: { title: string; about: string; slot: string; keys?: ReactNode; onClose: () => void; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} data-slot={slot} className="mx-auto flex w-full max-w-[860px] flex-col gap-4 px-4 pt-4 pb-6">
      <header className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-1">
          <h2 id={id} className="m-0 text-panel text-ink-strong">
            {title}
          </h2>
          <p className="m-0 max-w-[72ch] text-body text-pretty text-ink-2">{about}</p>
        </div>
        <span className="flex flex-none items-center gap-1.5">
          {keys}
          <Button size="sm" variant="ghost" onClick={onClose}>
            <Icon name="close" size={12} />
            Close
          </Button>
        </span>
      </header>
      {children}
    </section>
  )
}
