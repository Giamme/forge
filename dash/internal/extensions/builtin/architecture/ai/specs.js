// specs.js: the tools for what is specified (OpenSpec): what the project is to do, which code and tests answer to it, how a
// change proposal compares with what was built, and the one that joins a requirement with its code.
import { many } from '../map/names.js'
import { requirementsAt, specsBetween, standing } from '../map/specs.js'
import { nameOf } from '../map/words.js'
import { compares, cut, quoted } from './answer.js'
import { atlasAt, comparisonOf, pairOf, partOf } from './ask.js'

const NONE = 'This project has no openspec folder with specs or changes, so nothing is specified here. openspec init makes one.'
const at = ({ path, line }) => `${path}${line ? `:${line}` : ''}`
const some = (all, most, say) => [...all.slice(0, most).map((one) => `- ${say(one)}`), ...(all.length > most ? [`- and ${all.length - most} more`] : [])]
const stands = ({ code, tests }) => (tests.length ? `code in ${many(code.length, 'place')}, named by ${many(new Set(tests.map(({ path }) => path)).size, 'test file')}` : code.length ? `code in ${many(code.length, 'place')}, no test names it` : 'joined with no code')

function requirementWords(joined, one) {
  const { code, tests } = standing(joined, one)
  const others = [...(joined.others.get(one.id) ?? [])]
  return [
    `## ${one.id}\n${at(one)}${one.delta ? `, ${one.delta} by an open change` : ''}\n\n${one.text}`,
    ...one.scenarios.map(({ name, code: called, text, line }) => `### ${called ? `${called}: ` : ''}${name} (line ${line})\n${text}${called ? `\n${joined.proved.has(called) ? `Named in ${joined.proved.get(called).map(at).join(', ')}` : 'No file names it'}` : ''}`),
    code.length ? `Its code:\n${some(code, 40, ({ ref, line, how }) => `${ref}${line ? `:${line}` : ''} (${{ listed: 'by the project’s index', said: 'said on the map', named: 'names a scenario' }[how]})`).join('\n')}` : 'No code is joined with it: link_spec does that.',
    tests.length ? `Its tests:\n${some(tests, 40, at).join('\n')}` : 'No test names it.',
    others.length ? `The index names these too, which are no files: ${others.slice(0, 40).join(', ')}.` : '',
  ].filter(Boolean).join('\n\n')
}

function changeWordsOf(joined, change) {
  const left = change.tasks.filter(({ done }) => !done)
  return [
    `## Change ${change.id}: ${change.title}\n${change.papers.join(', ')}`,
    change.why && `Why: ${change.why}`,
    change.what && `What changes:\n${change.what}`,
    change.deltas.length && `Requirements:\n${change.deltas.map((one) => `- ${one.delta || 'in'} ${one.id} (${at(one)}): ${stands(standing(joined, one))}`).join('\n')}`,
    change.tasks.length && `Tasks: ${change.tasks.length - left.length} of ${change.tasks.length} done.${left.length ? `\n${some(left, 40, ({ text, path, line }) => `[ ] ${text} (${path}:${line})`).join('\n')}` : ''}`,
    change.names.length && `It names in the code: ${change.names.slice(0, 60).join(', ')}.`,
  ].filter(Boolean).join('\n\n')
}

// againstWords tells what a comparison does to what is specified; '' where it has nothing to do with it.
export function againstWords({ added, changed, gone, silent, proposals }, { most = 30 } = {}) {
  const row = (one) => `${one.id} (${at(one)})`
  return [
    ...proposals.map(({ change, both, missing, extra, tasks }) =>
      [
        `Proposal ${change.id}: ${both.length ? `${both.length} of the ${many(both.length + missing.length, 'place')} in the code that it names changed` : 'nothing it names in the code changed'}${tasks.all ? `, ${tasks.done} of ${many(tasks.all, 'task')} ticked` : ''}.`,
        ...(both.length && missing.length ? ['Named, and not changed:', ...some(missing, most, String)] : []),
        ...(both.length && extra.length ? ['Changed, and not named by it:', ...some(extra, most, String)] : []),
      ].join('\n'),
    ),
    added.length && `New requirements:\n${some(added, most, row).join('\n')}`,
    changed.length && `Requirements that say something else now:\n${some(changed, most, row).join('\n')}`,
    gone.length && `Requirements that are gone:\n${some(gone, most, row).join('\n')}`,
    silent.length && `The code of these changed, and not a word of them did. Does each still hold?\n${some(silent, most, ({ one, files }) => `${row(one)}: ${files.slice(0, 4).join(', ')}${files.length > 4 ? ` and ${files.length - 4} more` : ''}`).join('\n')}`,
  ].filter(Boolean).join('\n\n')
}

// meant finds a requirement, a capability or a change by its name, by a scenario's, or by words in it.
function meant({ specs, joined }, asked) {
  const low = asked.trim().toLowerCase()
  const all = [...joined.all.values()]
  const change = specs.changes.find(({ id }) => id.toLowerCase() === low)
  if (change) return { change }
  const cap = specs.caps.find(({ id }) => id.toLowerCase() === low)
  if (cap) return { cap }
  const exact = all.filter(({ id, name, scenarios }) => id.toLowerCase() === low || name.toLowerCase() === low || scenarios.some(({ code }) => code && code.toLowerCase() === low))
  if (exact.length === 1) return { one: exact[0] }
  const words = low.split(/\s+/)
  const holds = (text) => words.every((word) => text.toLowerCase().includes(word))
  const like = exact.length ? exact : all.filter(({ id, text, scenarios }) => holds(`${id} ${text}`) || scenarios.some(({ name, text: said }) => holds(`${name} ${said}`)))
  return like.length === 1 ? { one: like[0] } : { like }
}

