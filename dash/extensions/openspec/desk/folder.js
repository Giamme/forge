// folder.js: the project's openspec/ folder through the app: what lies in it, and the text of each file, which is read once
// for each time that somebody wrote it.
import { COMMENTS } from '../read/comments.js'

export const FOLDER = 'openspec'
const AT_ONCE = 6 // calls: the app takes eight of an extension's
const MANY = 40 // files: from so many on, somebody is asked who has them in one go
const TEXT = /\.(?:md|ya?ml|json)$/i
const SPEC = /^specs\/(.+)\/spec\.md$/
const OPEN = /^changes\/([^/]+)(?:\/(.+))?$/
const PAST = /^changes\/archive\/([^/]+)(?:\/(.+))?$/

// each does something with each of a list, a few at a time.
export async function each(list, does, most = AT_ONCE) {
  const left = [...list]
  const next = async () => {
    while (left.length) await does(left.shift())
  }
  await Promise.all(Array.from({ length: Math.min(most, left.length) }, next))
}

export class Folder {
  constructor(forge) {
    this.forge = forge
    this.texts = new Map() // path -> {stamp, text, trouble}
  }

  list = (path, deep) => this.forge.files.list({ folder: FOLDER, ...(path && { path }), deep })

  // under lists all that lies under a path. A listing has 2,000 entries at most: one that has more is made folder by
  // folder, and of the archive it has the names of its changes then, and no more.
  async under(path) {
    const { entries, truncated } = await this.list(path, true)
    if (!truncated) return { entries, whole: true }
    const top = (await this.list(path, false)).entries
    const all = [...top]
    await each(top.filter(({ dir }) => dir), async ({ path: one }) => all.push(...(await this.list(one, one !== 'changes/archive')).entries))
    return { entries: all, whole: false }
  }

  // look has what is there now: {missing}, or
  //   {config, specs: Map(id -> path), open: Map(name -> {files: Map(path in it -> path), at, said}), past: Map(folder -> {files, at}), whole}
  // whole says that past has the files of each, and not only its name. at is when somebody wrote in it last, and said the
  // path of its comments, which are no part of what it says.
  async look() {
    const { entries: top, missing } = await this.list('', false)
    if (missing) return { missing: true }
    const has = (name) => top.some(({ path, dir }) => dir && path === name)
    const [changes, specs, schemas] = await Promise.all(['changes', 'specs', 'schemas'].map((name) => (has(name) ? this.under(name) : { entries: [], whole: true })))
    const files = [...top, ...changes.entries, ...specs.entries, ...schemas.entries].filter(({ dir }) => !dir)
    this.stamps = new Map(files.map(({ path, modified, size }) => [path, `${modified} ${size}`]))
    for (const path of this.texts.keys()) if (!this.stamps.has(path)) this.texts.delete(path)
    const [open, past] = [new Map(), new Map()]
    for (const { path, dir, modified } of changes.entries) {
      const [, old, inOld] = PAST.exec(path) ?? []
      const [, name, inside] = old ? [] : (OPEN.exec(path) ?? [])
      const [all, key, rest] = old ? [past, old, inOld] : [open, name, inside]
      if (!key || (key === 'archive' && !old) || (!rest && !dir)) continue
      if (!all.has(key)) all.set(key, { files: new Map(), at: 0, said: null })
      if (!rest || dir) continue
      const one = all.get(key)
      if (rest === COMMENTS) {
        one.said = path
        continue
      }
      one.files.set(rest, path)
      one.at = Math.max(one.at, modified)
    }
    return {
      missing: false,
      config: files.find(({ path }) => /^config\.ya?ml$/.test(path))?.path ?? null,
      schemas: schemas.entries.filter(({ path }) => /^schemas\/[^/]+\/schema\.ya?ml$/.test(path)).map(({ path }) => path),
      specs: new Map(files.flatMap(({ path }) => (SPEC.test(path) ? [[SPEC.exec(path)[1], path]] : []))),
      open,
      past,
      whole: changes.whole,
    }
  }

  // old has the files of a change in the archive, where look had no more than its name.
  async old(folder) {
    const from = `changes/archive/${folder}`
    const { entries } = await this.list(from, true)
    for (const { path, modified, size, dir } of entries) if (!dir) this.stamps.set(path, `${modified} ${size}`)
    return new Map(entries.filter(({ dir }) => !dir).map(({ path }) => [path.slice(from.length + 1), path]))
  }

  // read reads those of some files that are new, or that somebody wrote since. One that cannot be read says why. Where there
  // are many, inOneGo is asked first: Map(path -> text) of those that it has, for Map(path -> bytes that the file has).
  async read(paths, inOneGo = null) {
    const wanted = [...new Set(paths)].filter((path) => TEXT.test(path))
    const fresh = () => wanted.filter((path) => this.texts.get(path)?.stamp !== this.stamps.get(path))
    const all = fresh()
    if (inOneGo && all.length >= MANY) {
      const stamps = new Map(all.map((path) => [path, this.stamps.get(path)]))
      const texts = await inOneGo(new Map([...stamps].map(([path, stamp]) => [path, Number(stamp.split(' ')[1])])))
      for (const [path, text] of texts) this.texts.set(path, { stamp: stamps.get(path), text, trouble: '' })
    }
    await each(fresh(), async (path) => {
      const stamp = this.stamps.get(path)
      const { text = null, trouble = '' } = await this.forge.files.read({ folder: FOLDER, path }).then(({ text }) => (typeof text === 'string' ? { text } : { trouble: 'It is no text.' }), (error) => {
        if (error.kind === 'cancelled') throw error
        return { trouble: error.message }
      })
      this.texts.set(path, { stamp, text, trouble })
    })
  }

  text = (path) => this.texts.get(path)?.text ?? null

  // textsOf are the files of a change as changeOf takes them: Map(path in its folder -> text). unread are those that are
  // there and could not be read.
  textsOf(files) {
    const texts = new Map()
    const unread = []
    for (const [inside, path] of files) {
      if (!TEXT.test(path)) continue
      const { text, trouble } = this.texts.get(path) ?? {}
      if (typeof text === 'string') texts.set(inside, text)
      else if (trouble) unread.push({ path: inside, why: trouble })
    }
    return { texts, unread }
  }

  // stampOf says whether some files are the same as before.
  stampOf = (files) => [...files.values()].map((path) => `${path} ${this.texts.get(path)?.stamp ?? ''}`).join('\n')
}
