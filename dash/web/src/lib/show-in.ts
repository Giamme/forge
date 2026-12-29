// Show in Finder: the system's file manager comes forward with a file or a folder of this computer, picked where it lies. Only
// Forge's own window can have it done. A browser cannot, and it may stand on another computer than the file.
import { toast } from '@/components/ui/toast'
import { desktop, showPlace, useDesktop, type Desktop, type DesktopOS } from './desktop'

const WORDS: Record<DesktopOS, string> = { darwin: 'Show in Finder', windows: 'Show in File Explorer', linux: 'Show in the file manager' }

const wordsIn = (window: Desktop | null) => (window?.folders ? WORDS[window.os] : null)

// showWords are the words for it on this system, or nothing where it cannot be done.
export const showWords = () => wordsIn(desktop())
export const useShowWords = () => wordsIn(useDesktop())

export async function showIn(path: string) {
  const why = await showPlace(path)
  if (why) toast.add({ title: why === 'gone' ? 'Nothing is there' : 'No file manager answered', description: path, data: { lamp: 'hollow-amber' } })
}
