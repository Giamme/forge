// A place that takes folders that a person drags onto it out of the computer's own windows: the list of projects, and the
// dialog that looks for a folder. Only the app's own window hears where they are (useDroppedPaths): in a browser it is a
// place like any other.
import type { ReactNode } from 'react'
import { Icon } from '@/components/icons'
import { toast } from '@/components/ui/toast'
import { tellWindow } from '@/lib/desktop'
import { useDroppedPaths } from '@/lib/use-dropped-paths'
import { cn } from '@/lib/utils'

const failed = (why: string) => void toast.add({ title: 'The folder was not opened', description: why, data: { lamp: 'red' } })

export function FolderDrop({ says, onFolders, className, children }: { says: string; onFolders: (paths: string[]) => void; className?: string; children: ReactNode }) {
  const { over, place } = useDroppedPaths(
    (paths) => {
      tellWindow('front') // they came out of another program's window
      if (paths.length) onFolders(paths)
      else failed('What was dropped is no folder on this computer.')
    },
    () => failed('Where it is could not be read. Drop it again.'),
  )
  return (
    <div className={cn('relative', className)} {...place}>
      {children}
      {over && (
        <div data-slot="folder-drop" className="absolute inset-1 z-10 flex items-center justify-center rounded-key bg-route/5 ring-2 ring-route ring-inset">
          {/* On a ground of its own, since what is under it is full of words. */}
          <span className="flex items-center gap-2 rounded-key border border-rule-2 bg-module-2 py-2 pr-3.5 pl-3 text-body font-medium text-ink-strong shadow-toast">
            <Icon name="folder" size={16} />
            {says}
          </span>
        </div>
      )}
    </div>
  )
}
