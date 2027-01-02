// tools.js: what an AI can do with a project's architecture. Each tool is in forge-extension.json under its name, with
// what it takes; here is what it does. It reads the same model as the map, and what it writes goes to the same file, one
// step at a time, in the AI's name: the person sees each at once and can take it back.
import { idFor } from '../map/book.js'
import { wordsOf } from '../map/compare.js'
import { search } from '../map/find.js'
import { doorsOf, keptOf } from '../map/found.js'
import { LEVEL_TITLES, acceptedOf, findingsOf } from '../map/health.js'
import { many, titleOf } from '../map/names.js'
import { brokenRules, layerOf, ruleWords } from '../map/rules.js'
import { doorsWords, flowWords, groupWords, insideRows, pastWords, reachWords, thingWords } from '../map/tales.js'
import { specsBetween } from '../map/specs.js'
import { noteKey } from '../map/told.js'
import { bareOf, changeWords, digestWords, foundWords, isKey, keyFor, linkWords, list, nameOf, overviewWords, partWords } from '../map/words.js'
import { known } from '../view/pictures.js'
import { compares, cut, nameOfAI, placeFor, plainly, quoted } from './answer.js'
import { atlasAt, comparisonOf, isSame, namedOf, nearIn, pairOf, partOf, restIn } from './ask.js'
import { begins, endOf, feltFrom, feltOf, insideOf, lifeOf, meantBy, telling, wayFrom } from './code.js'
import { bareWords, ranFor } from './ran.js'
import { seeingOf } from './see.js'
import { againstWords, specsFor } from './specs.js'
import { standWords, systemsFor } from './systems.js'
import { talksFor } from './talks.js'
import { workFor } from './work.js'

// The history says what a step does, "Describe 4 parts", and the line over the open map who did it: "described 4 parts".
const DID = { Accept: 'accepted', Change: 'changed', Delete: 'deleted', Describe: 'described', Drop: 'dropped', Explain: 'explained', Make: 'made', Set: 'set', Take: 'took', Write: 'wrote' }
const did = (title) => title.replace(/^\w+/, (word) => DID[word] ?? word)