export function specsFor(desks, { write }) {
  return {
    specs: ({ of, path, ref, ...asked }, call) =>
      desks.at(call, async (desk, project) => {
        if (compares(asked)) {
          const { atlas, compare } = await comparisonOf(desk, project, await pairOf(desk, call, asked))
          if (compare.plan) throw new Error('A plan writes no specs: compare two versions.')
          const found = specsBetween(atlas, ...(await Promise.all([compare.before, compare.after].map((state) => desk.specs(state)))))
          return found ? cut(`${quoted(compare.title)}.\n\n${againstWords(found) || 'It has nothing to do with what is specified: no requirement changed, and no code that one is joined with.'}`, 'Compare one task of it.') : NONE
        }
        const atlas = await atlasAt(desk, project, ref)
        const read = await desk.specs(atlas.after)
        if (!read) return NONE
        const { specs, joined } = read
        const rowOf = (one) => `${one.id}: ${stands(standing(joined, one))}`
        if (of) {
          const { change, cap, one, like } = meant(read, of)
          if (change) return cut(changeWordsOf(joined, change), 'Ask for one of its requirements.')
          if (cap) return cut(`## ${cap.id}\n${cap.path}\n\n${cap.purpose}\n\n${cap.requirements.map((own) => `- ${rowOf(own)}`).join('\n')}`, 'Ask for one requirement.')
          if (one) return cut(requirementWords(joined, one), 'Read the file itself.')
          return like.length ? cut(`${many(like.length, 'requirement')} may be meant:\n${some(like, 60, rowOf).join('\n')}`, 'Say more of its name.') : `Nothing that is specified is called ${quoted(of)}. Without of, specs lists the capabilities.`
        }
        if (path !== undefined) {
          const id = partOf(atlas, path)
          const own = requirementsAt(atlas, joined, id)
          return own.length ? cut(`${id === '' ? project.name : nameOf(atlas, id)} answers to ${many(own.length, 'requirement')}:\n${own.map((one) => `- ${rowOf(one)}`).join('\n')}`, 'Ask for a smaller part.') : `No requirement is joined with ${path}. That may only mean that nobody joined them yet: link_spec does.`
        }
        const all = specs.caps.flatMap(({ requirements }) => requirements)
        const known = all.map((one) => standing(joined, one))
        const bare = all.filter((_, i) => !known[i].code.length && !known[i].tests.length)
        return cut(
          [
            `${many(all.length, 'requirement')} in ${many(specs.caps.length, 'capability', 'capabilities')}: ${known.filter(({ code, tests }) => code.length || tests.length).length} are joined with code, ${known.filter(({ tests }) => tests.length).length} are named by a test, ${bare.length} by nothing.`,
            specs.changes.length ? `## Open changes\n${specs.changes.map((one) => `- ${one.id}: ${one.title}, ${one.tasks.filter(({ done }) => done).length} of ${many(one.tasks.length, 'task')} done, ${many(one.deltas.length, 'requirement')}`).join('\n')}` : 'No change is open.',
            `## Capabilities\n${specs.caps.map(({ id, requirements }) => `- ${id}: ${many(requirements.length, 'requirement')}, ${requirements.filter((one) => standing(joined, one).tests.length).length} named by a test`).join('\n')}`,
            specs.past.length ? `${many(specs.past.length, 'change')} archived, the latest ${specs.past[0]}.` : '',
          ].filter(Boolean).join('\n\n'),
          'Ask for one capability, by its name.',
        )
      }),

    link_spec: ({ requirement, code, drop = false }, call) =>
      desks.at(call, async (desk, project) => {
        const atlas = await atlasAt(desk, project)
        const read = await desk.specs(atlas.after)
        if (!read) return NONE
        const { one, like, cap, change } = meant(read, requirement)
        if (!one) throw new Error(cap || change ? `${requirement} is a ${cap ? 'capability' : 'change'}: name one of its requirements.` : like.length ? `${like.length} requirements may be meant: ${like.slice(0, 8).map(({ id }) => id).join('; ')}. Give the whole name.` : `Nothing that is specified is called ${quoted(requirement)}.`)
        const { files } = atlas.after
        const refs = code.map((ref) => ref.trim().replace(/^\.\//, '').replace(/(:\d+)+$|\/+$/g, ''))
        const lost = refs.filter((ref) => !files.has(ref.split('#')[0]) && ![...files.keys()].some((path) => path.startsWith(`${ref}/`)))
        if (lost.length && !drop) throw new Error(`Not in the project: ${lost.join(', ')}. Give paths of files or folders, a function as path#name.`)
        const had = desk.book.data.specs?.[one.id] ?? []
        const next = drop ? had.filter((ref) => !refs.includes(ref)) : [...new Set([...had, ...refs])]
        const done = next.length !== had.length && (await write(desk, project, call, drop ? 'Drop code of a requirement' : 'Join a requirement with its code', [[['specs', one.id], next.length ? next : undefined]]))
        if (!done) return 'Nothing changed: the map said this already.'
        return requirementWords((await desk.specs(done.after)).joined, one)
      }),
  }
}
