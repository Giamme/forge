// MessageLine is where one writes to an agent: a field that grows with what is typed, and the key that sends it. Enter
// sends too, Shift Enter begins a new line.
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Button } from './ui/button'
import { GrowingTextarea } from './ui/textarea'

interface Props {
  label: string // for a screen reader: whom it is for
  hint: string // in the empty field
  value: string
  onChange: (text: string) => void
  onSend: (text: string) => void // what was typed, without the space around it
  action: string // the key's word
  empty?: boolean // it can be sent with nothing typed: a retry, with or without a word to it
  full?: string // why nothing can be sent now
  max?: number
  size?: 'default' | 'sm'
  about?: string // the id of what says where the words go
  className?: string
  children?: ReactNode // more keys, after the first
}

export function MessageLine({ label, hint, value, onChange, onSend, action, empty = false, full, max, size = 'default', about, className, children }: Props) {
  const text = value.trim()
  const ready = !full && (empty || text !== '')
  const send = () => ready && onSend(text)
  return (
    <form
      className={cn('flex items-end gap-1.5', className)}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        send()
      }}
    >
      <GrowingTextarea
        aria-label={label}
        aria-describedby={about}
        placeholder={hint}
        rows={1}
        maxLength={max}
        value={value}
        autoComplete="off"
        // One line of words (1.4em, textarea.tsx), the room over and under it and the edge are as high as the key beside it.
        className={cn(
          'max-h-32 flex-1',
          size === 'sm' ? 'px-2 py-[calc((var(--spacing-key-small)-1.4em)/2-1px)]' : 'py-[calc((var(--spacing-key)-1.4em)/2-1px)]',
        )}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.nativeEvent.isComposing) return
          event.preventDefault()
          send()
        }}
      />
      <Button type="submit" size={size} variant={text ? 'default' : 'outline'} disabled={!ready} title={full}>
        {action}
      </Button>
      {children}
    </form>
  )
}
