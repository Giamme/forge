// The field that keeps some of a list by words, or finds something in it. It looks and works like the kit's <fd-search>:
// the glass at its left and, once there are words in it, a key that takes them out, as Escape does. In a bar it takes
// what the others leave, up to a width at which one can read what one wrote, and it gives way first, so that a bar needs
// a second line as late as it can.
import { useRef, type KeyboardEvent, type Ref } from 'react'
import { Icon } from '@/components/icons'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { cn } from '@/lib/utils'

export interface SearchFieldProps {
  label: string // what it is for, to a screen reader: "Filter runs"
  value: string
  onValue: (text: string) => void
  placeholder?: string
  shortcut?: string // the key that goes to it, shown while it is empty
  className?: string
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void
  ref?: Ref<HTMLInputElement>
}

export function SearchField({ label, value, onValue, placeholder = 'Filter', shortcut, className, onKeyDown, ref }: SearchFieldProps) {
  const box = useRef<HTMLSpanElement>(null)
  return (
    <span ref={box} data-slot="search-field" className={cn('relative flex max-w-[260px] min-w-[120px] flex-[1000_1_150px] items-center', className)}>
      <Icon name="search" size={13} className="pointer-events-none absolute left-2 text-muted-foreground" />
      <Input
        ref={ref}
        size="sm"
        type="search"
        spellCheck={false}
        aria-label={label}
        aria-keyshortcuts={shortcut}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onValue(event.target.value)}
        onKeyDown={(event) => {
          // Only what is in the field goes. An empty one leaves Escape to what it stands in.
          if (event.key === 'Escape' && value) {
            event.preventDefault()
            event.stopPropagation()
            onValue('')
          }
          onKeyDown?.(event)
        }}
        className="w-full pr-6 pl-7 text-ellipsis [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          tabIndex={-1} // Escape is the keyboard's way
          aria-label="Clear the words"
          onClick={() => {
            onValue('')
            box.current?.querySelector('input')?.focus()
          }}
          className="absolute right-0.5 inline-flex cursor-pointer rounded-small border-0 bg-transparent p-1.5 text-muted-foreground hover:text-ink-strong"
        >
          <Icon name="close" size={12} />
        </button>
      ) : (
        shortcut && (
          <Kbd aria-hidden className="absolute right-1 h-4">
            {shortcut}
          </Kbd>
        )
      )}
    </span>
  )
}
