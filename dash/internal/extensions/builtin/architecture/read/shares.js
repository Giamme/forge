// shares.js: a project with more files than are read at once is read in part, and every folder has its share of that:
// small ones are read whole, and of the large ones as many files as of each other. Which files those are is told by their
// names alone: so two states of a project have the same ones, and what differs between them is what was changed.
import { isTest } from './languages.js'
import { isManifest } from './manifests.js'
import { baseOf, dirOf } from './resolve.js'

// What stands for a folder, by its name, comes before the rest of it.
const FIRST = /^(index|main|mod|lib|app|__init__|__main__|page|route|server)\.\w+$/i

// sharesOf says how much is read of the files right in each folder: {code, tests}, each Map(folder -> 0 to 1). Tests take
// what the rest leaves. null when there is no need to choose: no more than `most` files.
export function sharesOf(paths, most) {
  if (paths.length <= most) return null
  const [tests, code] = [paths.filter(isTest), paths.filter((path) => !isTest(path))]
  return { code: sharedOut(code, most), tests: sharedOut(tests, Math.max(0, most - code.length)) }
}

// isShared tells whether a file is among those of its folder. A folder that was not there when the shares were made has
// that of the one it is in.
export function isShared(path, shares) {
  if (!shares) return true
  const all = shares[isTest(path) ? 'tests' : 'code']
  let folder = dirOf(path)
  while (folder && !all.has(folder)) folder = dirOf(folder)
  const share = all.get(folder) ?? 1
  return share >= 1 || (share > 0 && (isManifest(path) || FIRST.test(baseOf(path)) || lot(path) < share))
}

// sharedOut gives each folder its room, from the top down: what is in one shares it evenly, and what a small one does not
// need goes to the others.
function sharedOut(paths, room) {
  const folders = new Map([['', { own: 0, all: 0, inner: new Set() }]])
  const at = (folder) => {
    if (!folders.has(folder)) {
      folders.set(folder, { own: 0, all: 0, inner: new Set() })
      at(dirOf(folder)).inner.add(folder)
    }
    return folders.get(folder)
  }
  for (const path of paths) at(dirOf(path)).own++
  const count = (folder) => {
    const one = folders.get(folder)
    return (one.all = [...one.inner].reduce((sum, inner) => sum + count(inner), one.own))
  }
  count('')
  const out = new Map()
  const give = (folder, own) => {
    const { own: files, all, inner } = folders.get(folder)
    const level = own >= all ? Infinity : levelOf([files, ...[...inner].map((one) => folders.get(one).all)], own)
    out.set(folder, files ? Math.min(1, level / files) : 1)
    for (const one of inner) give(one, Math.min(folders.get(one).all, level))
  }
  give('', room)
  return out
}

// levelOf is how much each of some may have, so that all together have the room: who needs less has what they need.
function levelOf(sizes, room) {
  const line = sizes.filter(Boolean).sort((a, b) => a - b)
  for (const [i, size] of line.entries()) {
    const level = room / (line.length - i)
    if (size > level) return level
    room -= size
  }
  return Infinity
}

// lot is a number from 0 to 1 that a name always draws.
export function lot(name) {
  let out = 0x811c9dc5
  for (let i = 0; i < name.length; i++) out = Math.imul(out ^ name.charCodeAt(i), 0x01000193)
  out = Math.imul(out ^ (out >>> 16), 0x85ebca6b)
  out = Math.imul(out ^ (out >>> 13), 0xc2b2ae35)
  return ((out ^ (out >>> 16)) >>> 0) / 2 ** 32
}
