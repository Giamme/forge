// The files extensions keep for themselves on this computer (the capability own-files; internal/extensions
// ownfiles.go): what each made or fetched and no project has. How much they take, and deleting them.
import { useEffect, useState } from 'react'
import { api } from './api'
import { useTopic } from './live'

export interface OwnFiles {
  id: string // what removeOwnFiles knows them by
  extension?: string // its key; none once the extension was removed
  name?: string
  project?: string // the root of the project whose own extension it is
  files: number
  bytes: number
}

export interface OwnFilesList {
  own: OwnFiles[]
  read_only: boolean
}

// removeOwnFiles deletes everything that one extension keeps for itself: the one with this id in the list.
export function removeOwnFiles(id: string): Promise<OwnFilesList> {
  return api.post<OwnFilesList>('/app/extensions/own-files', { id })
}

// useOwnFiles is what each extension keeps, the largest first: read once, and again when an extension writes there or
// a set of them was deleted. Undefined until the first answer.
export function useOwnFiles(): [OwnFilesList | undefined, (list: OwnFilesList) => void] {
  const [list, setList] = useState<OwnFilesList>()
  const told = useTopic<{ folder?: string }>('extension-files')
  const change = told?.folder === '~own' ? told : undefined
  useEffect(() => {
    let live = true
    api.get<OwnFilesList>('/app/extensions/own-files').then(
      (now) => live && setList(now),
      () => {},
    )
    return () => {
      live = false
    }
  }, [change])
  return [list, setList]
}
