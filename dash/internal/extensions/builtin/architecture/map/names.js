// names.js: what a part is called. People and the AI may have given it a name; else it is that of its folder or file.
import { spelled } from '../read/hidden.js'
import { baseOf, dirOf } from '../read/resolve.js'
import { fileOf } from './things.js'

// many says how many there are of something: '1 file', '1,240 files'.
export const many = (count, one, more = `${one}s`) => `${count.toLocaleString('en')} ${count === 1 ? one : more}`

// KINDS says of a link, or of a road, by what one uses the other where no plain import does (atlas.js RANK).
export const KINDS = { type: 'types only', const: 'values only', name: 'by name in a text', call: 'over its addresses', sent: 'by messages', said: 'written on the map', late: 'loaded when needed' }

// listOf says parts in a sentence, the first few of them: [{part}, ', ', {part}, ' and ', {part}].
export const listOf = (parts) => parts.slice(0, 4).flatMap((part, i) => [...(i ? [i === Math.min(parts.length, 4) - 1 && parts.length <= 4 ? ' and ' : ', '] : []), { part }]).concat(parts.length > 4 ? [` and ${parts.length - 4} more`] : [])

// So many are called this that it says nothing without the folder over it.
const COMMON = /^(src|source|sources|lib|libs|app|apps|internal|pkg|packages|cmd|main|core|common|shared|utils?|helpers?|types|test|tests|api|server|client|components|public|static|assets|scripts|index|mod|init|__init__|__main__|setup|config|build|include|java|python|js|css)$/i
const isCommon = (path) => COMMON.test(baseOf(path).replace(/\.[^.]+$/, ''))
// namesakes is how many files, and how many folders, have each name.
const namesakes = (atlas) =>
  atlas.once('namesakes', () => {
    const out = new Map()
    for (const part of atlas.parts.values()) if (part.path && !part.outside) out.set(`${part.kind} ${nameOf(part)}`, (out.get(`${part.kind} ${nameOf(part)}`) ?? 0) + 1)
    return out
  })

// named keeps a name once it was made. A letter in it that does not show, or turns the others around, stands there by its
// number: a file can't look like another one.
const named = (atlas, key, make) => atlas.once(key, () => spelled(make()))

// titleOf is a part's name in a sentence or a list, where nothing else says which folder it is in.
export function titleOf(atlas, id) {
  if (id === '') return atlas.name || 'the project'
  if (atlas.get(id)?.group) return atlas.get(id).name
  return atlas.said(id).title || plainTitle(atlas, id)
}
// plainTitle is that name while nobody gave it one.
function plainTitle(atlas, id) {
  return named(atlas, `title ${id}`, () => {
    const part = atlas.get(id)
    if (!part) return id
    if (part.outside) return part.name
    if (part.kind === 'thing') return thingTitle(part)
    const name = nameOf(part)
    return part.over && (isCommon(name) || namesakes(atlas).get(`${part.kind} ${name}`) > 1) ? `${labelOf(atlas, part.over)}/${name}` : name
  })
}

// labelOf is what stands on its card, inside its folder: that needs not be said again there.
export function labelOf(atlas, id) {
  if (id === '') return titleOf(atlas, id)
  // Those that stand together in a crowded folder have a name of their own (crowds.js).
  if (atlas.get(id)?.group) return atlas.get(id).name
  // By its layers a folder may show without those of its parts that have one (layered.js).
  if (atlas.get(id)?.rest) return `${labelOf(atlas.base, id)} (rest)`
  return atlas.said(id).title || plainLabel(atlas, id)
}
// plainLabel is that name while nobody gave it one.
export function plainLabel(atlas, id) {
  return named(atlas, `label ${id}`, () => {
    const part = atlas.get(id)
    if (!part) return id
    if (part.outside) return part.name
    if (part.kind === 'thing') return thingLabel(part)
    const name = nameOf(part)
    // Two in one folder may be called the same: one of them is in its src.
    const twin = atlas.get(part.over).parts.some((other) => other !== id && !atlas.get(other).outside && nameOf(atlas.get(other)) === name)
    // One that stands among its layer says where it is from (layered.js).
    return part.from ? `${labelOf(atlas.base, part.from)}/${name}` : twin ? part.name : name
  })
}

// briefly are shorter ways to say that name on a card with no room for it, the best first: of a file without its ending,
// and without what most names beside it begin with, as in forge-design, forge-review and forge-voice.
export function briefly(atlas, id) {
  const part = atlas.get(id)
  if (part.group) return [part.short]
  if (part.outside || part.kind === 'thing' || atlas.said(id).title) return []
  return atlas.once(`brief ${id}`, () => {
    const label = plainLabel(atlas, id)
    const stem = part.kind === 'file' ? label.replace(/(.)\.[^.]+$/, '$1') : label
    const [start, first] = STARTS.exec(stem) ?? []
    return [...new Set([stem, first && first === sharedStart(atlas, part.over) ? `…${stem.slice(start.length)}` : stem])].filter((name) => name !== label)
  })
}
// sharedStart is the word most names in a folder begin with, up to a hyphen, a dot or a low line; '' where they do not.
const STARTS = /^([^-_.]+)[-_.](?=.)/
const sharedStart = (atlas, over) =>
  atlas.once(`shared ${over}`, () => {
    const starts = new Map()
    const { parts } = atlas.get(over)
    for (const id of parts) {
      const first = atlas.get(id).group ? null : STARTS.exec(plainLabel(atlas, id))?.[1]
      if (first) starts.set(first, (starts.get(first) ?? 0) + 1)
    }
    const [first, count] = [...starts].sort((a, b) => b[1] - a[1])[0] ?? ['', 0]
    return count >= 3 && count >= parts.length / 2 ? first : ''
  })

