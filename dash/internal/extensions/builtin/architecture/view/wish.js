// wish.js: what a page of Architecture can be opened for. A run, a part, a change come from its own pieces and from an
// AI; the rest of the app and other extensions send what they know of a thing, such as a pull request. So it is taken as
// a stranger's words: what is not of its kind is left out, and whether there is such a thing is looked up by who shows it.
const words = (value, most = 400) => (typeof value === 'string' && value.length > 0 && value.length <= most ? value : undefined)
const some = (value, most) => (Array.isArray(value) ? value.map((one) => words(one, 1000)).filter(Boolean).slice(0, most) : undefined)
const count = (value) => (Number.isInteger(value) && value >= 0 ? value : undefined)

// wishOf answers
//   run, task       what a run changed, or one task of it
//   branch, base, commit, pull, title   what a branch brings to another, as a pull request does; commit is its newest
//   compare         any two versions: {from, to, direct, title, called}
//   parts, road, file ('path' or 'path:12'), change, found, flow with step, tab, find   what to go to on the map
//   key             the comparison that need not be opened again when it is there
export function wishOf(context) {
  const said = context && typeof context === 'object' ? context : {}
  const { compare } = said
  const road = some(said.road, 2)
  const wish = {
    ...Object.fromEntries(['key', 'run', 'task', 'branch', 'base', 'commit', 'change', 'tab', 'find', 'found', 'flow'].map((name) => [name, words(said[name])])),
    title: words(said.title, 2000),
    file: words(said.file, 1000),
    pull: count(said.pull) || undefined,
    step: count(said.step) ?? 0,
    parts: some(said.parts, 40) ?? (words(said.part, 1000) ? [said.part] : []),
    road: road?.length === 2 ? road : undefined,
  }
  if (compare && typeof compare === 'object' && words(compare.from) && words(compare.to)) {
    const { from, to } = compare
    const called = some(compare.called, 2)
    wish.compare = {
      id: words(compare.id) ?? `two ${from} ${to}`,
      title: words(compare.title, 2000) ?? `${to} against ${from}`,
      icon: words(compare.icon, 40) ?? 'git-compare',
      from,
      to,
      ...(compare.direct === true && { direct: true }),
      ...Object.fromEntries(['note', 'run', 'task', 'branch', 'base'].map((name) => [name, words(compare[name], 2000)]).filter(([, value]) => value)),
      ...(called?.length === 2 && { called }),
    }
  }
  return wish
}
