import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { vi } from 'vitest'

// serveFiles answers what a built-in extension fetches of its own files, from the disk.
export const serveFiles = () => vi.stubGlobal('fetch', vi.fn(async (url) => new Response(readFileSync(fileURLToPath(url)))))

// A project's folder and an extension's store in memory, answering as the bridge does (lib/bridge-api.ts), for
// the tests of the built-in extensions' own modules.
export function fakeBridge(files = {}) {
  const disk = new Map() // path -> {text | data, modified}
  const store = new Map()
  const trash = new Map()
  const log = []
  const told = [] // what was said on the bus
  const opened = [] // what was asked to be opened
  const listeners = new Map() // of what the app says: an event -> Set
  let clock = 1000
  const gone = (path) => Object.assign(new Error(`there is no ${path} in the folder`), { kind: 'unavailable' })
  const put = (path, content) => disk.set(path, { ...(typeof content === 'string' ? { text: content } : { data: content }), modified: ++clock })
  for (const [path, content] of Object.entries(files)) put(path, content)
  const size = ({ text, data }) => text?.length ?? data.byteLength
  // What a file or a value says is its version here; '' where there is none.
  const versionOf = (said) => (said === undefined ? '' : `=${said}`)
  const refuse = (what, there, version) => {
    if (version !== undefined && version !== versionOf(there)) throw Object.assign(new Error(`somebody else changed ${what} meanwhile: read it again`), { kind: 'changed' })
  }
  const bridge = {
    files: {
      list: async ({ folder, path = '', deep = false, kinds }) => {
        const under = path ? `${path}/` : ''
        const entries = new Map()
        for (const [name, file] of disk) {
          if (!name.startsWith(under)) continue
          // Across the project a listing has files only, wherever they are.
          if (folder === '.') {
            if (!kinds || kinds.some((kind) => name.toLowerCase().endsWith(`.${kind}`))) entries.set(name, { path: name, dir: false, size: size(file), modified: file.modified, href: name })
            continue
          }
          const parts = name.slice(under.length).split('/')
          for (let i = 1; i < parts.length; i++) {
            const dir = under + parts.slice(0, i).join('/')
            if (i === 1 || deep) entries.set(dir, { path: dir, dir: true, modified: 1 })
          }
          if (parts.length === 1 || deep) entries.set(name, { path: name, dir: false, size: size(file), modified: file.modified, href: name })
        }
        return { entries: [...entries.values()].sort((a, b) => (a.path < b.path ? -1 : 1)), truncated: false }
      },
      read: async ({ path }) => {
        log.push(`read ${path}`)
        if (!disk.has(path)) throw gone(path)
        const { text, data } = disk.get(path)
        return { path, ...disk.get(path), version: versionOf(text ?? data) }
      },
      write: async ({ path, text, data, version }) => {
        const there = disk.get(path)
        refuse(path, there?.text ?? there?.data, version)
        log.push(`write ${path}`)
        put(path, text ?? data)
        return { path, version: versionOf(text ?? data) }
      },
      put: async ({ path, data }) => {
        log.push(`put ${path}`)
        put(path, data)
        return { path }
      },
      move: async ({ path, to }) => {
        log.push(`move ${path} ${to}`)
        if (!disk.has(path)) throw gone(path)
        if (disk.has(to)) throw Object.assign(new Error(`${to} is there already`), { kind: 'invalid' })
        disk.set(to, disk.get(path))
        disk.delete(path)
        return { path: to }
      },
      // A folder goes and comes back with all that is in it.
      remove: async ({ path }) => {
        log.push(`remove ${path}`)
        const went = [...disk].filter(([name]) => name === path || name.startsWith(`${path}/`))
        if (went.length === 0) throw gone(path)
        const name = `t${++clock}`
        trash.set(name, went)
        for (const [one] of went) disk.delete(one)
        return { trash: name }
      },
      restore: async ({ path, trash: name }) => {
        log.push(`restore ${path}`)
        if (!trash.has(name)) throw Object.assign(new Error('it is no longer in the trash'), { kind: 'unavailable' })
        for (const [one, file] of trash.get(name)) disk.set(one, file)
        trash.delete(name)
        const file = disk.get(path)
        return { path, size: file ? size(file) : 0, modified: file?.modified ?? 0 }
      },
    },
    store: {
      get: async ({ key, scope = 'global' }) => {
        const value = store.get(`${scope} ${key}`)
        return value === undefined ? { found: false, version: '' } : { found: true, value: JSON.parse(value), version: versionOf(value) }
      },
      set: async ({ key, scope = 'global', value, version }) => {
        refuse(key, store.get(`${scope} ${key}`), version)
        store.set(`${scope} ${key}`, JSON.stringify(value))
        return { version: versionOf(JSON.stringify(value)) }
      },
      // As the kit does it.
      update: async (place, change) => {
        for (;;) {
          const { value, version } = await bridge.store.get(place)
          const next = await change(value)
          if (next === undefined) return value
          try {
            await bridge.store.set({ ...place, value: next, version })
            return next
          } catch (error) {
            if (error.kind !== 'changed') throw error
          }
        }
      },
      remove: async ({ key, scope = 'global' }) => void store.delete(`${scope} ${key}`),
      keys: async ({ scope = 'global', prefix = '' }) => ({ keys: [...store.keys()].filter((k) => k.startsWith(`${scope} ${prefix}`)).map((k) => k.slice(scope.length + 1)) }),
    },
    project: { get: async () => ({ id: 'shop', name: 'Shop', root: '/home/ada/shop' }) },
    bus: { send: async (message) => void told.push(message) },
    ui: { open: async (what) => (opened.push(what), { offered: true }), openers: async () => ({ openers: [] }) },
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
  return { bridge, put, emit, log, trash, told, opened, text, has: (path) => disk.has(path), paths: () => [...disk.keys()].sort() }
}
