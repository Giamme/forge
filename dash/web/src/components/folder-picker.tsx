// FolderPicker has the person pick a folder. In the app's own window the system asks, with the dialog that every other program
// has there. In a browser, which has none that says where a folder is, the app shows a list of its own: one folder at a time
// (GET /app/folders), and one with .git in it is marked as a repository. Arrow keys move, Enter or a double click opens a folder,
// Backspace goes up. "Use" picks the folder picked in the list, or the one open when none is.
//
// Where any folder will do (a session's), "any" says what for, and a folder that is no repository is as good as one that is; its
// "one" says why the home folder is not, nor one above it.
import { useEffect, useEffectEvent, useId, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Icon } from '@/components/icons'
import { Problem } from '@/components/problem'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { askForFolder, useDesktop } from '@/lib/desktop'
import { crumbs, holds, startAt, useFolders, type FolderEntry } from '@/lib/folders'
import { repoName } from '@/lib/forge'
import { cn } from '@/lib/utils'
import { joined } from '@/lib/words'

interface AnyFolder {
  title: string
  about: string
  use?: string // the word on the key that takes it, in the system's dialog
  marks?: true // it helps to know which are repositories
  one?: string
}

interface Picker {
  open: boolean
  onOpenChange: (open: boolean) => void
  current: string
  any?: AnyFolder
  onPick: (path: string) => void
}

const REPOSITORY = "Pick the repository's folder"

export function FolderPicker(picker: Picker) {
  return useDesktop()?.folders ? <SystemPicker {...picker} /> : <OwnPicker {...picker} />
}

// SystemPicker leaves it to the system. Where that shows no dialog, the app's own list comes after all.
function SystemPicker(picker: Picker) {
  const { open, onOpenChange, current, any, onPick } = picker
  const [without, setWithout] = useState(false)
  const ask = useEffectEvent(() => askForFolder({ title: any?.title ?? REPOSITORY, about: any?.about, use: any?.use ?? 'Choose', from: startAt(current).path }))
  const take = useEffectEvent((path: string | null) => {
    if (path) onPick(path)
    onOpenChange(false)
  })
  useEffect(() => {
    if (!open || without) return
    let over = false
    ask().then(
      (path) => !over && take(path),
      () => !over && setWithout(true),
    )
    return () => {
      over = true
    }
  }, [open, without])
  return without && <OwnPicker {...picker} />
}

function OwnPicker({ open, onOpenChange, current, any, onPick }: Picker) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="h-[min(560px,100%)] w-[min(680px,100%)]">
        <Browser
          start={startAt(current)}
          any={any}
          onPick={(path) => {
            onPick(path)
            onOpenChange(false)
          }}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}

