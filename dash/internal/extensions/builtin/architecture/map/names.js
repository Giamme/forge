// names.js: what a part is called. People and the AI may have given it a name; else it is that of its folder or file.
import { baseOf, dirOf } from '../read/resolve.js'

// many says how many there are of something: '1 file', '1,240 files'.
export const many = (count, one, more = `${one}s`) => `${count.toLocaleString('en')} ${count === 1 ? one : more}`

// So many are called this that it says nothing without the folder over it.
const COMMON = /^(src|source|sources|lib|libs|app|apps|internal|pkg|packages|cmd|main|core|common|shared|utils?|helpers?|types|test|tests|api|server|client|components|public|static|assets|scripts|index|mod|init|__init__|__main__|setup|config|build|include|java|python|js|css)$/i
const isCommon = (path) => COMMON.test(baseOf(path).replace(/\.[^.]+$/, ''))

// titleOf is a part's name in a sentence or a list, where nothing else says which folder it is in.
export function titleOf(atlas, id) {
  if (id === '') return atlas.name || 'the project'
  return atlas.said(id).title || plainTitle(atlas, id)
}
// plainTitle is that name while nobody gave it one.
export function plainTitle(atlas, id) {
  return atlas.once(`title ${id}`, () => {
    const part = atlas.get(id)
    if (!part) return id
    if (part.outside) return part.name
    const name = nameOf(part)
    return isCommon(name) && part.over ? `${labelOf(atlas, part.over)}/${name}` : name
  })
}

// labelOf is what stands on its card, inside its folder: that needs not be said again there.
export function labelOf(atlas, id) {
  if (id === '') return titleOf(atlas, id)
  // By its layers a folder may show without those of its parts that have one (layered.js).
  if (atlas.get(id)?.rest) return `${labelOf(atlas.base, id)} (rest)`
  return (
    atlas.said(id).title ||
    atlas.once(`label ${id}`, () => {
      const part = atlas.get(id)
      if (!part) return id
      if (part.outside) return part.name
      const name = nameOf(part)
      // Two in one folder may be called the same: one of them is in its src.
      const twin = atlas.get(part.over).parts.some((other) => other !== id && !atlas.get(other).outside && nameOf(atlas.get(other)) === name)
      // One that stands among its layer says where it is from (layered.js).
      return part.from ? `${labelOf(atlas.base, part.from)}/${name}` : twin ? part.name : name
    })
  )
}

// nameOf is the name of its folder or file alone. Folders that were joined are called like the innermost whose name
// says something, ui/src is ui; where none does, by all that are more than a place for sources.
function nameOf(part) {
  const ways = [...(part.through ?? []), part.path]
  if (ways.length === 1) return baseOf(part.path)
  const telling = ways.findLast((path) => !isCommon(path))
  if (telling) return baseOf(telling)
  const names = ways.map(baseOf)
  return names.filter((name) => !/^(src|sources?|main)$/i.test(name)).join('/') || names[0]
}

// aboutOf is what a part is for: what was written on the map, else what its package or its README says.
export function aboutOf(atlas, id) {
  const said = id === '' ? atlas.book?.about : atlas.said(id).about
  if (said) return { text: said, from: 'map' }
  const state = atlas.after ?? atlas.before
  const part = atlas.get(id)
  if (!part || part.outside || part.kind === 'file') return { text: '', from: '' }
  const folders = atlas.foldersOf(id)
  return atlas.once(`about ${id}`, () => {
    let text = ''
    for (const [path, said] of state.manifests) if (said.about && folders.includes(dirOf(path)) && (said.kind !== 'readme' || !text)) text = said.about
    return { text, from: text ? 'files' : '' }
  })
}

// packOf is the package a folder is, by the name its manifest gives; '' for none.
export function packOf(atlas, id) {
  return atlas.once(`pack ${id}`, () => {
    const part = atlas.get(id)
    if (part?.kind !== 'folder') return ''
    const folders = atlas.foldersOf(id)
    for (const [path, said] of (atlas.after ?? atlas.before).manifests) {
      const name = said.name || (said.kind === 'go' && said.module)
      if (name && folders.includes(dirOf(path))) return name
    }
    return ''
  })
}
