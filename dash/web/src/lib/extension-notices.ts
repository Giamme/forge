// The notices of extensions. A few of one extension show or wait at a time, and its next one takes the place of
// one of them: a page that tells of every step of a loop fills neither the corner nor the window, and the app's own
// notices, with what they offer to undo, stay in sight.
import type { ComponentProps, ReactNode } from 'react'
import { toast, type ToastData } from '@/components/ui/toast'

export const MOST_NOTICES = 3

export interface ExtensionNotice {
  title: ReactNode
  description?: ReactNode
  data?: ToastData
  actionProps?: ComponentProps<'button'>
}

const told = new Map<string, number>()

export function extensionNotice(extension: string, notice: ExtensionNotice): void {
  const n = told.get(extension) ?? 0
  told.set(extension, n + 1)
  // Amber is the lamp of what is at work, and it beats. A notice tells of what happened: one that gives amber means a
  // remark, which is hollow.
  const data = notice.data?.lamp === 'amber' ? { ...notice.data, lamp: 'hollow-amber' as const } : notice.data
  // The one whose place it takes may have had a key or a lamp that this one has not.
  toast.add({ description: undefined, actionProps: undefined, ...notice, data, id: `extension/${extension}/${n % MOST_NOTICES}` })
}
