// A project's folder and an extension's store in memory, answering as the bridge does (lib/bridge-api.ts), for
// the tests of the built-in extensions' own modules.
export function fakeBridge(files = {}) {
  const disk = new Map() // path -> {text | data, modified}
  const store = new Map()
  const trash = new Map()
  const log = []
  let clock = 1000
  const gone = (path) => Object.assign(new Error(`there is no ${path} in the folder`), { kind: 'unavailable' })
  const put = (path, content) => disk.set(path, { ...(typeof content === 'string' ? { text: content } : { data: content }), modified: ++clock })
  for (const [path, content] of Object.entries(files)) put(path, content)
  const size = (file) => (file.text ?? file.data).length
  const bridge = {
    files: {
      list: async ({ path = '', deep = false }) => {
        const under = path ? `${path}/` : ''
        const entries = new Map()
        for (const [name, file] of disk) {
          if (!name.startsWith(under)) continue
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
        return { path, ...disk.get(path) }
      },
      write: async ({ path, text, data }) => {
        log.push(`write ${path}`)
        put(path, text ?? data)
        return { path }
      },
      put: async ({ path, data }) => {
        log.push(`put ${path}`)
        put(path, data)
        return { path }
      },
      remove: async ({ path }) => {
        log.push(`remove ${path}`)
        if (!disk.has(path)) throw gone(path)
        const name = `t${++clock}`
        trash.set(name, disk.get(path))
        disk.delete(path)
        return { trash: name }
      },
      restore: async ({ path, trash: name }) => {
        log.push(`restore ${path}`)
        disk.set(path, trash.get(name))
        trash.delete(name)
        return { path }
      },
    },
    store: {
      get: async ({ key, scope = 'global' }) => {
        const value = store.get(`${scope} ${key}`)
        return value === undefined ? { found: false } : { found: true, value: JSON.parse(value) }
      },
      set: async ({ key, scope = 'global', value }) => void store.set(`${scope} ${key}`, JSON.stringify(value)),
      remove: async ({ key, scope = 'global' }) => void store.delete(`${scope} ${key}`),
      keys: async ({ scope = 'global', prefix = '' }) => ({ keys: [...store.keys()].filter((k) => k.startsWith(`${scope} ${prefix}`)).map((k) => k.slice(scope.length + 1)) }),
    },
  }
  return { bridge, put, log, text: (path) => disk.get(path)?.text ?? null, has: (path) => disk.has(path), paths: () => [...disk.keys()].sort() }
}