// toolsOf gives the handlers, by the tools' names. desks are the projects it works in (desks.js), picture makes a canvas
// a part of an answer (forge.picture), and shown answers whether an open page took in what it was sent, or with nothing
// to show whether one is open: those two serve what has to do with the map as people see it (see.js).
export function toolsOf(desks, { picture, shown }) {
  // write makes one step of some edits in the AI's name, and answers what the map says then.
  async function write(desk, project, call, title, edits, where = null) {
    if (desk.locked) throw new Error(desk.locked)
    const by = nameOfAI(call)
    if (desk.system) where = { ...where, system: true }
    if (!(await desk.book.change({ title, by, edits }))) return null
    call.bus.send({ topic: 'done', data: { project: project.id, by, title: did(title), where } }).catch(() => {}) // no page is open
    return atlasAt(desk, project)
  }
  const same = 'Nothing changed: the map said this already.'

  // against tells where the code goes against some rules or layers: those that own says yes to.
  function against(atlas, own, { it = 'it', most = 12 } = {}) {
    const broken = brokenRules(atlas)
      .filter(own)
      .map((one) => ({ ...one, lines: one.links.flatMap(({ link, uses }) => uses.map((use) => `${use.from}:${use.line}${link ? ` → ${use.to ?? link.to}` : ''}`)) }))
    const count = broken.reduce((sum, { lines }) => sum + lines.length, 0)
    if (!count) return `All of the code keeps to ${it}.`
    const rows = broken.flatMap(({ layers, lines }) => [...(layers ? [`From ${layers[0].title} up to ${layers[1].title}, ${many(lines.length, 'line')}:`] : []), ...lines.slice(0, most).map((line) => `- ${line}`), ...(lines.length > most ? [`- and ${lines.length - most} more`] : [])])
    return [`The code goes against ${it} on ${many(count, 'line')}.`, ...rows].join('\n')
  }

  const tools = {
    ...seeingOf(desks, { picture, shown }),
    ...ranFor(desks),
    ...systemsFor(desks),
    ...specsFor(desks, { write }),
    ...workFor(desks),
    ...talksFor(desks, { shown }),

    // ---- reading

    overview: ({ path = '', depth, ref }, call) =>
      desks.at(call, async (desk, project) => {
        const atlas = await atlasAt(desk, project, ref)
        if (!atlas.root.files) return 'There is no code to map here yet. The map reads JavaScript, TypeScript, Go, Python, Rust, Java, C#, Ruby, PHP and twenty more.'
        const now = !ref || ref === 'now'
        const { branch, files = [] } = now ? (desk.last ?? {}) : {}
        const at = desk.system ? standWords(desk, ref) : now ? `This is the project as it stands on the disk${branch ? `, on ${branch}` : ''}${files.length ? `, with ${many(files.length, 'file')} not committed` : ''}.` : `This is the project at ${ref}.`
        const of = partOf(atlas, path)
        return cut(`${overviewWords(atlas, { of, depth, together: groupWords(atlas, of) })}\n\n${at}`, 'Ask for one folder, by path.')
      }),

    part: ({ path, ref }, call) =>
      desks.at(call, async (desk, project) => {
        let atlas = await atlasAt(desk, project, ref)
        const { id, ...found } = await meantBy(desk, atlas, path)
        if (found.thing) {
          await found.deep.usersOf(found.path, found.id)
          return cut(thingWords(atlas, found), 'Ask for one of those in it.')
        }
        atlas = await nearIn(desk, project, atlas, [id])
        const inside = atlas.get(id).kind === 'file' ? await insideOf(desk, atlas, id) : null
        return cut(partWords(atlas, id, { most: 30, lines: 4, history: await desk.history(), inside: inside && insideRows(inside) }), 'Ask for one of its parts.')
      }),

    links: ({ from, to, ref }, call) =>
      desks.at(call, async (desk, project) => {
        let atlas = await atlasAt(desk, project, ref)
        const [one, two] = [partOf(atlas, from), partOf(atlas, to)]
        if (one === two) throw new Error('These are the same part.')
        const [outer, inner] = atlas.holds(one, two) ? [one, two] : [two, one]
        if (atlas.holds(outer, inner)) throw new Error(`${nameOf(atlas, inner)} is inside ${nameOf(atlas, outer)}. part tells what each of them uses.`)
        atlas = await restIn(desk, project, atlas, [one, two])
        const { over } = atlas.meet({ from: one, to: two })
        if (over === atlas.get(one).over && over === atlas.get(two).over) atlas = await nearIn(desk, project, atlas, [over])
        return cut(linkWords(atlas, one, two), 'Name smaller parts.')
      }),

    find: ({ text }, call) =>
      desks.at(call, async (desk, project) => {
        const atlas = await atlasAt(desk, project)
        const { parts, names, more } = search(atlas, text, { parts: 20, names: 30 })
        if (!parts.length && !names.length) return `Nothing on the map is called ${quoted(text)}. It knows folders, files, what files define for others, addresses, tables and settings; search the text of the files for the rest.`
        return [
          ...(parts.length ? ['Parts:', ...parts.map(({ id }) => `- ${nameOf(atlas, id)}`)] : []),
          ...(names.length ? ['In the files:', ...names.map((one) => `- ${one.title}${one.what ? `, ${one.what}` : ''} ${one.path}:${one.line}`)] : []),
          ...(more ? ['There is more: say more of its name.'] : []),
        ].join('\n')
      }),

    undescribed: ({ path = '', most = 20 }, call) =>
      desks.at(call, async (desk, project) => {
        const atlas = await atlasAt(desk, project)
        const bare = bareOf(atlas, partOf(atlas, path))
        if (!bare.length) return 'Every part has a sentence that says what it is for, on the map or in its own README or package. part tells one, and describe changes it.'
        const some = bare.slice(0, most)
        return cut([`${many(bare.length, 'part')} without a word of what ${bare.length === 1 ? 'it is' : 'they are'} for${bare.length > some.length ? `; these are the first ${some.length}, the rest comes once these are described` : ''}. Where its code does not make it plain, open a file. Then describe them together, as one step.`, ...some.map((id) => digestWords(atlas, id))].join('\n\n'), 'Ask for fewer.')
      }),

    changes: (asked, call) =>
      desks.at(call, async (desk, project) => {
        const pair = await pairOf(desk, call, asked)
        const { atlas, compare } = await comparisonOf(desk, project, pair)
        const bare = await desk.bare(atlas, compare).catch(() => null) // the rest is worth telling without
        const specs = compare.plan ? null : specsBetween(atlas, ...(await Promise.all([compare.before, compare.after].map((state) => desk.specs(state).catch(() => null)))))
        return cut([changeWords(atlas, compare), bare && bareWords(bare), specs && againstWords(specs)].filter(Boolean).join('\n\n'), 'Compare one task of it, or read one part of it.')
      }),

    follow: ({ from, ref }, call) =>
      desks.at(call, async (desk, project) => {
        const atlas = await atlasAt(desk, project, ref)
        if (!from) return cut(doorsWords(atlas, telling(atlas, doorsOf(atlas))), 'Ask with a part of a name.')
        const { door, near } = await begins(desk, atlas, from)
        if (near) return cut(doorsWords(atlas, near, { like: from }), 'Say more of its name.')
        return cut(flowWords(atlas, desk.deep(atlas.after), await desk.found(atlas.after).way(atlas, door)), 'Follow one of its functions.')
      }),

    reach: ({ of, ...asked }, call) =>
      desks.at(call, async (desk, project) => {
        if (of) {
          if (compares(asked)) throw new Error('Give of, for what a change there would reach, or a comparison, for what it reaches: not both.')
          const atlas = await atlasAt(desk, project)
          const { what, felt } = await feltFrom(desk, atlas, of)
          return cut(reachWords(atlas, felt, what), 'Ask for one function of it.')
        }
        const { atlas: had, compare } = await comparisonOf(desk, project, await pairOf(desk, call, asked))
        const { atlas, felt } = await feltOf(desk, project, had)
        return cut(reachWords(atlas, felt, quoted(compare.title)), 'Compare one task of it.')
      }),

    grew: ({ of }, call) =>
      desks.at(call, async (desk, project) => {
        const life = await lifeOf(desk, project, { tell: !of })
        if (!life) return 'This copy of the project holds one commit, so there is nothing to tell of how it grew. In a clone that was cut short, git fetch --unshallow brings the rest.'
        const id = of ? partOf(life.ever, of) : ''
        return cut(pastWords(life, { of: id, name: id === '' ? project.name : nameOf(life.ever, id) }), 'Ask for one part.')
      }),

    health: ({ kind, small = false }, call) =>
      desks.at(call, async (desk, project) => {
        const atlas = await atlasAt(desk, project)
        const all = findingsOf(atlas, await desk.history()).filter((one) => !kind || one.kind === kind)
        const out = []
        for (const [level, title] of Object.entries(LEVEL_TITLES)) {
          const own = all.filter((one) => one.level === level)
          if (!own.length) continue
          if (level === 'low' && !small && !kind) out.push(`And ${many(own.length, 'small thing')} that ${own.length === 1 ? 'is' : 'are'} good to know: ask with small.`)
          else out.push(`## ${title}\n${own.slice(0, 40).map((one) => foundWords(atlas, one)).join('\n')}${own.length > 40 ? `\n- and ${own.length - 40} more` : ''}`)
        }
        const quiet = acceptedOf(atlas, await desk.history()).filter(({ one }) => one && (!kind || one.kind === kind))
        if (!out.length) out.push(`Nothing${kind ? ' of that kind' : ''} to mend.`)
        if (desk.system) out.push('This is what lies between the repositories. Without system it tells what is worth mending in this project itself.')
        if (quiet.length) out.push(`## Accepted\n${quiet.map(({ one, why }) => `- ${wordsOf(atlas, one.say)}: ${why || 'no reason given'} (${keyFor(one.id)})`).join('\n')}`)
        return cut(out.join('\n\n'), 'Ask for one kind.')
      }),

    // ---- writing

    describe: ({ about, parts = [] }, call) =>
      desks.at(call, async (desk, project) => {
        if (about === undefined && !parts.length) throw new Error('Say what to describe: parts, or about for the whole project.')
        const atlas = await atlasAt(desk, project)
        const { layers, parts: old } = desk.book.data
        const [edits, done, wrong] = [[], [], []]
        for (const { path, title, about: text, icon, layer } of parts) {
          let id
          try {
            id = partOf(atlas, path)
          } catch (error) {
            wrong.push(error.message)
            continue
          }
          const part = atlas.get(id)
          if (id === '') {
            if (text !== undefined) edits.push([['about'], text])
            done.push('')
            continue
          }
          const place = layer === undefined || layer === '' ? null : layers.find((one) => one.id === layer || one.title.toLowerCase() === layer.toLowerCase())
          if (layer && !place) wrong.push(`There is no layer ${layer}${layers.length ? `: they are ${layers.map((one) => one.title).join(', ')}` : ' yet: set_layers makes them'}.`)
          const file = part.kind === 'file' && icon
          if (file) wrong.push(`${id} is a file, and only folders have a picture.`)
          const picture = icon && !file ? await known(icon) : null
          if (picture && !picture.there) wrong.push(`No icon is called ${icon}: try ${list(picture.near.length ? picture.near : ['database', 'server', 'globe', 'lock', 'mail', 'package'], 6)}.`)
          const next = { title, about: text, icon: icon === '' || picture?.there ? icon : undefined, layer: layer === '' ? '' : place?.id }
          const given = Object.entries(next).filter(([, value]) => value !== undefined)
          if (!given.length) continue
          // A name that is the folder's own says nothing, and would hide a later one.
          const key = atlas.keyOf(id)
          edits.push([['parts', key], { ...old[key], ...Object.fromEntries(given) }])
          done.push(id)
        }
        if (about !== undefined) edits.push([['about'], about])
        const titled = done.length === 1 && done[0] !== '' ? `Describe ${titleOf(atlas, done[0])}` : done.length ? `Describe ${many(done.length, 'part')}` : 'Describe the project'
        const after = edits.length ? await write(desk, project, call, titled, edits, done.length === 1 ? { parts: done } : null) : null
        const left = after ? bareOf(after).length : 0
        return [after ? `${titled.replace('Describe', 'Described')}${about !== undefined && done.length ? ', and the project' : ''}.${left ? ` ${many(left, 'part')} left without a word.` : ' Every part has a word now.'}` : same, ...wrong].join('\n')
      }),

    set_layers: ({ layers }, call) =>
      desks.at(call, async (desk, project) => {
        const atlas = await atlasAt(desk, project)
        const { layers: old, parts: said } = desk.book.data
        const [made, place] = [[], new Map()]
        for (const { title, about, parts = [] } of layers) {
          const id = old.find((one) => one.title.toLowerCase() === title.toLowerCase())?.id ?? idFor(title, [...old, ...made])
          if (made.some((one) => one.id === id)) throw new Error(`Two layers are called ${title}.`)
          made.push({ id, title, ...(about && { about }) })
          for (const path of parts) {
            const part = partOf(atlas, path)
            if (part === '' || atlas.get(part).outside) throw new Error(`${path} can't be in a layer: only folders and files of the project can.`)
            const key = atlas.keyOf(part)
            if (place.has(key) && place.get(key) !== id) throw new Error(`${path} is in two layers. A folder in a layer takes all it holds with it, and a part of it may be in another by its own path.`)
            place.set(key, id)
          }
        }
        const edits = [[['layers'], made], ...Object.keys(said).filter((path) => said[path].layer && !place.has(path)).map((path) => [['parts', path, 'layer'], undefined]), ...[...place].map(([path, id]) => [['parts', path, 'layer'], id])]
        const after = await write(desk, project, call, made.length ? `Set ${many(made.length, 'layer')}` : 'Take the layers away', edits)
        if (!after) return same
        if (!made.length) return 'The layers are gone.'
        const none = after.root.parts.filter((id) => !after.get(id).outside && !after.under(id).some((path) => layerOf(after, path)))
        return [`${many(made.length, 'layer')}, from the top: ${made.map((one) => one.title).join(', ')}. Each may use those under it.`, against(after, (one) => !!one.layers, { it: 'them' }), none.length ? `In no layer: ${list(none.map((id) => nameOf(after, id)), 10)}.` : ''].filter(Boolean).join('\n')
      }),

    set_rule: ({ from, never, only, to, why, remove }, call) =>
      desks.at(call, async (desk, project) => {
        const atlas = await atlasAt(desk, project)
        const { rules } = desk.book.data
        if (remove) {
          const old = rules.find((one) => one.id === remove)
          if (!old) throw new Error(`There is no rule ${remove}. ${rules.length ? `The rules are ${rules.map((one) => one.id).join(', ')}.` : 'This project has none.'}`)
          await write(desk, project, call, 'Drop a rule', [[['rules', remove], undefined]])
          return `The rule is gone: ${wordsOf(atlas, ruleWords(atlas, old))}.`
        }
        const ways = [from && never, only && to].filter(Boolean)
        if (ways.length !== 1) throw new Error('Give from and never (from never uses never), or only and to (nothing but only uses to).')
        const said = never ? { from: namedOf(atlas, from), never: namedOf(atlas, never) } : { only: namedOf(atlas, only), to: namedOf(atlas, to) }
        const own = Object.values(said)
        if (own.includes('')) throw new Error('A rule is of parts, not of the whole project.')
        if (/^(system|package):/.test(own[0])) throw new Error('What is outside the project can only be what is used.')
        const known = rules.find((one) => Object.entries(said).every(([key, value]) => one[key] !== undefined && isSame(atlas, one[key], value)))
        const [one, two] = own.map((path) => titleOf(atlas, atlas.at(path) ?? path))
        const id = known?.id ?? idFor(never ? `${one} without ${two}` : `only ${one} ${two}`, rules)
        const rule = { id, ...said, ...((why ?? known?.why) && { why: why ?? known.why }) }
        const after = await write(desk, project, call, 'Make a rule', [[['rules', id], rule]])
        return after ? `The rule holds from now on (${id}): ${wordsOf(after, ruleWords(after, rule))}.\n${against(after, (one) => one.id === `rule ${id}`)}` : same
      }),

    set_flow: ({ id, title, about, steps, way, remove = false }, call) =>
      desks.at(call, async (desk, project) => {
        const atlas = await atlasAt(desk, project)
        const { flows } = desk.book.data
        const found = way && !remove ? keptOf(await wayFrom(desk, atlas, way)) : null
        title ??= found?.title
        const old = flows.find((one) => (id ? one.id === id : one.title.toLowerCase() === title?.toLowerCase()))
        if (id && !old) throw new Error(`There is no flow ${id}. ${flows.length ? `The flows are ${flows.map((one) => one.id).join(', ')}.` : 'Leave the id out to write the first one.'}`)
        if (remove) {
          if (!old) throw new Error('Say which flow to take away, by its id.')
          await write(desk, project, call, `Delete the flow ${old.title}`, [[['flows', old.id], undefined]])
          return `The flow ${old.title} is gone.`
        }
        if (!old && (!title || !(steps ?? found?.steps)?.length)) throw new Error('A new flow has a title and steps.')
        const made = steps ? [] : found?.steps
        const loose = []
        for (const [i, { from, to, says, where }] of (steps ?? []).entries()) {
          const one = { ...(from && { from: await endOf(desk, atlas, from) }), to: await endOf(desk, atlas, to), says, ...(where && { where }) }
          made.push(one)
          const [a, b] = [one.from, one.to].map((path) => path && atlas.at(path))
          // An answer goes back the way of its question, and what waits in a queue is fetched: either way will do.
          if (a && b && a !== b && !atlas.holds(a, b) && !atlas.holds(b, a) && !atlas.road(a, b) && !atlas.road(b, a)) loose.push(`${i + 1}. ${titleOf(atlas, a)} → ${titleOf(atlas, b)}`)
        }
        const flow = { ...old, id: old?.id ?? idFor(title, flows), title: title ?? old.title, ...((about ?? old?.about) && { about: about ?? old.about }), steps: made ?? old.steps }
        const after = await write(desk, project, call, `${old ? 'Change' : 'Write'} the flow ${flow.title}`, [[['flows', flow.id], flow]], { flow: flow.id, step: 0 })
        if (!after) return same
        return [`The flow ${quoted(flow.title)} (${flow.id}) has ${many(flow.steps.length, 'step')}; the user can play it on the map.`, ...(loose.length ? ['Nothing in the code joins the two ends of these steps directly. Name the part in between if there is one; if the way goes over something the code does not show, add_link says so:', ...loose] : [])].join('\n')
      }),

    add_link: ({ from, to, about, remove = false }, call) =>
      desks.at(call, async (desk, project) => {
        const atlas = await atlasAt(desk, project)
        const { links } = desk.book.data
        const [a, b] = [namedOf(atlas, from), namedOf(atlas, to)]
        const own = links.filter((one) => isSame(atlas, one.from, a) && isSame(atlas, one.to, b))
        const road = [partOf(atlas, a), partOf(atlas, b)]
        const names = road.map((part) => titleOf(atlas, part)).join(' → ')
        if (remove) {
          if (!own.length) throw new Error(`No link from ${from} to ${to} was written down. ${links.length ? `These were: ${links.map((one) => `${one.from} → ${one.to}`).join('; ')}.` : ''}`)
          await write(desk, project, call, `Take the link ${names} away`, [[['links'], links.filter((one) => !own.includes(one))]])
          return `The link ${names} is gone.`
        }
        if (!about) throw new Error('Say in about how the one reaches the other, since the code does not show it.')
        if (a === '' || b === '' || isSame(atlas, a, b)) throw new Error('A link joins two different parts.')
        const known = atlas.road(...road)
        const after = await write(desk, project, call, `Write down ${names}`, [[['links'], [...links.filter((one) => !own.includes(one)), { from: a, to: b, about }]]], { road })
        return after ? `The map shows ${names} as a dotted line, with your words.${known && !known.links.every((link) => link.kind === 'said') ? ' The code joined the two already, so it may not be needed: links tells how.' : ''}` : same
      }),

    explain: ({ title, text, ...asked }, call) =>
      desks.at(call, async (desk, project) => {
        const pair = await pairOf(desk, call, asked)
        const { compare } = await comparisonOf(desk, project, pair)
        const by = nameOfAI(call)
        const after = await write(desk, project, call, `Explain ${compare.title}`, [[['notes', noteKey(compare)], { ...(title && { title }), text, by }]], placeFor(compare))
        return after ? `The note stands over the changes of ${quoted(compare.title)}, for everybody who opens it, and goes along when it is copied into a pull request.` : same
      }),

    set_scan: ({ aliases = {}, hide = [], show = [] }, call) =>
      desks.at(call, async (desk, project) => {
        const before = await atlasAt(desk, project)
        const lost = (atlas) => findingsOf(atlas).find((one) => one.id === 'lost imports')?.at.length ?? 0
        const { hidden } = desk.book.data
        const clean = (path) => path.trim().replace(/^\.\/|\/+$/g, '')
        const wrong = [...hide.map(clean).filter((path) => before.at(path) === null && !hidden.includes(path)), ...Object.values(aliases).map(clean).filter((path) => path && before.at(path) === null && ![...before.after.files.keys()].some((one) => one.startsWith(`${path}/`)))]
        if (wrong.length) throw new Error(`The project has no ${wrong.join(', no ')}.`)
        const next = [...new Set([...hidden.filter((path) => !show.map(clean).includes(path)), ...hide.map(clean)])]
        const edits = [...Object.entries(aliases).map(([start, folder]) => [['aliases', start], folder ? clean(folder) : undefined]), ...(next.join() !== hidden.join() ? [[['hidden'], next]] : [])]
        if (!edits.length) throw new Error('Say what to change: aliases, hide or show.')
        const after = await write(desk, project, call, hide.length && !Object.keys(aliases).length ? `Take ${hide.length === 1 ? clean(hide[0]) : many(hide.length, 'folder')} off the map` : 'Change how the project is read', edits)
        if (!after) return same
        const [then, now] = [lost(before), lost(after)]
        return `The project is read anew: ${many(after.root.files, 'file')}, ${many(after.links.length, 'link')} (${many(before.links.length, 'link')} before).${then || now ? ` Imports that lead nowhere: ${now}, before it ${then}.` : ''}`
      }),

    accept: ({ finding, why, remove = false }, call) =>
      desks.at(call, async (desk, project) => {
        const atlas = await atlasAt(desk, project)
        const { accepted } = desk.book.data
        if (remove) {
          const id = Object.keys(accepted).find((one) => isKey(one, finding))
          if (!id) throw new Error(`${finding} is not among those that were accepted: ${Object.keys(accepted).map(keyFor).join('; ') || 'there are none'}.`)
          await write(desk, project, call, 'Take back an accepted finding', [[['accepted', id], undefined]])
          return 'It is told again from now on.'
        }
        const all = findingsOf(atlas, await desk.history())
        const one = all.find(({ id }) => isKey(id, finding))
        if (!one) throw new Error(`There is no finding ${finding}. Their keys are: ${list(all.map(({ id }) => keyFor(id)), 12) || 'none, all is well'}.`)
        if (!why?.trim()) throw new Error('Say why it may stay as it is: who reads the map later needs the reason.')
        await write(desk, project, call, 'Accept a finding', [[['accepted', one.id], why]])
        return `Accepted, with your reason: ${wordsOf(atlas, one.say)}. It is not told again.`
      }),

    undo: ({ steps = 1 }, call) =>
      desks.at(call, async (desk, project) => {
        const by = nameOfAI(call)
        const done = []
        while (done.length < steps) {
          const step = await desk.book.undo(by)
          if (!step) break
          done.push(step.title)
        }
        if (!done.length) {
          const last = desk.book.steps.list[desk.book.steps.at - 1]
          throw new Error(last ? `The last step, ${quoted(last.title)}, is ${last.by === 'You' ? 'the user’s' : `of ${last.by}`}, not yours: only they take it back.` : 'There is nothing to take back.')
        }
        call.bus.send({ topic: 'done', data: { project: project.id, by, title: `took back ${done.length > 1 ? many(done.length, 'step') : quoted(done[0])}`, where: null } }).catch(() => {})
        return `Taken back: ${done.map(quoted).join(', ')}.`
      }),
  }
  // With system a tool is asked of all repositories of the system that the project belongs to.
  const wide = (run) => ({ system, ...input } = {}, call) => run(input, system ? Object.assign(Object.create(call), { system }) : call)
  return Object.fromEntries(Object.entries(tools).map(([name, run]) => [name, plainly(wide(run))]))
}
