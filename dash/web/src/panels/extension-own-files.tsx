// The files an extension keeps for itself on this computer (the capability own-files): how many and how much, on its
// page under Manage and, for all of them, in Storage. They are what the user made with it, so deleting them asks
// first: nothing brings them back.
import { useState } from 'react'
import { Problem } from '@/components/problem'
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { sizeText } from '@/lib/extension-models'
import { removeOwnFiles, useOwnFiles, type OwnFiles, type OwnFilesList } from '@/lib/extension-own-files'
import { manageAddress, useExtensions, type Extension } from '@/lib/extensions'
import { repoName } from '@/lib/forge'
import { Section } from './extension-parts'
import { AddressLink } from './home-parts'
import { SettingsGroup } from './setting-parts'
import { message } from './use-extension'

const nameOf = (own: OwnFiles) => own.name ?? own.id
const count = (files: number) => `${files.toLocaleString('en')} ${files === 1 ? 'file' : 'files'}`

export function ExtensionOwnFiles({ extension: e, off }: { extension: Extension; off?: string }) {
  const [list, setList] = useOwnFiles()
  const own = list?.own.find((one) => one.extension === e.key)
  if (!list || !(own || e.manifest?.capabilities?.includes('own-files'))) return null
  return (
    <Section title="Its own files" slot="extension-own-files" about="What it made or fetched and none of your projects has. It keeps them on this computer.">
      <p className="m-0 flex flex-wrap items-center gap-x-4 gap-y-2 text-body text-ink-2">
        {own ? (
          <>
            <span>
              <span className="text-ink-strong tabular-nums">{sizeText(own.bytes)}</span> in {count(own.files)}.
            </span>
            <DeleteThem own={own} off={off} onDeleted={setList} />
          </>
        ) : (
          'None so far.'
        )}
      </p>
    </Section>
  )
}

// KeptOwnFiles is what every extension keeps for itself, for Storage: those that were removed too, since nothing else
// shows what they left.
export function KeptOwnFiles() {
  const [list, setList] = useOwnFiles()
  const extensions = useExtensions()?.extensions ?? []
  if (!list?.own.length) return null
  return (
    <SettingsGroup id="disk-own-files" title="Files that extensions keep" about="What you made with them and none of your projects has. They stay when the extension is removed.">
      {list.own.map((own) => {
        const from = extensions.find((e) => e.key === own.extension)
        return (
          <div key={own.id} className="flex min-h-10 items-center gap-3 border-b border-rule px-4 py-1.5 last:border-b-0">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[13px] text-ink-strong">{from ? <AddressLink href={manageAddress(from, extensions)}>{from.name}</AddressLink> : nameOf(own)}</span>
              <span className="truncate text-[12px] text-muted-foreground">
                {count(own.files)}
                {own.project && ` · of the project ${repoName(own.project)}`}
                {!own.extension && ' · the extension was removed'}
              </span>
            </span>
            <span className="flex-none text-right text-[13px] tabular-nums text-ink-strong">{sizeText(own.bytes)}</span>
            <DeleteThem own={own} off={list.read_only ? 'The app is read-only.' : undefined} onDeleted={setList} />
          </div>
        )
      })}
    </SettingsGroup>
  )
}

function DeleteThem({ own, off, onDeleted }: { own: OwnFiles; off?: string; onDeleted: (list: OwnFilesList) => void }) {
  const [asking, setAsking] = useState(false)
  const [failure, setFailure] = useState('')
  const remove = async () => {
    setAsking(false)
    setFailure('')
    try {
      onDeleted(await removeOwnFiles(own.id))
    } catch (error) {
      setFailure(message(error))
    }
  }
  return (
    <>
      <Button size="sm" variant="ghost" disabled={!!off} title={off} aria-label={`Delete the files of ${nameOf(own)}`} onClick={() => setAsking(true)}>
        Delete…
      </Button>
      <Problem text={failure} />
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent className="w-[min(460px,calc(100vw-32px))]">
          <AlertDialogBody>
            <AlertDialogTitle>Delete the files that {nameOf(own)} keeps?</AlertDialogTitle>
            <AlertDialogDescription>
              {count(own.files)}, {sizeText(own.bytes)}: what you made with it and put into no project. What is in your projects stays. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogBody>
          <AlertDialogFooter>
            <Button variant="destructive" onClick={() => void remove()}>
              Delete them
            </Button>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
