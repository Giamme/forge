// LaunchFolder is the folder a new session opens in: the folders forge has worked in to choose from, and a key that
// browses to any other. The choice is one for the whole app, kept for the next session.
import { useState } from 'react'
import { FolderPicker } from '@/components/folder-picker'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { cn } from '@/lib/utils'
import { useLaunchFolder } from './terminal-parts'

const ANY_FOLDER = { title: 'Pick a folder', about: 'The session opens in it. Folders marked repository hold a .git folder.' }

export function LaunchFolder({ id, labelledBy, size = 'sm', className }: { id?: string; labelledBy?: string; size?: 'sm' | 'default'; className?: string }) {
  const { dir, setDir, folders } = useLaunchFolder()
  const [browsing, setBrowsing] = useState(false)
  return (
    <>
      <span className={cn('flex min-w-0 items-center gap-1', className)}>
        <span className="min-w-0 flex-1">
          <NativeSelect id={id} aria-labelledby={labelledBy} wide size={size} value={dir} title={dir || undefined} onChange={(event) => setDir(event.target.value)} className={cn(dir && 'font-mono')}>
            <NativeSelectOption value="">home folder</NativeSelectOption>
            {folders.map((folder) => (
              <NativeSelectOption key={folder.path} value={folder.path} title={folder.path}>
                {folder.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </span>
        <Tip label="Another folder">
          <Button type="button" variant="outline" size={size === 'sm' ? 'icon-sm' : 'icon'} aria-label="Another folder" onClick={() => setBrowsing(true)}>
            <Icon name="folder" size={14} />
          </Button>
        </Tip>
      </span>
      <FolderPicker open={browsing} onOpenChange={setBrowsing} current={dir} any={ANY_FOLDER} onPick={setDir} />
    </>
  )
}
