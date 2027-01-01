// ways.js: the way of working that a project has: which papers a change is made of, which of them a run needs, and in which
// of them its tasks stand. OpenSpec brings one, spec-driven. A project can have others of its own, each in
// openspec/schemas/<name>/schema.yaml, and says in openspec/config.yaml which one counts.
import { linesOf } from './paper.js'

// A paper is {id, file, after}: file is a path in the change's folder, which may hold stars, and after are the papers that
// have to be there first.
export const SPEC_DRIVEN = {
  name: 'spec-driven',
  papers: [
    { id: 'proposal', file: 'proposal.md', after: [] },
    { id: 'specs', file: 'specs/**/*.md', after: ['proposal'] },
    { id: 'design', file: 'design.md', after: ['proposal'] },
    { id: 'tasks', file: 'tasks.md', after: ['specs', 'design'] },
  ],
  needs: ['tasks'],
  tracks: 'tasks.md',
}

const plain = (text = '') => text.replace(/\s+#.*$/, '').trim().replace(/^(["'])(.*)\1$/, '$2')
const itemsIn = (text = '') => (/^\[/.test(text) ? text.replace(/^\[|\].*$/g, '').split(',').map(plain).filter(Boolean) : [])

export const nameIn = (config) => plain(/^schema:[ \t]*(.*)$/m.exec(config ?? '')?.[1])

// wayOf reads a schema.yaml, or answers null where it names no paper. It reads no more of YAML than such a file needs.
export function wayOf(text, name) {
  const papers = []
  let [part, one, list, block] = ['', null, null, -1] // block is how far the key is in whose text we are
  let [needs, tracks] = [null, undefined]
  for (const line of linesOf(text)) {
    const depth = line.search(/\S/)
    if (depth < 0 || line[depth] === '#' || (block >= 0 && depth > block)) continue
    block = -1
    const [, dash = '', key, rest = ''] = /^\s*(-\s+)?([\w-]+):(?:\s+(.*))?$/.exec(line) ?? []
    if (!key) {
      list?.push(...[/^\s*-\s+(.+)$/.exec(line)?.[1]].filter(Boolean).map(plain))
      continue
    }
    list = null
    if (/^[|>]/.test(rest)) block = depth + dash.length
    if (!depth && !dash) part = key
    else if (part === 'artifacts') {
      if (dash) papers.push((one = { id: '', file: '', after: [] }))
      if (key === 'id') one.id = plain(rest)
      if (key === 'generates') one.file = plain(rest).replace(/^\.\//, '')
      if (key === 'requires') list = one.after = itemsIn(rest)
    } else if (part === 'apply') {
      if (key === 'requires') list = needs = itemsIn(rest)
      if (key === 'tracks') tracks = /^(?:null|~|)$/.test(plain(rest)) ? null : plain(rest).replace(/^\.\//, '')
    }
  }
  const whole = papers.filter(({ id, file }) => id && file)
  return whole.length ? { name, papers: whole, needs: needs ?? whole.map(({ id }) => id), tracks: tracks === undefined ? (whole.find(({ id }) => id === 'tasks')?.file ?? null) : tracks } : null
}

// fits says whether a path is one that a paper's file names.
export function fits(file, path) {
  const way = file.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/?|\*|\?/g, (star) => ({ '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' })[star])
  return new RegExp(`^${way}$`).test(path)
}

const has = (paths, { file }) => paths.some((path) => fits(file, path))

// wayFor is the one of a project's ways that a change goes by: the first, unless the change has a paper that only another
// one knows. The change itself says it in a file that no extension can read.
export function wayFor(paths, [first, ...others]) {
  const strange = paths.filter((path) => !first.papers.some(({ file }) => fits(file, path)))
  return others.find(({ papers }) => papers.some(({ file }) => strange.some((path) => fits(file, path)))) ?? first
}

// lacksOf are the papers that a run needs and that are not there yet.
export const lacksOf = ({ papers, needs }, paths) => papers.filter((one) => needs.includes(one.id) && !has(paths, one))
