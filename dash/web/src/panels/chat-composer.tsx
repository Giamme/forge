// The composer of a chat with what goes with its next message (lib/chat-desk.ts): what the message is about
// and the pictures attached, as chips over the text, and the keys that attach a picture or something from an
// extension. Describe has a field of its own for the goal, with the same chips below it (Carried).
import type { ComponentProps } from 'react'
import { Icon } from '@/components/icons'
import { addPictures, attachTo, changeDesk, useDesk, type ContextItem, type Picture } from '@/lib/chat-desk'
import { iconOf } from '@/lib/extension-icons'
import { cn } from '@/lib/utils'
import { AttachFrom } from '@/workbench/AttachFrom'
import { Composer } from './chat-parts'

export interface CarryProps {
  place: string // the desk
  project: string // what an extension is asked about
  items?: readonly ContextItem[] // what the message is about already (an extension's page says so)
  frame?: string // where the icons of those are served from
  onItem?: (item: ContextItem) => void // takes one of those off
}

export function ChatComposer({ place, project, items = [], frame, onItem, ...props }: CarryProps & Omit<ComponentProps<typeof Composer>, 'above' | 'attach' | 'onPictures' | 'focus'>) {
  const { focus } = useDesk(place)
  return (
    <Composer
      {...props}
      focus={focus}
      onPictures={(files) => void addPictures(place, files)}
      above={<Carried place={place} items={items} frame={frame} onItem={onItem} className="px-2 pt-2 pb-0.5" />}
      attach={<AttachFrom project={project} disabled={props.disabled} onPick={(picked) => attachTo(place, picked, items)} />}
    />
  )
}

const CHIP = 'inline-flex max-w-[min(340px,100%)] items-center gap-1 rounded-full border border-rule-2 bg-module-2 pl-2 text-[12px] text-ink-2'

// Carried is what goes with the next message; each part can be left out.
export function Carried({ place, items = [], frame, onItem, className }: Omit<CarryProps, 'project'> & { className?: string }) {
  const { attached, pictures } = useDesk(place)
  const looks = [...items, ...attached].filter((i) => i.image).length
  if (!items.length && !attached.length && !pictures.length) return null
  const detach = (item: ContextItem) => changeDesk(place, { attached: attached.filter((a) => a.id !== item.id) })
  const drop = (picture: Picture) => changeDesk(place, { pictures: pictures.filter((p) => p.id !== picture.id) })
  const chip = (item: ContextItem, off: (item: ContextItem) => void, from?: string) => (
    <li key={item.id} title={item.text} className={CHIP}>
      <Icon name={iconOf(item.icon, from) ?? 'target'} size={12} className="flex-none text-muted-foreground" />
      <span className="truncate">{item.title}</span>
      <button type="button" aria-label={`Leave out ${item.title}`} onClick={() => off(item)} className="grid size-6 flex-none place-items-center rounded-full text-muted-foreground hover:bg-key-hover hover:text-ink">
        <Icon name="close" size={9} />
      </button>
    </li>
  )
  return (
    <ul aria-label="Goes with the message" className={cn('m-0 flex list-none flex-wrap items-center gap-1 p-0', className)}>
      {items.map((item) => chip(item, (it) => onItem?.(it), frame))}
      {attached.map((item) => chip(item, detach))}
      {looks > 0 && <li className="mono-meta px-1 text-muted-foreground">{looks === 1 ? 'with its picture' : `with ${looks} pictures`}</li>}
      {pictures.map((picture) => (
        <li key={picture.id} className="relative size-11 flex-none">
          <img src={picture.url} alt={picture.name} title={picture.name} className="size-full rounded-small border border-rule-2 object-cover" />
          <button
            type="button"
            aria-label={`Leave out ${picture.name}`}
            onClick={() => drop(picture)}
            className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full text-ink-2 hover:text-ink"
          >
            <span className="grid size-4 place-items-center rounded-full border border-rule-2 bg-module-2">
              <Icon name="close" size={8} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
