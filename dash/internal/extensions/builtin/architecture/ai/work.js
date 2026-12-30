// work.js: the two tools for before and after a change. brief tells, in one answer, what one has to know of the places one
// is about to change: what binds them, who leans on them, what is asked of them and what would notice a mistake. check
// holds what was done against the architecture, and says in its first word whether that is well.
import { headline, wordsOf } from '../map/compare.js'
import { findingsOf } from '../map/health.js'
import { percent, rangeWords, shareOf } from '../map/covered.js'
import { feltIn } from '../map/felt.js'
import { titleOfDoor } from '../map/found.js'
import { aboutOf, closed, many, nameOfThing, titleOf } from '../map/names.js'
import { layerOf, ruleWords } from '../map/rules.js'
import { requirementsAt, specsBetween, standing } from '../map/specs.js'
import { placesOf } from '../map/told.js'
import { keyFor, list, nameOf, usesOf } from '../map/words.js'
import { runsIn } from '../read/coverage.js'
import { dirOf } from '../read/resolve.js'
import { compares, cut, quoted } from './answer.js'
import { atlasAt, comparisonOf, nearIn, pairOf } from './ask.js'
import { feltFrom, feltOf, meantBy } from './code.js'
import { bareWords } from './ran.js'
import { againstWords } from './specs.js'

const FEW = 6
const TIMES = 3 // that two files changed together, before it says something

// rowsOf writes a line with a title, where there is something to say.
const rowOf = (title, words) => (words ? [`- ${title}: ${words}`] : [])
const more = (all, most = FEW) => `${all.slice(0, most).join('; ')}${all.length > most ? `; and ${all.length - most} more` : ''}`

// boundsOf says what the layers and the rules let a part use, and who may use it.
function boundsOf(atlas, id) {
  const out = []
  const layer = layerOf(atlas, id)
  const { layers = [], rules = [] } = atlas.book ?? {}
  if (layer) {
    const over = layers.slice(0, layer.place).map(({ title }) => title)
    out.push(...rowOf('Layer', `${layer.title}${over.length ? `. It never uses what is over it: ${list(over, 8)}` : ', the topmost: nothing under it may use it'}`))
  }
  const own = rules.filter((rule) => [rule.from, rule.never, rule.only, rule.to].some((named) => named && atlas.at(named) !== null && (atlas.holds(atlas.at(named), id) || atlas.holds(id, atlas.at(named)))))
  out.push(...own.slice(0, 12).map((rule) => `- Rule: ${wordsOf(atlas, ruleWords(atlas, rule))}${rule.why ? `, because ${rule.why}` : ''}`))
  return out
}

// togetherWith are the files that the last commits changed most often with one.
export function togetherWith(history, path) {
  const all = []
  for (const [pair, times] of history?.pairs ?? []) {
    const [a, b] = pair.split('\n')
    const other = a === path ? b : b === path ? a : null
    if (other && times >= TIMES) all.push({ path: other, times })
  }
  return all.sort((a, b) => b.times - a.times)
}

