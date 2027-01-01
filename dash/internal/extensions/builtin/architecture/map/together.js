// together.js: what the project's history says of its architecture: how often a file changes, and which files change
// together although nothing in the code joins them. Those know something of each other that the map can't show.

// A commit of many files is a move, a format or a merge: it says nothing of which belong together.
const MOST_FILES = 40

// turnsOf counts the commits of each file, and of each two:
//   {turns: Map(path -> n), pairs: Map('a\nb' -> n), commits, since}
export function turnsOf(commits) {
  const turns = new Map()
  const pairs = new Map()
  for (const { files } of commits) {
    for (const path of files) turns.set(path, (turns.get(path) ?? 0) + 1)
    if (files.length > MOST_FILES) continue
    const paths = files.toSorted()
    for (let i = 0; i < paths.length; i++) for (let j = i + 1; j < paths.length; j++) pairs.set(`${paths[i]}\n${paths[j]}`, (pairs.get(`${paths[i]}\n${paths[j]}`) ?? 0) + 1)
  }
  return { turns, pairs, commits: commits.length, since: commits.length ? commits[commits.length - 1].time : 0 }
}

// hiddenLinks lists the pairs of files in different folders that nearly always change together, and no link joins. That a
// test changes with what it tests is as it should be.
// [{from, to, times, of}]   of: how often the one that changes less did
export function hiddenLinks(atlas, history, { times = 6, share = 0.6 } = {}) {
  if (!history) return []
  const joined = new Set(atlas.links.flatMap((link) => [`${link.from}\n${link.to}`, `${link.to}\n${link.from}`]))
  const out = []
  for (const [pair, count] of history.pairs) {
    if (count < times) continue
    const [a, b] = pair.split('\n')
    if (atlas.isTest(a) || atlas.isTest(b)) continue
    if (atlas.at(a) !== a || atlas.at(b) !== b || atlas.get(a).over === atlas.get(b).over || joined.has(pair)) continue
    const of = Math.min(history.turns.get(a), history.turns.get(b))
    if (count / of < share) continue
    // Two that meet through a third are joined after all: a page and its style, both used by the same file.
    out.push({ from: a, to: b, times: count, of })
  }
  return out.sort((a, b) => b.times * (b.times / b.of) - a.times * (a.times / a.of))
}
