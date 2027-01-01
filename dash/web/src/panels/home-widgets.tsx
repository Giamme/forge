// The widgets of Home, below the composer: each is a tile that says the one thing to know, or an open card to work with. What
// is open stays so (the setting home.open). The app's own are in the registry (workbench/home-cards.ts).
import { createContext, useContext, useMemo, useRef, type ReactNode } from 'react'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { move } from '@/lib/move'
import { usePref } from '@/lib/prefs'
import { cn } from '@/lib/utils'
import { HOME_OPEN, isOpenList, useHomeWidgets } from '@/workbench/home-cards'
import { Section } from './home-parts'
import { Tipped } from './home-tips'

const SHUT: readonly string[] = []

const Fold = createContext<(id: string) => void>(() => {})

export function Widgets() {
  const all = useHomeWidgets()
  const [kept, keep] = usePref<readonly string[]>(HOME_OPEN, SHUT, isOpenList)
  const box = useRef<HTMLDivElement>(null)
  const open = all.filter((widget) => kept.includes(widget.id))
  const shut = all.filter((widget) => !kept.includes(widget.id))

  // The key that was pressed goes with its widget, and the keys of somebody who works with them stay on it.
  const fold = (id: string, to: readonly string[]) => {
    const had = box.current?.contains(document.activeElement)
    void move('fold', () => keep([...to])).then(() => {
      if (had && !box.current?.contains(document.activeElement)) box.current?.querySelector<HTMLElement>(`[data-folds="${CSS.escape(id)}"]`)?.focus({ preventScroll: true })
    })
  }
  const one = (id: string) => fold(id, kept.includes(id) ? kept.filter((was) => was !== id) : [...kept, id])
  const whole = open.length > 0 && !shut.length
  const words = whole ? 'Close all' : 'Open all'
  return (
    <Fold value={one}>
      <div ref={box} data-slot="widgets" className="relative flex flex-col gap-2 pt-10">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={words}
          title={words}
          data-folds="all"
          onClick={() => fold('all', whole ? [] : all.map((widget) => widget.id))}
          className="absolute top-1.5 right-0 text-muted-foreground"
        >
          <Icon name={whole ? 'kit:chevrons-down-up' : 'kit:chevrons-up-down'} size={15} />
        </Button>
        {open.length > 0 && (
          <div data-all={whole || undefined} className="group/cards grid grid-cols-1 items-start gap-2 @[820px]/home:grid-cols-2 @[1240px]/home:grid-cols-3">
            {open.map(({ id, Widget }) => (
              <Widget key={id} open />
            ))}
          </div>
        )}
        {shut.length > 0 && (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(184px,1fr))] gap-2">
            {shut.map(({ id, Widget }) => (
              <Widget key={id} open={false} />
            ))}
          </div>
        )}
      </div>
    </Fold>
  )
}

export interface WidgetProps {
  id: string
  name: string
  open: boolean
  count?: number
  glance: ReactNode // closed: the one thing to know
  says?: ReactNode // its tip: all that there is to know of it
  action?: ReactNode // open: the key or the link beside its name
  wide?: boolean // open: it takes two places where all are open
  children: ReactNode
}

export function Widget({ id, name, open, count, glance, says, action, wide, children }: WidgetProps) {
  const fold = useContext(Fold)
  const style = useMemo(() => ({ '--moves-as': `widget-${id}` }) as React.CSSProperties, [id])
  if (open) {
    return (
      <Section
        title={name}
        count={count}
        data-moves="leaves"
        style={style}
        className={cn('group/widget', wide && '@[820px]/home:group-data-all/cards:col-span-2')}
        action={
          <>
            {action}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Close ${name}`}
              title="Close"
              data-folds={id}
              onClick={() => fold(id)}
              className="-mr-1.5 text-muted-foreground"
            >
              <Icon name="chev-d" size={14} />
            </Button>
          </>
        }
      >
        {children}
      </Section>
    )
  }
  const tile = (
    <button
      type="button"
      aria-expanded="false"
      data-folds={id}
      data-moves="leaves"
      style={style}
      onClick={() => fold(id)}
      className="group/tile grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1.5 gap-y-[3px] rounded-panel border border-rule bg-module px-3.5 pt-[9px] pb-2.5 text-left transition-colors hover:border-rule-2 hover:bg-module-2"
    >
      <span className="truncate text-[13px] leading-[18px] font-semibold text-ink-strong">
        {name}
        {count ? <span className="ml-1.5 text-[12px] font-normal text-muted-foreground">{count}</span> : null}
      </span>
      <Icon name="chev-u" size={13} className="text-ink-2 opacity-0 transition-opacity group-hover/tile:opacity-100 group-focus-visible/tile:opacity-100" />
      <span className="col-span-full flex h-[18px] min-w-0 items-center gap-3 overflow-hidden text-[12.5px] whitespace-nowrap text-ink-2">{glance}</span>
    </button>
  )
  return says ? <Tipped says={says} render={tile} /> : tile
}
