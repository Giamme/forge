// names.js: what a part is called. People and the AI may have given it a name; else it is that of its folder or file,
// with the one over it when so many are called the same that it alone says nothing.
import { baseOf, dirOf } from '../read/resolve.js'

const COMMON = /^(src|source|sources|lib|libs|app|apps|internal|pkg|packages|cmd|main|core|common|shared|utils?|helpers?|types|test|tests|api|server|client|components|public|static|assets|scripts|index|mod|init|__init__|__main__|setup|config|build|include|java|python|js|css)$/i

export function titleOf(atlas, id) {
  if (id === '') return atlas.name || 'the project'
  const said = atlas.book?.parts?.[id]?.title
  return said || atlas.once(`title ${id}`, () => shortName(atlas, id))
}

function shortName(atlas, id) {
  const part = atlas.get(id)
  if (!part) return id
  if (part.outside) return part.name
  const own = part.kind === 'file' && COMMON.test(baseOf(id).replace(/\.[^.]+$/, '')) ? baseOf(id) : baseOf(part.name)
  if (!COMMON.test(own.replace(/\.[^.]+$/, ''))) return own
  const over = dirOf(id)
  if (!over) return own
  const above = atlas.at(over)
  return above && above !== id && atlas.book?.parts?.[above]?.title ? `${atlas.book.parts[above].title}/${own}` : `${baseOf(over)}/${own}`
}

// aboutOf is what a part is for: what was written on the map, else what its package or its README says.
export function aboutOf(atlas, id) {
  const said = id === '' ? atlas.book?.about : atlas.book?.parts?.[id]?.about
  if (said) return { text: said, from: 'map' }
  const state = atlas.after ?? atlas.before
  const part = atlas.get(id)
  if (!part || part.outside || part.kind === 'file') return { text: '', from: '' }
  const folder = part.path
  return atlas.once(`about ${id}`, () => {
    let text = ''
    for (const [path, said] of state.manifests) if (said.about && dirOf(path) === folder && (said.kind !== 'readme' || !text)) text = said.about
    return { text, from: text ? 'files' : '' }
  })
}

// packOf is the package a folder is, by the name its manifest gives; '' for none.
export function packOf(atlas, id) {
  return atlas.once(`pack ${id}`, () => {
    const part = atlas.get(id)
    if (part?.kind !== 'folder') return ''
    for (const [path, said] of (atlas.after ?? atlas.before).manifests) {
      const name = said.name || (said.kind === 'go' && said.module)
      if (name && dirOf(path) === part.path) return name
    }
    return ''
  })
}
