// The notices of extensions. A few of one extension show or wait at a time, and its next one takes the place of
// one of them: a page that tells of every step of a loop fills neither the corner nor the window, and the app's own
// notices, with what they offer to undo, stay in sight. One that says what another still says is that one again.
import type { ComponentProps, ReactNode } from 'react'
import { toast, type ToastData } from '@/components/ui/toast'

export const MOST_NOTICES = 3

export interface ExtensionNotice {
  title: ReactNode
  description?: ReactNode
  data?: ToastData
  actionProps?: ComponentProps<'button'>
}

// A place for a notice, with the words of the last one there. One with a key has none here: it is another each time,
// since what its key does is.
interface Place {
  id: string
  words?: Pick<ExtensionNotice, 'title' | 'description'>
}

const placesOf = new Map<string, Place[]>() // of an extension, the one that was used longest ago first

export function extensionNotice(extension: string, notice: ExtensionNotice): void {
  const { title, description, actionProps } = notice
  const places: Place[] = placesOf.get(extension) ?? Array.from({ length: MOST_NOTICES }, (_, n) => ({ id: `extension/${extension}/${n}` }))
  const again = !actionProps && places.find(({ words }) => words?.title === title && words?.description === description)
  const place = again || places[0]!
  placesOf.set(extension, [...places.filter((one) => one !== place), { id: place.id, words: actionProps ? undefined : { title, description } }])
  // Amber is the lamp of what is at work, and it beats. A notice tells of what happened: one that gives amber means a
  // remark, which is hollow.
  const data = notice.data?.lamp === 'amber' ? { ...notice.data, lamp: 'hollow-amber' as const } : notice.data
  // The one whose place it takes may have had a key or a lamp that this one has not.
  toast.add({ description: undefined, actionProps: undefined, ...notice, data, id: place.id })
}
