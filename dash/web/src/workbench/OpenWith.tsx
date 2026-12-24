// Keys that open a file on the page of an extension that is for its kind, in a toolbar of the app that is about
// that file (lib/extension-openers.ts).
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { openersOf } from '@/lib/extension-openers'
import { useExtensions } from '@/lib/extensions'
import { useCommands } from './context'
import { openFileWith, type FileContext } from './press-piece'

const MOST = 2

export function OpenWith(about: FileContext) {
  const list = useExtensions()?.extensions ?? []
  const store = useCommands()
  return openersOf(list, about.file)
    .slice(0, MOST)
    .map((opener) => (
      <Tip key={opener.extension} label={`Open in ${opener.title}`}>
        <Button variant="ghost" size="icon-sm" aria-label={`Open in ${opener.title}`} onClick={() => void openFileWith(store, opener, about)}>
          <Icon name={opener.icon} size={15} />
        </Button>
      </Tip>
    ))
}