// told is all there is to know of one place before it changes.
async function told(desk, project, had, words, { history, covered, specs }) {
  let found
  let isNew = false
  const { files } = had.after
  if (files.get(words)?.test) return `## ${words}\n- A test: nothing in the project leans on it.`
  try {
    found = await meantBy(desk, had, words)
  } catch (error) {
    // What is still to be written is told by the folder that it comes to.
    let folder = dirOf(words.replace(/#.*$/, '').replace(/^\.\//, ''))
    while (folder && had.at(folder) === null) folder = dirOf(folder)
    if (!folder || !/[/.]/.test(words)) throw error
    ;[found, isNew] = [{ id: had.at(folder) }, true]
  }
  const { id, thing, path } = found
  const place = thing ? path : id
  const part = had.get(had.at(place) ?? id)
  if (part.outside) return `## ${titleOf(had, id)}\n- Outside the project. Used by: ${more(had.neighbours(id, 'to').map((road) => titleOf(had, road.part)))}`
  const atlas = await nearIn(desk, project, had, [part.id])
  const about = aboutOf(atlas, part.id).text
  const { felt } = isNew || part.id === '' ? {} : await feltFrom(desk, atlas, words).catch(() => ({})) // a large folder is told without
  const ran = shareOf(atlas, covered, part.id)
  const bare = part.kind === 'file' ? [...(covered?.files.get(part.path)?.lines ?? [])].filter(([line, did]) => !did && (!thing || (line >= thing.line && line <= thing.end))).map(([line]) => line) : []
  const users = isNew ? [] : atlas.neighbours(part.id, 'to')
  const asked = specs ? requirementsAt(atlas, specs.joined, part.id) : []
  const beside = part.kind === 'file' && !isNew ? togetherWith(history, part.path) : []
  const findings = isNew ? [] : findingsOf(atlas, history).filter((one) => one.level !== 'low' && one.parts.some((other) => other === part.id || atlas.holds(part.id, other)))
  return [
    `## ${isNew ? `${words}, not there yet: it comes to ${nameOf(atlas, part.id)}` : thing ? `${nameOfThing(thing)} (${path}:${thing.line})` : part.id === '' ? project.name : nameOf(atlas, part.id)}`,
    ...(about ? [`- ${thing || isNew ? `${titleOf(atlas, part.id)}: ` : ''}${closed(about)}`] : []),
    ...boundsOf(atlas, part.id),
    ...rowOf('Uses', isNew ? '' : more(atlas.neighbours(part.id, 'from').map((road) => titleOf(atlas, road.part)), 10)),
    ...rowOf(`Used by ${many(users.length, 'part')}`, users.length ? more(users.map((road) => `${titleOf(atlas, road.part)} (${usesOf(road.links, 1)})`)) : ''),
    ...(felt
      ? [
          ...rowOf('A change is felt in', felt.doors.length ? more(felt.doors.map(({ door }) => `${titleOfDoor(atlas, door)} (${door.path}:${door.line})`)) : feltIn(felt) || 'no page, address or command'),
          ...rowOf('Tests that would notice', felt.tests.length ? more(felt.tests.map((test) => `${test.path}:${test.line}`)) : 'none calls it'),
        ]
      : []),
    ...rowOf('Coverage', ran?.total ? `the tests ran ${percent(ran)}% of ${thing ? 'its file' : 'it'}${bare.length ? `; not lines ${rangeWords(runsIn(bare), 12)}` : ''}` : ran?.stale ? 'not known, it changed since the tests ran' : ''),
    ...asked.slice(0, FEW).map((one) => `- Is to do: ${one.id} (${one.path}:${one.line})${standing(specs.joined, one).tests.length ? '' : ', which no test names'}`),
    ...(asked.length > FEW ? [`- and ${asked.length - FEW} more requirements: specs tells them, by path`] : []),
    ...rowOf('Often changes together with', beside.length ? more(beside.map((one) => `${one.path} (${one.times} of ${history.turns.get(part.path)} times)`)) : ''),
    ...findings.slice(0, 4).map((one) => `- Worth mending here: ${wordsOf(atlas, one.say)} (${keyFor(one.id)})`),
  ].join('\n')
}

// failsOf is what a comparison does that it should not, each with its lines, but for what somebody accepted. covered is
// {bare} where the tests have to run each changed line too, else null.
function failsOf(atlas, compare, accepted = {}, covered = null) {
  const isFine = (one) => [one.broken?.id, one.cycle?.id, `gap ${one.parts.join(' ')}`].some((id) => id && Object.hasOwn(accepted, id))
  const out = compare.changes
    .filter((one) => one.tone === 'bad' && !isFine(one))
    .map(({ say, at, broken }) => {
      const { rule } = broken ?? {}
      return `- ${wordsOf(atlas, say)}${at.length ? `\n  At: ${list(placesOf(at), 12)}` : ''}${rule ? `\n  The rule: ${wordsOf(atlas, ruleWords(atlas, rule))}${rule.why ? `, because ${rule.why}` : ''}` : ''}`
    })
  if (!covered) return out
  const { bare } = covered
  if (!bare) return [...out, '- It is not known what the tests ran: there is no coverage report.']
  return bare.lines || bare.unknown.length ? [...out, `- ${bareWords(bare).replaceAll('\n', '\n  ')}`] : out
}

// lookAt is what does not fail a change, and is worth a look all the same.
function lookAt(atlas, compare, { bare, specs, reach }) {
  const had = new Set((compare.before?.lost ?? []).map(([path, , spec]) => `${path}\n${spec}`))
  const lost = compare.plan ? [] : (compare.after?.lost ?? []).filter(([path, , spec]) => atlas.get(path)?.was && !had.has(`${path}\n${spec}`))
  const tested = !!reach && [...reach.atlas.after.files.values()].some((file) => file.test)
  return [
    lost.length && `Imports that lead nowhere:\n${lost.slice(0, 12).map(([path, line, spec]) => `- ${path}:${line} ${spec}`).join('\n')}`,
    bare && (bare.lines || bare.unknown.length) && bareWords(bare),
    tested && reach.felt.untold.length && `Changed, and no test calls it: ${more(reach.felt.untold.map(({ path, thing, id }) => `${thing ? nameOfThing(thing) : id} (${path}${thing ? `:${thing.line}` : ''})`), 10)}`,
    specs && againstWords(specs, { most: 8 }),
  ].filter(Boolean)
}

export function workFor(desks) {
  return {
    brief: ({ of }, call) =>
      desks.at(call, async (desk, project) => {
        const atlas = await atlasAt(desk, project)
        const without = () => null // each of these is worth telling without
        const [history, covered, specs] = await Promise.all([desk.history().catch(without), desk.covered(atlas.after).catch(without), desk.specs(atlas.after).catch(without)])
        const out = []
        for (const words of [...new Set(of)]) out.push(await told(desk, project, atlas, words, { history, covered, specs }))
        return cut([`# Before you change ${of.length === 1 ? 'it' : 'them'}`, ...out, 'When it is done, check holds it against all this.'].join('\n\n'), 'Ask for fewer places at once.')
      }),

    check: ({ covered: strict = false, ...asked }, call) =>
      desks.at(call, async (desk, project) => {
        // One's own work is meant, not what the person happens to look at.
        const { atlas, compare } = await comparisonOf(desk, project, await pairOf(desk, call, asked, { open: compares(asked) }))
        const [bare, specs, reach] = compare.plan
          ? []
          : await Promise.all([
              desk.bare(atlas, compare).catch(() => null),
              Promise.all([compare.before, compare.after].map((state) => desk.specs(state))).then((both) => specsBetween(atlas, ...both), () => null),
              feltOf(desk, project, atlas).catch(() => null),
            ])
        const fails = failsOf(atlas, compare, desk.book.data.accepted, strict && !compare.plan ? { bare } : null)
        const look = lookAt(atlas, compare, { bare: strict ? null : bare, specs, reach })
        const good = compare.changes.filter((one) => one.tone === 'good')
        return cut(
          [
            `${fails.length ? `FAIL: ${many(fails.length, 'thing')} to mend` : 'PASS'}. ${quoted(compare.title)}: ${headline(atlas, compare.changes)}.`,
            fails.length && `## To mend\n${fails.join('\n')}`,
            look.length && `## Look at these: they do not fail it\n${look.join('\n\n')}`,
            good.length && `## Better than before\n${good.map((one) => `- ${wordsOf(atlas, one.say)}`).join('\n')}`,
            reach?.felt.doors.length && `Felt in ${more(reach.felt.doors.map(({ door }) => titleOfDoor(reach.atlas, door)), 8)}.`,
          ].filter(Boolean).join('\n\n'),
          'Check one task of it.',
        )
      }),
  }
}
