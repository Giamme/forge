// tools.js: what an AI can do with a project's architecture. Each tool is in forge-extension.json under its name, with
// what it takes; here is what it does. It reads the same model as the map, and what it writes goes to the same file, one
// step at a time, in the AI's name: the person sees each at once and can take it back.
import { idFor } from '../map/book.js'
import { placeOf, wordsOf } from '../map/compare.js'
import { search } from '../map/find.js'
import { LEVEL_TITLES, acceptedOf, findingsOf } from '../map/health.js'
import { many, titleOf } from '../map/names.js'
import { brokenRules, layerOf, ruleWords } from '../map/rules.js'
import { noteKey, placesOf } from '../map/told.js'
import { bareOf, changeWords, digestWords, foundWords, linkWords, list, nameOf, overviewWords, partWords } from '../map/words.js'
import { around, still } from '../view/picture.js'
import { known, learn } from '../view/pictures.js'
import { atlasAt, comparisonOf, isSame, namedOf, nearIn, openOf, pairOf, partOf, restIn } from './ask.js'

const MOST = 60_000 // characters of one answer
const PICTURE = { width: 1200, height: 800 }
const SHARP = 1.25
const SHOWN = 500 // ms the open page has to say that it shows what it was asked to

const cut = (text, how) => (text.length > MOST ? `${text.slice(0, MOST)}\n… cut here, ${text.length - MOST} characters more. ${how}` : text)
const quoted = (text) => `"${text}"`
// The history says what a step does, "Describe 4 parts", and the line over the open map who did it: "described 4 parts".
const DID = { Accept: 'accepted', Change: 'changed', Delete: 'deleted', Describe: 'described', Drop: 'dropped', Explain: 'explained', Make: 'made', Set: 'set', Take: 'took', Write: 'wrote' }
const did = (title) => title.replace(/^\w+/, (word) => DID[word] ?? word)
const compares = ({ run, task, branch, from, to }) => !!(run || task || branch || from || to)

// nameOfAI is who calls, as the map and its history name it. A shell only says that it is one.
const nameOfAI = ({ by }) => (!by || by.startsWith('forge dash') ? 'An AI in a terminal' : by)

// placeFor is a comparison as the page opens it: a run by its key, else the two versions. Its key says whether it is the
// one that is open there already.
const placeFor = ({ run, task, from, to, title, direct, ...compare }) => ({ key: noteKey(compare), ...(run ? { run, ...(task && { task }) } : { compare: { from, to, title, ...(direct && { direct }) } }) })

