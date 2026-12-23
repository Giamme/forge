// ways.js: how one part comes to another when nothing joins them directly: through which files the program itself goes.
import { fileOf } from './things.js'

// filesBetween is the shortest way from a part to another, file by file; null when there is none.
export function filesBetween(atlas, from, to) {
  const end = fileOf(to)
  const before = new Map(atlas.under(from).map((path) => [path, null]))
  const line = [...before.keys()]
  for (let i = 0; i < line.length; i++) {
    for (const link of atlas.from.get(line[i]) ?? []) {
      if (!link.after.length || before.has(link.to)) continue
      before.set(link.to, line[i])
      line.push(link.to)
      if (!atlas.holds(end, link.to)) continue
      const files = []
      for (let at = link.to; at !== null; at = before.get(at)) files.unshift(at)
      return files
    }
  }
  return null
}

// wayBetween tells it as the parts of the folder where the two meet, each once.
export function wayBetween(atlas, from, to) {
  const files = filesBetween(atlas, from, to)
  if (!files) return null
  const [a, b] = [atlas.chain(from), atlas.chain(to)]
  let deep = 0
  while (a[deep] !== undefined && a[deep] === b[deep]) deep++
  const parts = files.map((path) => atlas.chain(path)[deep] ?? path)
  return parts.filter((part, i) => part !== parts[i - 1])
}