function Browser({
  start,
  any,
  onPick,
  onCancel,
}: {
  start: { path: string; selected: string | null }
  any?: AnyFolder
  onPick: (path: string) => void
  onCancel: () => void
}) {
  const [path, setPath] = useState(start.path)
  const [hidden, setHidden] = useState(false)
  const [selected, setSelected] = useState<string | null>(start.selected)
  const [typed, setTyped] = useState<string | null>(null)
  const { listing, error, loading } = useFolders(path, hidden)
  const base = useId().replace(/:/g, '')
  // A start folder that is gone (a repository moved away) opens home instead.
  if (error && !listing && path !== '') setPath('')

  const folders = listing?.folders ?? []
  const index = folders.findIndex((f) => f.path === selected)
  const picked: FolderEntry | null = index >= 0 ? folders[index] : null
  const chosen = picked?.path ?? listing?.path ?? ''
  // Of a folder inside a repository a run gets the repository.
  const top = (picked ? picked.repo : listing?.repo) ? chosen : listing?.top
  const no = any?.one && listing && chosen && holds(chosen, listing.home) ? any.one : null
  const optionId = (n: number) => `${base}-folder-${n}`

  useEffect(() => {
    if (index >= 0) document.getElementById(optionId(index))?.scrollIntoView?.({ block: 'nearest' })
    // optionId is stable for one picker
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index])

  const go = (to: string) => {
    setPath(to)
    setSelected(null)
    setTyped(null)
  }
  const move = (to: number) => {
    const next = folders[Math.max(0, Math.min(folders.length - 1, to))]
    if (next) setSelected(next.path)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    switch (event.key) {
      case 'ArrowDown':
        move(index + 1)
        break
      case 'ArrowUp':
        move(index < 0 ? 0 : index - 1)
        break
      case 'PageDown':
        move(index + 10)
        break
      case 'PageUp':
        move(index - 10)
        break
      case 'Home':
        move(0)
        break
      case 'End':
        move(folders.length - 1)
        break
      case 'Enter':
      case 'ArrowRight':
        if (!picked) return
        go(picked.path)
        break
      case 'Backspace':
      case 'ArrowLeft':
        if (!listing?.parent) return
        go(listing.parent)
        break
      default:
        return
    }
    event.preventDefault()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-2 border-b border-rule px-4 pt-3.5 pb-3">
        <DialogTitle>{any?.title ?? REPOSITORY}</DialogTitle>
        <DialogDescription>
          {any ? joined(any.about, any.marks && 'Folders marked repository hold a .git folder.') : 'Folders marked repository hold a .git folder: forge works in one of those.'}
        </DialogDescription>
        <form
          className="flex items-center gap-1.5"
          onSubmit={(event) => {
            event.preventDefault()
            if (typed?.trim()) go(typed.trim())
          }}
        >
          <Button type="button" size="sm" variant="outline" disabled={!listing?.parent} onClick={() => listing?.parent && go(listing.parent)}>
            Up
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={!listing || listing.path === listing.home} onClick={() => go('')}>
            Home
          </Button>
          <label htmlFor={`${base}-path`} className="sr-only">
            Folder
          </label>
          <Input
            id={`${base}-path`}
            code
            size="sm"
            className="min-w-0 flex-1"
            value={typed ?? listing?.path ?? ''}
            onChange={(event) => setTyped(event.target.value)}
          />
          <Button type="submit" size="sm" variant="outline" disabled={!typed?.trim() || typed.trim() === listing?.path}>
            Go
          </Button>
        </form>
        {listing && (
          <nav aria-label="Folders above" className="flex min-w-0 flex-wrap items-center gap-0.5 font-mono text-[12px]">
            {crumbs(listing.path).map((crumb, n, all) => (
              <span key={crumb.path} className="flex items-center gap-0.5">
                {n > 0 && n < all.length && <Icon name="chev-r" size={10} className="text-muted-foreground" />}
                {n === all.length - 1 ? (
                  <span aria-current="location" className="px-1 text-ink-strong">
                    {crumb.name}
                  </span>
                ) : (
                  <button type="button" onClick={() => go(crumb.path)} className="rounded-small px-1 text-ink-2 hover:bg-key-hover hover:text-ink-strong">
                    {crumb.name}
                  </button>
                )}
              </span>
            ))}
          </nav>
        )}
      </div>
      <div
        role="listbox"
        aria-label={listing ? `Folders in ${listing.path}` : 'Folders'}
        aria-busy={loading}
        tabIndex={0}
        aria-activedescendant={index >= 0 ? optionId(index) : undefined}
        onKeyDown={onKeyDown}
        className="min-h-0 flex-1 overflow-auto p-1.5 outline-offset-[-2px]"
      >
        {folders.map((folder, n) => (
          <div
            key={folder.path}
            id={optionId(n)}
            role="option"
            aria-selected={folder.path === selected}
            title={folder.path}
            onClick={() => setSelected(folder.path)}
            onDoubleClick={() => go(folder.path)}
            className={cn(
              'flex cursor-default items-center gap-2 rounded-small px-2.5 py-1 text-[13px] text-ink',
              folder.path === selected ? 'tile-on' : 'hover:bg-ink/[0.03]',
            )}
          >
            <Icon name={folder.repo ? 'branch' : 'folder'} size={13} className={folder.repo ? 'text-route' : 'text-muted-foreground'} />
            <span className="min-w-0 flex-1 truncate">{folder.name}</span>
            {folder.repo && <span className="mono-meta text-route">Repository</span>}
          </div>
        ))}
        {listing && !folders.length && <Remark className="py-2 text-[13px]">No folders in here.</Remark>}
        {listing?.more && <Remark className="py-1.5 text-[12px]">More folders than the app lists: type the path above.</Remark>}
      </div>
      <Problem small text={error} className="border-t border-rule px-4 py-2" />
      <DialogFooter>
        <Button size="sm" disabled={!chosen || !!no} onClick={() => onPick(chosen)}>
          Use this folder
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <span className={cn('min-w-0 flex-1 px-1.5 text-[12px]', !no && 'truncate', top || any ? 'text-ink-2' : 'text-muted-foreground')} title={no ? undefined : chosen}>
          {no ?? (!chosen || any || top === chosen ? chosen : `${chosen}: ${top ? `in the repository ${repoName(top)}` : 'no .git here'}`)}
        </span>
        <label className="flex items-center gap-1.5 text-[12px] text-ink-2">
          <input type="checkbox" checked={hidden} onChange={(event) => setHidden(event.target.checked)} />
          Hidden folders
        </label>
      </DialogFooter>
    </div>
  )
}

// Remark is something said in the list of folders. A list of choices holds nothing else, and a screen reader goes through
// those alone: so it is one, which cannot be picked.
function Remark({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div role="option" aria-disabled="true" aria-selected="false" className={cn('px-2.5 text-muted-foreground', className)}>
      {children}
    </div>
  )
}
