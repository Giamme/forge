// "Open a folder": the picker for a folder that is to be a project, wherever it was asked for.
import { FolderPicker } from '@/components/folder-picker'
import { useForgeData } from '@/lib/live'
import { usePickedRow } from '@/lib/projects'
import { useWorkbench } from './context'
import { openHere } from './open-folder'

const ONE = {
  title: 'Open a folder',
  about: 'It becomes a project that extensions, terminals and runs work in. A folder inside a repository opens the repository.',
  one: 'This holds everything of yours. Pick a folder in it.',
}

export function OpenFolder() {
  const store = useWorkbench()
  const data = useForgeData()
  const picked = usePickedRow()
  return (
    <FolderPicker
      open={store.openingFolder}
      onOpenChange={(open) => store.setOpeningFolder(open)}
      current={picked?.root ?? ''}
      any={ONE}
      onPick={(path) => void openHere(store, data, path)}
    />
  )
}
