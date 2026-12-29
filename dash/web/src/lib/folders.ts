// Folders on this machine, for picking a repository without typing its path (GET /app/folders): the app
// lists the folders in one folder, marks the ones that are a git repository's top, and says where up
// and home are. It names folders only, never files, and a read-only app answers too.
import { useEffect, useState } from 'react'
import { api, RequestError } from './api'
import { repoName } from './forge'

export interface FolderEntry {
  name: string
  path: string
  repo: boolean
}

export interface FolderListing {
  path: string
  parent: string // '' at a root
  home: string
  repo: boolean
  top: string // the repository the folder is in, itself or one above it; '' for none
  folders: FolderEntry[]
  more: boolean // the folder has more than the app lists
  roots: string[]
}

export function folderURL(path: string, hidden: boolean): string {
  const query = new URLSearchParams()
  if (path) query.set('path', path)
  if (hidden) query.set('hidden', '1')
  const text = query.toString()
  return text ? `/app/folders?${text}` : '/app/folders'
}

// wholePath says that a text is written like the whole path of a folder.
export const wholePath = (text: string): boolean => /^(~|[A-Za-z]:[\\/]|\/|\\\\)/.test(text)

// repoAt is the repository a typed folder is in, or what is wrong with the folder.
export async function repoAt(typed: string): Promise<{ repo: string } | { problem: string }> {
  if (!wholePath(typed)) return { problem: 'Write the whole path of the folder, as in /home/you/src/shop.' }
  try {
    const { path, top } = await api.get<FolderListing>(folderURL(typed, false))
    return top ? { repo: top } : { problem: `${repoName(path)} is not a git repository, and a run needs one. Run git init in it first.` }
  } catch (error) {
    if (!(error instanceof RequestError)) return { problem: 'The app did not answer. Try again.' }
    return { problem: error.status === 404 ? `There is no folder at ${typed}.` : `This folder cannot be used: ${error.message}.` }
  }
}

export type FolderState = { listing: FolderListing | null; error: string | null; loading: boolean }

// useFolders lists one folder ('' is the home folder). A folder the app cannot list keeps the last
// listing on screen, with the error.
export function useFolders(path: string, hidden: boolean, enabled = true): FolderState {
  const [state, setState] = useState<FolderState & { key: string }>({ key: '', listing: null, error: null, loading: false })
  const key = `${hidden ? 1 : 0}:${path}`
  useEffect(() => {
    if (!enabled) return
    let live = true
    api
      .get<FolderListing>(folderURL(path, hidden))
      .then((listing) => {
        if (live) setState({ key, listing, error: null, loading: false })
      })
      .catch((error: unknown) => {
        if (!live) return
        const text = error instanceof RequestError ? error.message : 'The app did not answer.'
        setState((old) => ({ key, listing: old.listing, error: text, loading: false }))
      })
    return () => {
      live = false
    }
  }, [key, path, hidden, enabled])
  return { listing: state.listing, error: state.error, loading: enabled && state.key !== key }
}

// crumbs are the steps from the root down to a folder, each with the path it opens: /home/you/src is
// /, home, you, src; C:\Users\you is C:\, Users, you.
export function crumbs(path: string): { name: string; path: string }[] {
  if (!path) return []
  const windows = /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\')
  const sep = windows ? '\\' : '/'
  const parts = path.split(/[\\/]+/).filter(Boolean)
  if (!windows) {
    const out = [{ name: '/', path: '/' }]
    let at = ''
    for (const part of parts) {
      at += `/${part}`
      out.push({ name: part, path: at })
    }
    return out
  }
  if (path.startsWith('\\\\')) {
    // A share: \\server\share is its root.
    const [server, share, ...rest] = parts
    let at = `\\\\${server}\\${share ?? ''}`
    const out = [{ name: at, path: at }]
    for (const part of rest) {
      at += `${sep}${part}`
      out.push({ name: part, path: at })
    }
    return out
  }
  const [drive, ...rest] = parts
  let at = `${drive}${sep}`
  const out = [{ name: at, path: at }]
  for (const part of rest) {
    at = at.endsWith(sep) ? `${at}${part}` : `${at}${sep}${part}`
    out.push({ name: part, path: at })
  }
  return out
}

// holds says whether one folder is another, or one that the other is in.
export const holds = (folder: string, inside: string): boolean => crumbs(inside).some((step) => step.path === folder)

// startAt is where the picker opens: beside the repository picked now (its folder's parent, with it
// picked in the list), else home.
export function startAt(current: string): { path: string; selected: string | null } {
  const path = current.trim()
  if (!/^([A-Za-z]:[\\/]|\/|\\\\)/.test(path)) return { path: '', selected: null }
  const steps = crumbs(path)
  if (steps.length < 2) return { path, selected: null }
  return { path: steps[steps.length - 2].path, selected: steps[steps.length - 1].path }
}
