// ContextKey is the name of a thing that goes with a message, or went with one. On a press it shows all that a model
// gets of it: its text and its picture. An extension wrote it as often as not, so none of it may go unseen: the text is
// shown as plain text, and in place of a letter that does not show stands its number.
import { useEffect, useMemo, useState } from 'react'
import { Icon, type IconName } from '@/components/icons'
import { ScrollPre } from '@/components/scroll-pre'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { dataUrl } from '@/lib/chat-desk'
import { named, spelled, unseen } from '@/lib/hidden'
import { cn } from '@/lib/utils'

export interface ContextKeyProps {
  icon: IconName
  title: string
  text?: string
  image?: Blob
  className?: string
}

export function ContextKey({ icon, title, text, image, className }: ContextKeyProps) {
  const look = cn('inline-flex min-w-0 items-center gap-1', className)
  const name = (
    <>
      <Icon name={icon} size={12} className="flex-none text-muted-foreground" />
      <span className="truncate">{title}</span>
    </>
  )
  if (!text && !image) return <span className={look}>{name}</span>
  return (
    <Popover>
      <PopoverTrigger className={cn(look, 'cursor-pointer hover:text-ink-strong data-popup-open:text-ink-strong')}>{name}</PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-96 max-w-[calc(100vw-24px)] gap-2 p-3">
        <All title={title} text={text} image={image} />
      </PopoverContent>
    </Popover>
  )
}

function All({ title, text = '', image }: Pick<ContextKeyProps, 'title' | 'text' | 'image'>) {
  const hidden = useMemo(() => unseen(`${title}\n${text}`), [title, text])
  return (
    <>
      <PopoverTitle className="text-body font-semibold wrap-anywhere text-ink-strong">{spelled(title)}</PopoverTitle>
      {image && <Look image={image} name={title} />}
      {text && (
        <ScrollPre label="What the model reads" className="m-0 max-h-60 overflow-auto rounded-small bg-groove px-2.5 py-2 mono-code wrap-anywhere whitespace-pre-wrap text-ink-2">
          {spelled(text)}
        </ScrollPre>
      )}
      {hidden.length > 0 && (
        <p className="m-0 flex items-start gap-2 text-body text-warn-ink">
          <Icon name="eye" size={14} className="mt-[3px] flex-none" />
          <span>Some of its letters do not show: {named(hidden)}. Here they stand as numbers. A model reads them.</span>
        </p>
      )}
    </>
  )
}

function Look({ image, name }: { image: Blob; name: string }) {
  const [address, setAddress] = useState('')
  useEffect(() => {
    let gone = false
    dataUrl(image).then(
      (url) => !gone && setAddress(url),
      () => {},
    )
    return () => {
      gone = true
    }
  }, [image])
  return address && <img src={address} alt={`How ${name} looks`} className="max-h-60 w-full rounded-small border border-rule bg-field object-contain" />
}
