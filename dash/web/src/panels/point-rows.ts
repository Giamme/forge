// What the list behind "@" has for what is written (use-point-at.tsx): the places of the project, those of other projects, and
// what extensions have to pick from.
import type { IconName } from '@/components/icons'
import type { Piece } from '@/lib/extension-pieces'
import { wholePath, type FolderListing } from '@/lib/folders'
import { repoName } from '@/lib/forge'
import type { Named } from '@/lib/mentions'
import type { Place } from '@/lib/places'
import { titleOf, type Shown } from '@/workbench/use-pieces'

export interface PointRow {
  id: string
  group: string
  icon: IconName
  name: string
  about?: string
  title?: string
  put?: string // what is written for it
  inside?: boolean // one can look inside
  piece?: Piece // the extension's, which opens its panel
}

const FEW = 8 // places of a project while there are other things to pick from, without a word of what is looked for
const SOME = 12 // and with one

const has = (text: string, find: string) => {
  const low = text.toLowerCase()
  return find.toLowerCase().split(/\s+/).every((word) => low.includes(word))
}

const projectRow = (group: string) => ({ name, root }: Named): PointRow => {
  const whole = wholePath(name)
  return { id: root, group, icon: 'folder', name: whole ? repoName(root) : name, about: whole ? root : undefined, title: root, put: `${name}/`, inside: true }
}

// before is how the paths of one repository begin in a message about several.
const before = (name: string) => (name ? `${name}/` : '')

interface Asked {
  find: string // what was written after the sign
  looked: string // the part of it that is a path in the project
  inside?: Named // the project that it begins with the name of
  called: readonly Named[] // the repositories that the message is about, where they are several
  others: readonly Named[]
  roots: readonly Named[] // where places were looked for, and what was found in each
  places: readonly (readonly Place[])[]
  late: boolean // those are for the letters before
  providers: readonly Shown[]
}

export function pointRows({ find, looked, inside, called, others, roots, places, late, providers }: Asked): PointRow[] {
  const dir = looked.slice(0, looked.lastIndexOf('/') + 1)
  const further = inside
    ? []
    : [
        ...others.filter(({ name }) => has(name, find)).map(projectRow('Other projects')),
        ...providers
          .filter((shown) => !shown.state.disabled && has(`${titleOf(shown)} ${shown.piece.extensionName}`, find))
          .map((shown): PointRow => ({ id: shown.piece.id, group: 'From an extension', icon: shown.piece.icon ?? 'puzzle', name: titleOf(shown), about: shown.piece.extensionName, piece: shown.piece })),
      ]
  const most = further.length ? (find ? SOME : FEW) : Infinity
  const found = roots.flatMap(({ name, root }, n) =>
    (places[n] ?? [])
      .filter(({ path }) => !late || has(path, looked))
      .slice(0, most)
      .map(({ path, folder }): PointRow => {
        const cut = path.lastIndexOf('/') + 1
        const end = folder ? '/' : ''
        return {
          id: `${root}\n${path}`,
          group: `In ${name || repoName(root)}`,
          icon: folder ? 'folder' : 'kit:file',
          name: `${path.slice(cut)}${end}`,
          about: cut && path.slice(0, cut) !== dir ? path.slice(0, cut - 1) : undefined,
          put: `${before(name)}${path}${end}`,
          inside: folder,
        }
      }),
  )
  return [
    ...(find ? [] : called.map(projectRow('In this chat'))),
    // A folder that is written out is one to point at, before what is in it.
    ...(find.endsWith('/') ? [{ id: 'this', group: `In ${inside?.name ?? repoName(roots[0]?.root ?? '')}`, icon: 'folder' as const, name: find, about: 'all of it', put: find }] : []),
    ...found,
    ...further,
  ]
}

// foldersLike are the folders of this computer for a whole path that is being written.
export function foldersLike(find: string, listing: FolderListing | null): PointRow[] {
  const cut = Math.max(find.lastIndexOf('/'), find.lastIndexOf('\\')) + 1
  const start = find.slice(cut).toLowerCase()
  const group = 'On this computer'
  return [
    ...(cut === find.length && listing ? [{ id: 'this', group, icon: 'folder' as const, name: find, about: 'all of it', put: find }] : []),
    ...(listing?.folders ?? [])
      .filter(({ name }) => name.toLowerCase().startsWith(start))
      .map(({ name, path }): PointRow => ({ id: path, group, icon: 'folder', name: `${name}/`, title: path, put: `${path}${path.includes('\\') ? '\\' : '/'}`, inside: true })),
  ]
}

// isWritten says that a file's whole path stands there already: that needs no list, and Enter sends it.
export const isWritten = (find: string, roots: readonly Named[], places: readonly (readonly Place[])[]): boolean =>
  !!find && roots.some(({ name }, n) => places[n]?.some(({ path, folder }) => !folder && before(name) + path === find))