// toolsOf gives the handlers, by the tools' names. desks are the projects it works in (desks.js), picture makes a canvas
// a part of an answer (forge.picture), and shown answers whether an open page took in what it was sent, or with nothing
// to show whether one is open.
export function toolsOf(desks, { picture, shown }) {
  // write makes one step of some edits in the AI's name, and answers what the map says then.
  async function write(desk, project, call, title, edits, where = null) {
    const by = nameOfAI(call)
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

  return {
    // ---- reading

    overview: ({ path = '', depth, ref }, call) =>
      desks.at(call, async (desk, project) => {
        const atlas = await atlasAt(desk, project, ref)
        if (!atlas.root.files) return 'There is no code to map here yet. The map reads JavaScript, TypeScript, Go, Python, Rust, Java, C#, Ruby, PHP and twenty more.'
        const now = !ref || ref === 'now'
        const { branch, files = [] } = now ? (desk.last ?? {}) : {}
        const at = now ? `This is the project as it stands on the disk${branch ? `, on ${branch}` : ''}${files.length ? `, with ${many(files.length, 'file')} not committed` : ''}.` : `This is the project at ${ref}.`
        return cut(`${overviewWords(atlas, { of: partOf(atlas, path), depth })}\n\n${at}`, 'Ask for one folder, by path.')
      }),

    part: ({ path, ref }, call) =>
      desks.at(call, async (desk, project) => {
        let atlas = await atlasAt(desk, project, ref)
        const id = partOf(atlas, path)
        atlas = await nearIn(desk, project, atlas, [id])
        return cut(partWords(atlas, id, { most: 30, lines: 4, history: await desk.history() }), 'Ask for one of its parts.')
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
        return cut(changeWords(atlas, compare), 'Compare one task of it, or read one part of it.')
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
        if (quiet.length) out.push(`## Accepted\n${quiet.map(({ one, why }) => `- ${wordsOf(atlas, one.say)}: ${why || 'no reason given'} (${one.id})`).join('\n')}`)
        return cut(out.join('\n\n'), 'Ask for one kind.')
      }),

    selection: (_input, call) =>
      desks.at(call, async (desk, project) => {
        const [open, there] = await Promise.all([openOf(call), shown(call, { project: project.id }, SHOWN)])
        if (!open) return 'The user has not looked at the map of this project yet.'
        const looks = there ? 'The user' : 'The map is not open now. When it last was, the user'
        const { atlas, compare } = open.compare ? await comparisonOf(desk, project, open.compare) : { atlas: await atlasAt(desk, project, open.ref), compare: null }
        const out = [compare ? `${looks} ${there ? 'compares' : 'compared'} two versions, ${quoted(compare.title)}: ${compare.headline}. changes tells all of it.` : `${looks} ${there ? 'looks' : 'looked'} at the map ${open.ref === 'now' ? 'as the project stands now' : `at ${open.ref}`}.`]
        const parts = (open.parts ?? []).filter((id) => id !== '' && atlas.get(id))
        const change = compare?.changes.find((one) => one.id === open.change)
        const finding = open.finding && findingsOf(atlas, await desk.history()).find((one) => one.id === open.finding)
        const flow = open.flow && atlas.book.flows.find((one) => one.id === open.flow)
        if (open.road && atlas.road(...open.road)) out.push(`Picked: what one part uses of another.\n${linkWords(atlas, ...open.road)}`)
        else if (parts.length) out.push(`Picked: ${parts.map((id) => nameOf(atlas, id)).join(', ')}.`, ...parts.slice(0, 3).map((id) => partWords(atlas, id, { most: 12, lines: 2 })))
        else if (change) out.push(`Open is the change: ${wordsOf(atlas, change.say)}\n${placesOf(change.at).slice(0, 30).map((at) => `- ${at}`).join('\n')}`)
        else if (finding) out.push(`Open is the finding:\n${foundWords(atlas, finding, { most: 20 })}`)
        else if (flow) out.push(`Open is the flow ${quoted(flow.title)} (${flow.id}), at step ${(open.step ?? 0) + 1} of ${flow.steps?.length ?? 0}.`)
        else out.push(`Nothing is picked.${open.at ? ` In the middle of the map is ${nameOf(atlas, partOf(atlas, open.at))}.` : ''}`)
        return cut(out.join('\n\n'), 'Read one part.')
      }),

    look: ({ of, only, show = 'both', layers = false, lens = '', health = false, flow: name, step, open: asOpen = false, ref, ...asked }, call) =>
      desks.at(call, async (desk, project) => {
        const pair = asOpen ? (await openOf(call))?.compare : compares(asked) ? await pairOf(desk, call, asked) : null
        let { atlas, compare } = pair ? await comparisonOf(desk, project, pair) : { atlas: await atlasAt(desk, project, ref), compare: null }
        const some = (named) => [named].flat().map((one) => partOf(atlas, one))
        const flow = name ? atlas.book.flows.find((one) => one.id === name || one.title === name) : null
        if (name && !flow) throw new Error(`There is no flow ${name}. ${atlas.book.flows.length ? `The flows are ${atlas.book.flows.map((one) => one.id).join(', ')}.` : 'set_flow writes one.'}`)
        const parts = of ? some(of) : []
        atlas = await nearIn(desk, project, atlas, parts)
        const at = flow && step ? Math.min(step, flow.steps.length) - 1 : null
        const steps = (at === null ? (flow?.steps ?? []) : [flow.steps[at]]).flatMap(({ from, to }) => [from, to]).map((path) => path && atlas.at(path)).filter(Boolean)
        const files = parts.length > 0 && parts.every((id) => atlas.get(id).kind === 'file')
        const place = files ? around(atlas, parts) : parts.length ? parts : steps.length ? around(atlas, steps) : [compare ? placeOf(atlas) : '']
        const history = lens || health ? await desk.history() : null
        await learn(desk.book.data)
        const canvas = still(document.createElement('canvas'), atlas, { size: PICTURE, scale: SHARP, of: place, only: only ? some(only) : null, changes: compare ? show : '', layers, lens, health, history, flow, step: at, parts: files ? parts : [], ground: 'desk' })
        const where = place.length === 1 && place[0] === '' ? 'the whole project' : list(place.map((id) => nameOf(atlas, id)), 4)
        const said = at === null ? '' : `, step ${at + 1} of ${flow.steps.length}, ${quoted(flow.steps[at].says ?? '')}`
        const what = only ? `${list(some(only).map((id) => nameOf(atlas, id)), 6)}, by ${some(only).length === 1 ? 'itself' : 'themselves'}` : flow ? `The flow ${quoted(flow.title)}${said}, on ${where}` : files ? `${list(parts.map((id) => nameOf(atlas, id)), 4)} in ${where}` : where.replace(/^the/, 'The')
        const keys = [
          flow && `the numbers are its steps${at === null ? '' : ', and what the step joins is bright'}`,
          files && 'blue is what it uses, orange what uses it',
          compare && `it compares two versions, ${quoted(compare.title)}: green is new, a broken red line is gone, a dot is changed inside, and ! goes against a rule, the layers, or closes a circle`,
          layers && (atlas.book.layers.length ? 'the rows are the layers, from the top' : 'this project has no layers yet, so it is drawn by folders'),
          health && 'a red dot is to be mended first, an amber one is worth a look, a grey one good to know, and a red line is what a circle or a broken rule is made of',
          lens && LENSES[lens],
          'an arrow leads from a part to what it uses, thicker for more, broken where it is called over an address, dotted where it was only written on the map',
        ].filter(Boolean)
        return { content: [`${what}. In the picture ${keys.join('; ')}.`, await picture(canvas)] }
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

    set_flow: ({ id, title, about, steps, remove = false }, call) =>
      desks.at(call, async (desk, project) => {
        const atlas = await atlasAt(desk, project)
        const { flows } = desk.book.data
        const old = flows.find((one) => (id ? one.id === id : one.title.toLowerCase() === title?.toLowerCase()))
        if (id && !old) throw new Error(`There is no flow ${id}. ${flows.length ? `The flows are ${flows.map((one) => one.id).join(', ')}.` : 'Leave the id out to write the first one.'}`)
        if (remove) {
          if (!old) throw new Error('Say which flow to take away, by its id.')
          await write(desk, project, call, `Delete the flow ${old.title}`, [[['flows', old.id], undefined]])
          return `The flow ${old.title} is gone.`
        }
        if (!old && (!title || !steps?.length)) throw new Error('A new flow has a title and steps.')
        const loose = []
        const made = steps?.map((step, i) => {
          const one = { ...(step.from && { from: namedOf(atlas, step.from) }), to: namedOf(atlas, step.to), says: step.says, ...(step.where && { where: step.where }) }
          const [a, b] = [one.from, one.to].map((path) => path && atlas.at(path))
          // An answer goes back the way of its question, and what waits in a queue is fetched: either way will do.
          if (a && b && a !== b && !atlas.holds(a, b) && !atlas.holds(b, a) && !atlas.road(a, b) && !atlas.road(b, a)) loose.push(`${i + 1}. ${titleOf(atlas, a)} → ${titleOf(atlas, b)}`)
          return one
        })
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
          if (!(finding in accepted)) throw new Error(`${finding} is not among those that were accepted: ${Object.keys(accepted).join('; ') || 'there are none'}.`)
          await write(desk, project, call, 'Take back an accepted finding', [[['accepted', finding], undefined]])
          return 'It is told again from now on.'
        }
        const all = findingsOf(atlas, await desk.history())
        const one = all.find(({ id }) => id === finding)
        if (!one) throw new Error(`There is no finding ${finding}. Their keys are: ${list(all.map(({ id }) => id), 12) || 'none, all is well'}.`)
        if (!why?.trim()) throw new Error('Say why it may stay as it is: who reads the map later needs the reason.')
        await write(desk, project, call, 'Accept a finding', [[['accepted', finding], why]])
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

    show: ({ parts = [], link, file, finding, flow, step = 1, open: asOpen = false, say, ...asked }, call) =>
      desks.at(call, async (desk, project) => {
        const pair = asOpen ? (await openOf(call))?.compare : compares(asked) ? await pairOf(desk, call, asked) : null
        const { atlas, compare: two } = pair ? await comparisonOf(desk, project, pair) : { atlas: await atlasAt(desk, project), compare: null }
        const where = two ? placeFor(two) : {}
        if (link) {
          const road = [partOf(atlas, link.from), partOf(atlas, link.to)]
          if (!atlas.road(...road)) throw new Error(`${nameOf(atlas, road[0])} does not use ${nameOf(atlas, road[1])}: links tells how they are joined.`)
          where.road = road
        } else if (parts.length) where.parts = parts.map((path) => partOf(atlas, path))
        if (file) {
          if (atlas.at(file.replace(/(:\d+)+$/, '')) === null) partOf(atlas, file) // says what is near
          where.file = file
        }
        if (finding) {
          if (!findingsOf(atlas, await desk.history()).some((one) => one.id === finding)) throw new Error(`There is no finding ${finding}: health tells them with their keys.`)
          where.found = finding
        }
        if (flow) {
          const one = atlas.book.flows.find((own) => own.id === flow || own.title === flow)
          if (!one) throw new Error(`There is no flow ${flow}.`)
          Object.assign(where, { flow: one.id, step: Math.min(step, one.steps?.length ?? 1) - 1 })
        }
        if (!Object.keys(where).length) throw new Error('Say what to show: parts, a link, a file, a finding, a flow, or a comparison.')
        const by = nameOfAI(call)
        const what = [
          where.road && where.road.map((id) => titleOf(atlas, id)).join(' → '),
          where.parts && list(where.parts.map((id) => titleOf(atlas, id)), 3),
          file?.split('/').pop(),
          where.flow && `step ${where.step + 1} of ${quoted(atlas.book.flows.find((one) => one.id === where.flow).title)}`,
          where.found && 'what is to be mended',
          two?.title,
        ].find(Boolean)
        const title = say ?? `shows ${what}`
        if (await shown(call, { project: project.id, by, title, where }, SHOWN)) return 'It is on the user’s map now.'
        await call.ui.open({ panel: 'map', context: where })
        return 'The map is not open: the user has a key in the app that opens it there.'
      }),
  }
}

const LENSES = {
  language: 'the colours are the languages',
  busy: 'the warmer a part, the more often it changed in the last commits',
  tests: 'green is what a test comes to by the links, red what none does',
  layer: 'the colours are the layers',
}
