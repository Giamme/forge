// The rows of a small list that one picks from with a field over it (a project, who answers, a model, what a message points
// at): a sign, a name, something quiet about it and at its end, one line each. The keys stay in the field (lib/option-keys.ts).
import { Fragment, type ReactNode } from 'react'
import { Icon, type IconName } from '@/components/icons'
import { Input } from '@/components/ui/input'
import type { useOptionKeys } from '@/lib/option-keys'
import { cn } from '@/lib/utils'

export interface PickRow {
  id: string
  group?: string // the heading over it, where the row before has another
  icon?: IconName | ReactNode
  name: ReactNode
  about?: ReactNode
  end?: ReactNode
  picked?: boolean
  quiet?: boolean
  title?: string
  into?: { label: string; go: () => void } // what is in it, a step further: Tab goes there too
  'data-piece'?: string // an extension's piece, by its id
  onMenu?: (event: React.MouseEvent) => void // a right click on it
  pick: () => void
}

type Keys = ReturnType<typeof useOptionKeys>

const ROW = 'group/row flex min-h-7 flex-none cursor-pointer items-center gap-2 rounded-small px-1.5 py-1 text-left text-[13px] text-ink hover:bg-key-hover aria-selected:bg-key-hover'

export function PickRows({ rows, keys, label, className }: { rows: readonly PickRow[]; keys: Keys; label: string; className?: string }) {
  return (
    <div {...keys.list} aria-label={label} className={cn('flex min-h-0 flex-col overflow-y-auto', className)}>
      {rows.map((row, n) => (
        <Fragment key={row.id}>
          {row.group && row.group !== rows[n - 1]?.group && (
            <div role="presentation" className="flex min-h-7 flex-none items-end px-1.5 pb-1 label-small text-muted-foreground">
              {row.group}
            </div>
          )}
          <div {...keys.option(n)} title={row.title} onContextMenu={row.onMenu} data-piece={row['data-piece']} className={cn(ROW, row.quiet && 'text-ink-2')}>
            {row.icon && <span className="flex w-3.5 flex-none justify-center text-ink-2">{typeof row.icon === 'string' ? <Icon name={row.icon as IconName} size={13} /> : row.icon}</span>}
            <span className={cn('min-w-0 truncate', row.about ? 'max-w-[72%] flex-none' : 'flex-1')}>{row.name}</span>
            {row.about && <span className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">{row.about}</span>}
            {row.end && <span className="flex-none text-[12px] text-muted-foreground">{row.end}</span>}
            {row.into && (
              // For the pointer alone: an option holds no key of its own, and Tab does the same.
              <span
                aria-hidden="true"
                title={row.into.label}
                onClick={(event) => {
                  event.stopPropagation()
                  row.into!.go()
                }}
                className="-my-1 -mr-1 grid size-6 flex-none place-items-center rounded-small text-muted-foreground hover:bg-key hover:text-ink"
              >
                <Icon name="chev-r" size={12} />
              </span>
            )}
            {row.picked && (
              <>
                <Icon name="check" size={12} className="flex-none" />
                <span className="sr-only">, picked now</span>
              </>
            )}
          </div>
        </Fragment>
      ))}
    </div>
  )
}

// PickField is the field over such a list.
export function PickField({ keys, label, placeholder, value, onChange, onKeyDown, ...props }: {
  keys: Keys
  label: string
  placeholder: string
  value: string
  onChange: (text: string) => void
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void // before the list's own
  ref?: React.Ref<HTMLInputElement>
  'aria-invalid'?: boolean
  'aria-describedby'?: string
}) {
  const { onKeyDown: moves, ...field } = keys.field
  return (
    <div className="relative flex flex-none items-center">
      <Icon name="search" size={13} className="pointer-events-none absolute left-2 text-muted-foreground" />
      <Input
        {...props}
        size="sm"
        spellCheck={false}
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => {
          onChange(event.target.value)
          keys.again()
        }}
        className="w-full pl-7"
        {...field}
        onKeyDown={(event) => {
          onKeyDown?.(event)
          if (!event.defaultPrevented) moves(event)
        }}
      />
    </div>
  )
}
