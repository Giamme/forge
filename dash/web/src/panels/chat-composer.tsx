// The composer of a chat with what goes with its next message (lib/chat-desk.ts): what the message is about
// and the pictures attached, as chips over the text, and the keys that attach a picture, or point at a place (use-point-at.tsx). Describe has a field of its own for the goal, with the same chips below it (Carried). A press on a chip
// shows all that the model gets of it.
import { useRef, type ComponentProps, type ReactNode } from 'react'
import { ChipOff } from '@/components/chip-off'
import { Icon } from '@/components/icons'
import { addPictures, attachTo, changeDesk, useDesk, type ContextItem, type Picture } from '@/lib/chat-desk'
import { iconOf } from '@/lib/extension-icons'
import { cn } from '@/lib/utils'
import { Composer } from './chat-parts'
import { ContextKey } from './context-key'
import { usePointAt } from './use-point-at'

export interface CarryProps {
  place: string // the desk
  lead?: ReactNode // a chip before the others: the run a goal goes on from
  project: string // what the message is about, and an extension is asked about
  also?: readonly string[] // further repositories
  items?: readonly ContextItem[] // what the message is about already (an extension's page says so)
  room?: boolean // the page has not said it yet, and what it said the last time stood here
  frame?: string // where the icons of those are served from
  onItem?: (item: ContextItem) => void // takes one of those off
}

export function ChatComposer({ place, project, also, lead, items = [], room, frame, onItem, ...props }: CarryProps & Omit<ComponentProps<typeof Composer>, 'above' | 'box' | 'at' | 'onPictures' | 'focus'>) {
  const { focus } = useDesk(place)
  const box = useRef<HTMLTextAreaElement>(null)
  const at = usePointAt(box, props.value, props.onChange, { project, also, onAttach: (picked) => attachTo(place, picked, items), disabled: props.disabled })
  return (
    <Composer
      {...props}
      focus={focus}
      onPictures={(files) => void addPictures(place, files)}
      above={<Carried place={place} lead={lead} items={items} room={room} frame={frame} onItem={onItem} className="px-2 pt-2 pb-0.5" />}
      box={box}
      at={at}
    />
  )
}

// CarriedChip is one thing that goes with the message, with the key that takes it off.
export function CarriedChip({ name, about, onOff, children }: { name: string; about?: string; onOff: () => void; children: ReactNode }) {
  return (
    <li title={about} className="inline-flex h-7 max-w-[min(340px,100%)] items-center gap-1 rounded-full border border-rule-2 bg-module-2 text-[12px] text-ink-2">
      {children}
      <ChipOff label={`Leave out ${name}`} onPress={onOff} />
    </li>
  )
}

// Carried is what goes with the next message; each part can be left out.
export function Carried({ place, lead, items = [], room, frame, onItem, className }: Omit<CarryProps, 'project' | 'also'> & { className?: string }) {
  const { attached, pictures } = useDesk(place)
  const looks = [...items, ...attached].filter((i) => i.image).length
  if (!lead && !items.length && !attached.length && !pictures.length) {
    return room ? <div data-slot="carried-room" aria-hidden="true" className={cn('box-content h-7', className)} /> : null // of one line
  }
  const detach = (item: ContextItem) => changeDesk(place, { attached: attached.filter((a) => a.id !== item.id) })
  const drop = (picture: Picture) => changeDesk(place, { pictures: pictures.filter((p) => p.id !== picture.id) })
  const chip = (item: ContextItem, off: (item: ContextItem) => void, from?: string) => (
    <CarriedChip key={item.id} name={item.title} onOff={() => off(item)}>
      <ContextKey icon={iconOf(item.icon, from) ?? 'target'} title={item.title} text={item.text} image={item.image} className="h-full rounded-l-full pl-2" />
    </CarriedChip>
  )
  return (
    <ul aria-label="Goes with the message" className={cn('m-0 flex list-none flex-wrap items-center gap-1 p-0', className)}>
      {lead}
      {items.map((item) => chip(item, (it) => onItem?.(it), frame))}
      {attached.map((item) => chip(item, detach))}
      {looks > 0 && <li className="mono-meta px-1 text-muted-foreground">{looks === 1 ? 'with its picture' : `with ${looks} pictures`}</li>}
      {pictures.map((picture) => (
        <li key={picture.id} className="relative size-11 flex-none">
          <img src={picture.url} alt={picture.name} title={picture.name} className="size-full rounded-small border border-rule-2 bg-field object-contain" />
          <button
            type="button"
            aria-label={`Leave out ${picture.name}`}
            onClick={() => drop(picture)}
            className="absolute -top-2.5 -right-2.5 grid size-7 place-items-center rounded-full text-ink-2 hover:text-ink"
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
