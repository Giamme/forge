// change.js: a change as its folder says it: why, what becomes of which requirement, how it is to be done, in which steps, and
// which files of the code it speaks of.
import { paperOf, partOf } from './paper.js'
import { deltaOf } from './spec.js'
import { doneOf, tasksOf } from './tasks.js'
import { fits, lacksOf, SPEC_DRIVEN } from './ways.js'

const DELTA = /^specs\/(.+)\/spec\.md$/
const STRAY = /^specs\/.+\.md$|^spec\.md$/
const PLAIN = /^(?:(?:open\s*spec\s+)?(?:change|proposal)(?:\s+proposal)?)$/i // a title that says nothing of its own

// calledBy makes words of a name: "Add discount codes" of add-discount-codes.
export const calledBy = (name) => {
  const words = name.replace(/[-_]+/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : name
}

// titleIn is what a proposal calls itself, in its first heading. Most have none, and go by the name of their folder.
function titleIn(paper) {
  const said = paper.heads.find(({ depth }) => depth === 1)?.title.replace(/^(?:change(?:\s+proposal)?|proposal)\s*[:–—-]\s*/i, '').replace(/^`(.*)`$/, '$1').trim() ?? ''
  if (!said || PLAIN.test(said)) return ''
  return /^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(said) ? calledBy(said) : said
}

// placesIn are the files of the project that a text names, in marks or bare: src/orders.ts, and nothing of openspec/.
export function placesIn(text) {
  const found = text.matchAll(/`([^`\n]+)`|(?<![\w/.:@-])((?:[\w@.()[\]-]+\/)+[\w@()[\]-]+\.[a-z][a-z0-9]{0,7})\b/gi)
  const paths = [...found].map(([, marked, own]) => (marked ?? own).trim().replace(/^\.\//, '').replace(/(?::\d+(?:-\d+)?)+$|#L\d+.*$/, ''))
  return [...new Set(paths.filter((path) => /^[\w@()[\].-]+(?:\/[\w@()[\]. -]+)*\.[a-z][a-z0-9]{0,7}$/i.test(path) && !/(?:^|\/)openspec\/|\/$|^\.\./.test(path) && path.includes('/')))]
}

// changeOf puts a change together from its files, Map(path in its folder -> text), by the way of working that it goes by:
//   {name, title, why, what, specs: [{spec, path, purpose, deltas, sections, wrong}], tasks, count: {all, done}, tracks,
//    places, papers, stray, lacks, own}
// tracks are the files that have its tasks. papers are the names of those that are there to read, in the order in which they
// are written. stray are files that say what becomes of a requirement where OpenSpec does not read it. lacks are the papers
// that a run needs and that are not there, and own says that the way is not the one that OpenSpec brings.
export function changeOf(name, files, way = SPEC_DRIVEN) {
  const read = (path) => files.get(path) ?? ''
  const proposal = paperOf(read('proposal.md'))
  const specs = []
  const stray = []
  for (const [path, text] of files) {
    const [, spec] = DELTA.exec(path) ?? []
    if (spec) specs.push({ spec, path, ...deltaOf(text) })
    else if (STRAY.test(path) && deltaOf(text).sections) stray.push(path)
  }
  specs.sort((a, b) => (a.spec < b.spec ? -1 : 1))
  const paths = [...files.keys()]
  const tracks = way.tracks ? paths.filter((path) => fits(way.tracks, path)).sort() : []
  const tasks = tracks.flatMap((path) => tasksOf(read(path)).map((group) => ({ ...group, path })))
  const place = (path) => way.papers.findIndex(({ file }) => fits(file, path))
  const papers = paths.filter((path) => /\.md$/.test(path) && !/^specs\//.test(path) && (!path.includes('/') || place(path) >= 0))
  // One that the way does not know comes before the tasks.
  const order = (path) => (place(path) < 0 ? way.papers.length - 1.5 : place(path))
  return {
    name,
    title: titleIn(proposal) || calledBy(name),
    why: partOf(proposal, 'why') || partOf(proposal, 'motivation') || partOf(proposal, 'problem'),
    what: partOf(proposal, 'what changes'),
    specs,
    tasks,
    count: doneOf(tasks),
    tracks,
    places: placesIn(papers.map(read).join('\n')),
    papers: papers.sort((a, b) => order(a) - order(b) || (a < b ? -1 : 1)),
    stray,
    lacks: lacksOf(way, paths),
    own: way !== SPEC_DRIVEN,
  }
}

// deltasOf are all that a change does, with the spec of each.
export const deltasOf = ({ specs }) => specs.flatMap(({ spec, path, deltas }) => deltas.map((one) => ({ ...one, spec, path })))

// saysOf counts what a change does to a spec, in words: "2 new requirements, 1 changes".
export function saysOf(deltas) {
  const n = (kind) => deltas.filter((one) => one.kind === kind).length
  const all = [[n('added'), 'new'], [n('modified'), 'changes', 'change'], [n('removed'), 'goes', 'go'], [n('renamed'), 'gets another name', 'get other names']].filter(([count]) => count)
  return all.map(([count, one, more = one], i) => {
    const words = ['requirement', 'requirements'][count === 1 ? 0 : 1]
    const does = count === 1 ? one : more
    return i ? `${count} ${does}` : does === 'new' ? `${count} new ${words}` : `${count} ${words} ${does}`
  }).join(', ')
}