// thingLabel is the name of what is in a file, on its card: of small values that stand together the first two.
// thingTitle says its class with it, as one does in a sentence: OrderStore.save.
export function thingLabel({ name, thing }) {
  const names = thing.names ?? [name]
  return names.length > 1 ? `${names.slice(0, 2).join(', ')}${names.length > 2 ? ` and ${names.length - 2} more` : ''}` : name.replace(/^['"](.*)['"]$/, '$1')
}
const thingTitle = (part) => {
  const { of, kind } = part.thing
  return of && kind !== 'start' && kind !== 'test' && kind !== 'markup' ? `${of.split('.').pop()}.${thingLabel(part)}` : thingLabel(part)
}

// nameOfThing is that of one that is not on the map, by what the reader says of it (read/inside.js).
export const nameOfThing = (thing) => thingTitle({ name: thing.name, thing })

// nameOfRef is the name of what a path stands for, null when that is not there. Of 'src/store.ts#Store.save' it is that of
// the function, also while the file is not open.
export function nameOfRef(atlas, path) {
  const id = path ? atlas.at(path) : null
  if (id === null) return null
  const file = fileOf(path)
  if (file === path || atlas.things.has(id)) return titleOf(atlas, id)
  return atlas.opens(id) ? null : path.slice(file.length + 1).replace(/~\d+$/, '')
}

// refOf names a part to an AI: by its path, and what is in a file by the line where it begins. Of a group it is those in
// it, as only the map knows that they stand together.
export function refOf(atlas, id) {
  const part = atlas.get(id)
  if (part?.group) return part.first.length > 6 ? `${part.first.slice(0, 5).map((one) => refOf(atlas, one)).join(', ')} and ${part.first.length - 5} more in \`${part.path || '.'}\` that stand together` : part.first.map((one) => refOf(atlas, one)).join(', ')
  return part?.kind === 'thing' ? `\`${titleOf(atlas, id)}\` in \`${part.path}:${part.thing.line}\`` : `\`${id}\``
}

// isCalled says whether a part goes by a name, whoever gave it.
export const isCalled = (atlas, id, name) => [titleOf, plainTitle, plainLabel].some((of) => of(atlas, id).toLowerCase() === name.toLowerCase())

// nameOf is the name of its folder or file alone. Folders that were joined are called like the innermost whose name
// says something, ui/src is ui; where none does, by all that are more than a place for sources.
export function nameOf(part) {
  const ways = [...(part.through ?? []), part.path]
  if (ways.length === 1) return baseOf(part.path)
  const telling = ways.findLast((path) => !isCommon(path))
  if (telling) return baseOf(telling)
  const names = ways.map(baseOf)
  return names.filter((name) => !/^(src|sources?|main)$/i.test(name)).join('/') || names[0]
}

// papersOf is what the project's papers say of its parts, by the part: {text, path, line}. Of two the one that stands
// nearer to the part is heard.
function papersOf(atlas) {
  return atlas.once('papers', () => {
    const out = new Map()
    const deep = (path) => path.split('/').length
    const papers = [...(atlas.after ?? atlas.before).manifests].filter(([, said]) => said.parts).sort(([a, one], [b, two]) => deep(b) - deep(a) || (one.kind === 'readme' ? 0 : 1) - (two.kind === 'readme' ? 0 : 1))
    for (const [path, { parts }] of papers) {
      const folder = dirOf(path)
      const at = (name) => atlas.at(folder && name ? `${folder}/${name}` : folder || name)
      for (const [name, [line, text]] of Object.entries(parts)) {
        // A drawn tree may begin with the project's own folder.
        const id = at(name) ?? (name.includes('/') ? at(name.slice(name.indexOf('/') + 1)) : null)
        if (id && !out.has(id)) out.set(id, { text, path, line })
      }
    }
    return out
  })
}

// closed ends a sentence of others that has no end, before another one follows.
export const closed = (text) => (/[.!?:;…。！？][)"'”»]?$/.test(text.trimEnd()) ? text.trimEnd() : `${text.trimEnd()}.`)

// aboutOf is what a part is for: {text, from}, from being 'map' for what was written there, else the file that says it,
// with its line: its own package or README, or a paper that lists it.
export function aboutOf(atlas, id) {
  const said = id === '' ? atlas.book?.about : atlas.said(id).about
  if (said) return { text: said, from: 'map' }
  const part = atlas.get(id)
  if (!part || part.outside || part.group) return { text: '', from: '' }
  if (part.kind === 'thing') return { text: part.thing.about ?? '', from: part.thing.about ? part.path : '', line: part.thing.top }
  return atlas.once(`about ${id}`, () => {
    let own = null
    if (part.kind === 'folder') {
      const folders = atlas.foldersOf(id)
      for (const [path, { about, kind }] of (atlas.after ?? atlas.before).manifests) if (about && folders.includes(dirOf(path)) && (kind !== 'readme' || !own)) own = { text: about, path }
    }
    const found = own ?? papersOf(atlas).get(id)
    return found ? { text: found.text, from: found.path, line: found.line ?? 0 } : { text: '', from: '' }
  })
}

// packOf is the package a folder is, by the name its manifest gives; '' for none.
export function packOf(atlas, id) {
  return atlas.once(`pack ${id}`, () => {
    const part = atlas.get(id)
    if (part?.kind !== 'folder' || part.group) return ''
    const folders = atlas.foldersOf(id)
    for (const [path, said] of (atlas.after ?? atlas.before).manifests) {
      const name = said.name || (said.kind === 'go' && said.module)
      if (name && folders.includes(dirOf(path))) return name
    }
    return ''
  })
}
