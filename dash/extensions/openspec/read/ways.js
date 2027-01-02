// ways.js: the way of working that a project has: which papers a change is made of, which of them a run needs, and in which
// of them its tasks stand. OpenSpec brings one, spec-driven. A project can have others of its own, each in
// openspec/schemas/<name>/schema.yaml, and says in openspec/config.yaml which one counts.
import { yamlOf } from './yaml.js'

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

const wordIn = (value) => (typeof value === 'string' ? value : '')
const wordsIn = (value) => (Array.isArray(value) ? value.filter((one) => typeof one === 'string' && one) : [])

// settingsOf reads openspec/config.yaml: {way: the name of the one that counts, context, rules}. context is what whoever
// writes a change has to know of the project, and rules(id) are those that it has for one of the papers.
export function settingsOf(text) {
  const all = yamlOf(text ?? '') ?? {}
  return { way: wordIn(all.schema), context: wordIn(all.context).trim(), rules: (id) => wordsIn(all.rules?.[id]) }
}

// wayOf reads a schema.yaml, or answers null where it names no paper. says is how a paper is to be written, and form the name
// of the file that it begins as, beside the schema in templates/.
export function wayOf(text, name) {
  const all = yamlOf(text) ?? {}
  const pathIn = (value) => wordIn(value).replace(/^\.\//, '')
  const papers = (Array.isArray(all.artifacts) ? all.artifacts : []).flatMap((one) =>
    wordIn(one?.id) && pathIn(one.generates) ? [{ id: one.id, file: pathIn(one.generates), after: wordsIn(one.requires), about: wordIn(one.description), says: wordIn(one.instruction), form: pathIn(one.template) }] : [])
  if (!papers.length) return null
  const { apply } = all
  const own = apply && 'tracks' in apply ? pathIn(apply.tracks) || null : undefined
  return { name, papers, needs: apply?.requires ? wordsIn(apply.requires) : papers.map(({ id }) => id), tracks: own === undefined ? (papers.find(({ id }) => id === 'tasks')?.file ?? null) : own }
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
