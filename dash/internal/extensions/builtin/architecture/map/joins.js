// joins.js: what several repositories on one map (read/join.js) say of each other: the calls that nobody answers, and the
// package of one that others ask for in versions far apart. Of a single project it is all empty.

// askedOf is an address as it was called, without what stands for whose it is: 'POST /api/orders/{id}'.
const askedOf = (text) => text.replace(/^(\S+) (?:\$?\{(?:[^{}]|\{[^}]*\})*\}|\$\w+|https?:\/\/[^/]+)/, '$1 ').replace(/\$?\{[^}]*\}/g, '{…}').replace(/\?.*$/, '')

// gapsBetween are the calls without an answer of one side, by who asks whom: [{from, to, gaps: [{from, line, text, asked,
// key}]}], from and to being repositories. A call has the same key wherever in its file it stands.
export function gapsBetween(atlas, side = 'after') {
  const state = atlas[side]
  return atlas.once(`gaps ${side}`, () => {
    const all = new Map()
    for (const { from, line, text, to } of state?.gaps ?? []) {
      const path = side === 'before' ? atlas.nowAt(from) : from
      const own = from.slice(0, from.indexOf('/'))
      if (atlas.at(path) === null || atlas.at(own) === null || atlas.at(to) === null) continue
      const key = `${own}\n${to}`
      const asked = askedOf(text)
      const one = all.get(key) ?? all.set(key, { from: atlas.at(own), to: atlas.at(to), gaps: [] }).get(key)
      one.gaps.push({ from: path, line, text, asked, key: `${path} ${asked}` })
    }
    return [...all.values()].sort((a, b) => b.gaps.length - a.gaps.length || (a.from < b.from ? -1 : 1))
  })
}

// versionsIn are the packages of a system that its repositories ask for in versions that need not work alike:
// [{name, home, all: Map(version -> [{id, path}])}], home being the repository that makes it, and version what two that go
// together share, 5 or 0.8.
export function versionsIn(state) {
  if (!state?.members) return []
  const made = new Map([...state.manifests].filter(([, said]) => said.kind === 'npm' && said.name).map(([path, { name }]) => [name, path.slice(0, path.indexOf('/'))]))
  const asked = new Map()
  for (const [path, { kind, needs }] of state.manifests) {
    const id = path.slice(0, path.indexOf('/'))
    if (kind !== 'npm') continue
    for (const [name, said] of Object.entries(needs ?? {})) {
      const [, large, small] = /^[\^~>=v\s]*(\d+)(?:\.(\d+))?/.exec(said) ?? []
      if (!made.has(name) || made.get(name) === id || large === undefined) continue
      const version = large === '0' ? `0.${small ?? 0}` : large
      const all = asked.get(name) ?? asked.set(name, new Map()).get(name)
      all.get(version)?.push({ id, path }) ?? all.set(version, [{ id, path }])
    }
  }
  return [...asked].filter(([, all]) => all.size > 1).map(([name, all]) => ({ name, home: made.get(name), all }))
}
