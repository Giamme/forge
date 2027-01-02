// folder.js: the folder of a board with no app around it. The program that serves a page (dash/internal/boards/bench.go) reads
// the files, and answers as the app's bridge does. Nothing is written, and nothing is kept: what somebody once said of a board
// in the app is not known here.
const nothing = async () => {
  throw Object.assign(new Error('Nothing is written here'), { kind: 'read_only' })
}

// folderBridge is that bridge. here is the address that the program serves all of it under, and kept what its store has, by key.
export function folderBridge(here, kept = new Map()) {
  const ask = async (does, { folder, path = '', deep = false }) => {
    const address = new URL(`~files/${does}`, here)
    address.search = new URLSearchParams({ folder, path, ...(deep && { deep: '1' }) })
    const answer = await fetch(address)
    const said = await answer.json()
    if (!answer.ok) throw Object.assign(new Error(said.message), { kind: said.kind })
    return said
  }
  return {
    files: { list: (place) => ask('list', place), read: (place) => ask('read', place), write: nothing, put: nothing, update: nothing, move: nothing, remove: nothing, restore: nothing },
    store: { get: async ({ key }) => (kept.has(key) ? { found: true, value: kept.get(key), version: '' } : { found: false, version: '' }), set: nothing, update: nothing, remove: nothing, keys: async () => ({ keys: [...kept.keys()] }) },
    project: { get: async () => ({ id: 'here', name: 'here', root: '/' }) },
    bus: { send: async () => {} },
  }
}
