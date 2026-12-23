// What the list of extensions and the page of one share: an extension's icon on its plate, its state in
// words, a section with its heading, and what the panels about one say when there is none to show.
import { useId, type ReactNode } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Button, buttonVariants } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { extensionIcon } from '@/lib/extension-icons'
import type { Extension } from '@/lib/extensions'
import { cn } from '@/lib/utils'
import { STATES } from './extension-words'
import { AddressLink } from './home-parts'
import { Say } from './library-parts'
import type { ExtensionHere } from './use-extension'

export function ExtensionPlate({ extension, large = false }: { extension: Extension; large?: boolean }) {
  return (
    <span aria-hidden="true" className={cn('inline-flex flex-none items-center justify-center rounded-panel border border-rule-2 bg-key text-ink-strong', large ? 'size-11' : 'size-9')}>
      <Icon name={extensionIcon(extension)} size={large ? 22 : 18} />
    </span>
  )
}

export function StateWord({ extension }: { extension: Extension }) {
  const state = STATES[extension.state]
  return (
    <span className="inline-flex flex-none items-center gap-2 text-[13px] whitespace-nowrap text-ink">
      <Lamp state={state.lamp} decorative />
      {state.word}
    </span>
  )
}

// Section is one part of an extension's page: its heading, how many there are, its keys at the right, and a
// line that says what it is about.
export function Section({ title, count, about, keys, slot, children }: { title: string; count?: ReactNode; about?: ReactNode; keys?: ReactNode; slot?: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} data-slot={slot} className="flex flex-col gap-2.5">
      <div className="flex min-h-6 flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-rule pb-1.5">
        <h3 id={id} className="m-0 text-item text-ink-strong">
          {title}
        </h3>
        {count !== undefined && <span className="mono-meta text-muted-foreground">{count}</span>}
        {keys && <span className="ml-auto flex flex-wrap items-center gap-1.5">{keys}</span>}
      </div>
      {about && <p className="m-0 max-w-[76ch] text-body text-pretty text-muted-foreground">{about}</p>}
      {children}
    </section>
  )
}

// Failure is why a change was refused.
export function Failure({ children }: { children: ReactNode }) {
  if (!children) return null
  return (
    <p role="alert" className="m-0 text-body text-alert-ink">
      {children}
    </p>
  )
}

// NoExtension stands in for a panel about one extension while there is none: the list is on its way, the
// address names one that is not here, or, away from its page, none is picked yet. A panel beside the page
// leaves it to the page to say that there is no such extension, and where all of them are.
export function NoExtension({ here, what, beside = false }: { here: ExtensionHere; what: string; beside?: boolean }) {
  if (here.loading) return <Say busy>Reading the extensions.</Say>
  if (here.slug && beside) return <Say>There is no such extension, so nothing to show here.</Say>
  if (here.slug)
    return (
      <Empty className="h-full">
        <EmptyIcon name="blocks" />
        <EmptyTitle>
          No extension is named <span className="mono-code">{here.slug}</span> here
        </EmptyTitle>
        <EmptyDescription>It was removed, or the address has a slip in it.</EmptyDescription>
        <EmptyContent>
          <AddressLink href="#/extensions/manage" className={cn(buttonVariants({ variant: 'outline' }), 'hover:no-underline')}>
            All extensions
          </AddressLink>
        </EmptyContent>
      </Empty>
    )
  if (!here.extensions.length) return <Say>There is no extension yet, so nothing to show here.</Say>
  return (
    <div className="flex flex-col items-start gap-2 px-3 py-3">
      <p className="m-0 text-body text-ink-2">Pick an extension to see its {what}.</p>
      <ul aria-label="Extensions to pick" className="m-0 flex w-full list-none flex-col gap-0.5 p-0">
        {here.extensions.map((e) => (
          <li key={e.key}>
            <Button variant="ghost" className="w-full justify-start font-normal text-ink" onClick={() => here.pick(e.key)}>
              <Icon name={extensionIcon(e)} size={14} />
              <span className="min-w-0 flex-1 truncate text-left">{e.name}</span>
              <StateWord extension={e} />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}
