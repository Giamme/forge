import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { vi } from 'vitest'

// serveFiles answers what a built-in extension fetches of its own files, from the disk.
export const serveFiles = () => vi.stubGlobal('fetch', vi.fn(async (url) => new Response(readFileSync(fileURLToPath(url)))))

// kindOf is the kind of a file across the project, as the app tells it (kinds.go).
const TOKENS = /\.tokens$|\.(tokens|resolver)\.json$|(^|\/)((tokens|theme)\.json|tailwind\.config\.[cm]?[jt]s)$/i
const kindOf = (name) => (TOKENS.test(name) ? 'tokens' : name.toLowerCase().split('.').at(-1))

// addressed is a path as an address says it, which is how the app gives a file's href.
const addressed = (path) => path.split('/').map(encodeURIComponent).join('/')

const LARGEST = 2 << 20 // bytes that files.read reads at the most (FileMax in files.go)

// A project's folder and an extension's store in memory, answering as the bridge does (lib/bridge-api.ts), for
// the tests of the built-in extensions' own modules. With rooted, a declared folder is where it is in the project: the
// file a.md of the folder notes is notes/a.md among all files; without it, the folder's paths are the only ones there are.
// now is the time that a file which is written gets: 1001, 1002 and so on, unless a test has it otherwise. A test reads
// the very bytes that were put; with base64 they come as the app hands them over. most is how many files a listing has.
export function fakeBridge(files = {}, { rooted = false, now = null, base64 = false, most = 2000 } = {}) {
  const disk = new Map() // path -> {text | data, modified}
  const store = new Map()
  const trash = new Map()
  const log = []
  const told = [] // what was said on the bus
  const opened = [] // what was asked to be opened
  const listeners = new Map() // of what the app says: an event -> Set
  let clock = 1000
  const gone = (path) => Object.assign(new Error(`there is no ${path} in the folder`), { kind: 'unavailable' })
  const put = (path, content) => disk.set(path, { ...(typeof content === 'string' ? { text: content } : { data: content }), modified: now ? now() : ++clock })
  for (const [path, content] of Object.entries(files)) put(path, content)
  const size = ({ text, data }) => text?.length ?? data.byteLength ?? data.length
  const root = (folder) => (rooted && folder !== '.' ? `${folder}/` : '')
  // What a file or a value says is its version here; '' where there is none.
  const versionOf = (said) => (said === undefined ? '' : `=${said}`)
  const refuse = (what, there, version) => {
    if (version !== undefined && version !== versionOf(there)) throw Object.assign(new Error(`somebody else changed ${what} meanwhile: read it again`), { kind: 'changed' })
  }
  // kept is a call of the store. As in the app, a project has none while none is picked or its folder is gone.
  const kept = (does) => async (place) => {
    if (place.scope === 'project') {
      const project = await bridge.project.get()
      if (!project || project.missing) throw Object.assign(new Error('no project is picked, so there is no project store'), { kind: 'invalid' })
    }
    return does(place)
  }
  // updating is what the kit's update does with a read and a write of this bridge.
  const updating = (read, write) => async (place, change) => {
    for (;;) {
      const [there, version] = await read(place)
      const next = await change(there)
      if (next === undefined || (next === there && typeof next === 'string')) return there
      try {
        await write(place, next, version)
        return next
      } catch (error) {
        if (error.kind !== 'changed') throw error
      }
    }
  }
  const bridge = {
    files: {
      list: async ({ folder, path = '', deep = false, kinds, after = '' }) => {
        const under = path ? `${path}/` : ''
        const entries = new Map()
        for (const [whole, file] of disk) {
          if (!whole.startsWith(root(folder) + under)) continue
          const name = whole.slice(root(folder).length)
          // Across the project a listing has files only, wherever they are.
          if (folder === '.') {
            if (name > after && !/(^|\/)\./.test(name) && (!kinds || kinds.includes(kindOf(name)))) entries.set(name, { path: name, dir: false, size: size(file), modified: file.modified, href: addressed(name) })
            continue
          }
          const parts = name.slice(under.length).split('/')
          for (let i = 1; i < parts.length; i++) {
            const dir = under + parts.slice(0, i).join('/')
            if (i === 1 || deep) entries.set(dir, { path: dir, dir: true, modified: 1 })
          }
          if (parts.length === 1 || deep) entries.set(name, { path: name, dir: false, size: size(file), modified: file.modified, href: addressed(whole) })
        }
        const all = [...entries.values()].sort((a, b) => (a.path < b.path ? -1 : 1))
        return { entries: all.slice(0, most), truncated: all.length > most }
      },
      read: async ({ folder, path }) => {
        log.push(`read ${path}`)
        const file = disk.get(root(folder) + path)
        if (!file) throw gone(path)
        if (size(file) > LARGEST) throw Object.assign(new Error(`${path} is ${size(file) >> 10} KB: files.read reads 2 MB at most`), { kind: 'too_large' })
        return { path, ...file, version: versionOf(file.text ?? file.data), ...(base64 && file.data && { data: Buffer.from(file.data).toString('base64') }) }
      },
      write: async ({ folder, path, text, data, version }) => {
        const there = disk.get(root(folder) + path)
        refuse(path, there?.text ?? there?.data, version)
        log.push(`write ${path}`)
        put(root(folder) + path, text ?? data)
        return { path, version: versionOf(text ?? data) }
      },
      update: updating(
        async (place) => {
          if (!disk.has(root(place.folder) + place.path)) return [undefined, '']
          const { text, version } = await bridge.files.read(place)
          return [text, version]
        },
        (place, text, version) => bridge.files.write({ ...place, text, version }),
      ),
      put: async ({ folder, path, data }) => {
        log.push(`put ${path}`)
        put(root(folder) + path, data)
        return { path }
      },
      move: async ({ folder, path, to }) => {
        log.push(`move ${path} ${to}`)
        const [from, there] = [root(folder) + path, root(folder) + to]
        const goes = [...disk].filter(([name]) => name === from || name.startsWith(`${from}/`))
        if (goes.length === 0) throw gone(path)
        if ([...disk.keys()].some((name) => name === there || name.startsWith(`${there}/`))) throw Object.assign(new Error(`${to} is there already`), { kind: 'invalid' })
        for (const [name, file] of goes) {
          disk.delete(name)
          disk.set(there + name.slice(from.length), file)
        }
        return { path: to }
      },
      // A folder goes, comes back and gets another name with all that is in it, unless it is to be gone for good.
      remove: async ({ folder, path, gone: forever = false }) => {
        log.push(`remove ${path}`)
        const whole = root(folder) + path
        const went = [...disk].filter(([name]) => name === whole || name.startsWith(`${whole}/`))
        if (went.length === 0) throw gone(path)
        for (const [one] of went) disk.delete(one)
        if (forever) return {}
        const name = `t${++clock}`
        trash.set(name, went)
        return { trash: name }
      },
      restore: async ({ folder, path, trash: name }) => {
        log.push(`restore ${path}`)
        if (!trash.has(name)) throw Object.assign(new Error('it is no longer in the trash'), { kind: 'unavailable' })
        for (const [one, file] of trash.get(name)) disk.set(one, file)
        trash.delete(name)
        const file = disk.get(root(folder) + path)
        return { path, size: file ? size(file) : 0, modified: file?.modified ?? 0 }
      },
    },
    store: {
      get: kept(({ key, scope = 'global' }) => {
        const value = store.get(`${scope} ${key}`)
        return value === undefined ? { found: false, version: '' } : { found: true, value: JSON.parse(value), version: versionOf(value) }
      }),
      set: kept(({ key, scope = 'global', value, version }) => {
        refuse(key, store.get(`${scope} ${key}`), version)
        store.set(`${scope} ${key}`, JSON.stringify(value))
        return { version: versionOf(JSON.stringify(value)) }
      }),
      update: updating(
        async (place) => {
          const { value, version } = await bridge.store.get(place)
          return [value, version]
        },
        (place, value, version) => bridge.store.set({ ...place, value, version }),
      ),
      remove: kept(({ key, scope = 'global' }) => void store.delete(`${scope} ${key}`)),
      keys: kept(({ scope = 'global', prefix = '' }) => ({ keys: [...store.keys()].filter((k) => k.startsWith(`${scope} ${prefix}`)).map((k) => k.slice(scope.length + 1)) })),
    },
    project: { get: async () => ({ id: 'shop', name: 'Shop', root: '/home/ada/shop' }) },
    bus: { send: async (message) => void told.push(message) },
    ui: { open: async (what) => (opened.push(what), { offered: true }), openers: async () => ({ openers: [] }) },
    // There is one project. A test may have made this bridge another one.
    for() {
      return this
    },
    on: (event, listener) => {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event).add(listener)
      return () => listeners.get(event).delete(listener)
    },
  }
  // emit has the app say something to the page.
  const emit = (event, data) => Promise.all([...(listeners.get(event) ?? [])].map((listener) => listener(data)))
  // text is a file's words, also one that was put as bytes.
  const text = (path) => {
    const file = disk.get(path)
    return file ? (file.text ?? new TextDecoder().decode(file.data)) : null
  }
  // served is what a frame gets for a file at its address, however large it is.
  const served = (path) => {
    const file = disk.get(path)
    if (!file) throw gone(path)
    return file.text ?? file.data
  }
  return { bridge, put, emit, log, trash, told, opened, text, served, has: (path) => disk.has(path), paths: () => [...disk.keys()].sort() }
}
