// tools.js: what an AI can do with the project's models. Each tool is in forge-extension.json under its name, with what
// it takes; here is what it does. A tool that changes something makes one step of it, in the AI's name, which the
// person sees at once and can take back; it answers what stands where now, what the check newly finds, and a picture.
import { MOTIONS, amountFor, motionFor } from '../anim/motions.js'
import * as acts from '../doc/acts.js'
import * as edit from '../doc/edit.js'
import { FILES, baseOf, folderOf, placeOf, slugOf, titleOf, wordsOf } from '../doc/library.js'
import { EMPTY, find, kindOf, namesOf, readScene, walk } from '../doc/scene.js'
import { saidIn } from '../doc/refs.js'
import { FOLDER } from '../doc/steps.js'
import { take } from '../doc/take.js'
import { boxCentre, boxSize, distance, isNothing, sub } from '../geo/vec.js'
import { modelFrom, splits, unpack } from '../in/apart.js'
import { bodiesOf } from '../in/drawing.js'
import { partsOf } from '../in/files.js'
import { glbOf, stlOf } from '../out/glb.js'
import { stampFor } from '../out/stamp.js'
import { STARTERS } from '../starter/list.js'
import { meshTools } from './mesh.js'
import { paintTools } from './paint.js'
import { rigTools } from './rig.js'
import { sculptTools } from './sculpt.js'
import { sightTools } from './sight.js'
import { filmed, momentsOf, secondsOf } from '../view/film.js'
import { picturesOf } from '../view/pictures.js'
import { Space, beside, goBy, pointOf, turnBy } from './place.js'
import { momentsFor, roomFor, sheet, sideFor, sidesFor, timesOf } from './look.js'
import { TOPICS, boxSay, broughtSay, clipSay, copiesSay, count, headOf, jsonOf, lineOf, listed, lookSay, outline, plain, point, quoted, sizeSay, worldSay } from './words.js'

const MOST = 60_000 // characters of one answer
const LINES = 14 // objects told of after a change
const JPEG = { type: 'image/jpeg', quality: 0.88 }
const FRAMES = 6 // moments of a movement on one sheet
const WIDEST = 1000 // pixels of a picture that moves

// craft is one of the Modeller's skills, for an AI that does not have them: beside what a model may say, how it is made
// well.
export const CRAFT = ['build', 'looks', 'motion']
async function craft(name) {
  const answer = await fetch(new URL(`../skills/${name}/SKILL.md`, import.meta.url))
  return (await answer.text()).replace(/^---\r?\n[\s\S]*?\n---\r?\n/, '').trim()
}

const cut = (text, how) => (text.length > MOST ? `${text.slice(0, MOST)}\n… cut here, ${text.length - MOST} characters more. ${how}` : text)
const called = (names) => (names.length === 1 ? names[0] : names.length === 2 ? names.join(' and ') : `${names[0]} and ${names.length - 1} more`)
const sized = (n) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
const tried = (work) => work.catch((error) => ({ wrong: error.message }))

// toolsOf gives the handlers, by the tools' names. desk is where the projects' models lie (desk.js); picture makes a
// canvas a part of an answer (forge.picture); starter reads one of the models that a new one can begin as; and
// shown(call, what) has an open page bring something before the person, and says whether one did (~kit/show.js).
export function toolsOf(desk, { picture, starter, shown }) {
  // ---- what is told

  const seen = async (lines, canvas) => {
    const text = lines.flat().filter(Boolean).join('\n')
    return canvas ? { content: [text, await picture(canvas, JPEG)] } : text
  }

  // taken is a sheet of pictures of a scene, or null where there is no WebGL to take them with.
  async function taken({ painter, builder, pictures, coats }, scene, shots, how) {
    if (!painter) return null
    await pictures.ready(scene)
    await coats.ready(scene)
    return sheet({ painter, builder, pictures }, scene, shots, how)
  }
  const blind = (bench) => (bench.painter ? '' : 'There is no picture: this window has no WebGL.')

  // tell answers a change of a model: what is there now, what the check newly says, and how it looks. shots are the
  // pictures; without them it is all of it, and what changed from nearer where that is a small part.
  async function tell(bench, doc, done, { head = [], look = true, shots = null, how = {} } = {}) {
    const { scene } = doc
    const at = bench.measured(scene)
    const space = bench.space(doc)
    const names = done?.names.filter((name) => find(scene, name)) ?? []
    const lines = [head, headOf(doc.name, scene, at)].flat()
    lines.push(...names.slice(0, LINES).map((name) => `- ${lineOf(find(scene, name).object, space.where(name))}`))
    if (names.length > LINES) lines.push(`… and ${names.length - LINES} more: read says where they are`)
    const all = bench.found(scene)
    if (done?.fresh.length) lines.push('The check says:', ...done.fresh.map((one) => `- ${one.say}`))
    const older = all.length - (done?.fresh.length ?? 0)
    if (older > 0) lines.push(`The check still finds ${count(older, 'thing')} from before.`)
    if (!look) return seen(lines, null)
    return seen([...lines, blind(bench)], await taken(bench, scene, shots ?? around(space, scene, names, at), how))
  }

  // around are two pictures: all of it from a corner, and what changed from nearer; or, where that is most of it, all of
  // it from the front.
  function around(space, scene, names, { box }) {
    const corner = { turn: 34, lift: 22 }
    const near = names.length ? space.around(names) : null
    const small = near && !isNothing(near) && Math.max(...boxSize(near)) < Math.max(...boxSize(box)) * 0.45
    return small ? [{ caption: 'from a corner', view: corner }, { caption: `nearer: ${called(names)}`, view: corner, fit: names }] : [{ caption: 'from a corner', view: corner }, { caption: 'front', view: { turn: 0, lift: 6 } }]
  }

  const nothing = 'Nothing changed: it was so already.'

  // moving are the pictures of a clip, from the side that shows best how its objects move.
  function moving(bench, scene, clip, view) {
    const times = timesOf(scene.clips[clip], FRAMES)
    return momentsFor(clip, times, view ?? sideFor(scene, bench.builder, clip, times))
  }

  // names of an input, each of them in the scene; one that is not says what there is.
  const known = (scene, names) => names.map((name) => edit.need(scene, String(name)).object.name)

  // ---- new models

  // begun is what a new model begins as: { scene, left, files }: a starter, another model, the parts of a 3D file, or nothing.
  // left is what of a file does not come along, and files are the pictures of its materials, which go into the folder `into`.
  async function begun(bench, from, into) {
    if (from === undefined) return { scene: EMPTY }
    const id = String(from).trim().toLowerCase()
    if (STARTERS.some((one) => one.id === id)) return { scene: await starter(id) }
    if (FILES.some((kind) => id.endsWith(`.${kind}`))) return modelFrom(bench.shelf, bench.file(from, FILES), into)
    const { scene } = await bench.doc(from, { reads: true })
    return { scene }
  }

  // pickedSay is what the person has picked in what they look at, and how they look at it.
  function pickedSay(bench, doc) {
    const { picked } = bench
    const { scene } = doc
    const space = bench.space(doc)
    const names = (picked.picked ?? []).filter((name) => find(scene, name))
    const lines = []
    if (names.length) lines.push(`Picked in it${picked.many > names.length ? `, the first ${names.length} of ${picked.many}` : ''}:`, ...names.slice(0, 20).map((name) => `- ${lineOf(find(scene, name).object, space.where(name))}`), ...(names.length <= 3 ? [jsonOf(names.map((name) => find(scene, name).object))] : []))
    else lines.push('Nothing in it is picked.')
    if (picked.look && scene.materials[picked.look]) lines.push(`The material ${picked.look} is open: ${lookSay(scene, picked.look)}`)
    if (picked.clip && scene.clips[picked.clip]) lines.push(`The clip ${clipSay(picked.clip, scene.clips[picked.clip])} is open at ${plain(picked.time ?? 0)} s.`)
    if (picked.view) lines.push(`They look at it from turn ${plain(picked.view.turn)}, lift ${plain(picked.view.lift)}: look with the view "user" shows it.`)
    return lines
  }

  // What the tools of a kind of their own work with (mesh.js, sculpt.js, paint.js, rig.js, sight.js).
  const kit = { desk, seen, taken, blind, tell, known, nothing, moving, clipIn, called }

  return {
    ...meshTools(kit),
    ...sculptTools(kit),
    ...paintTools(kit),
    ...rigTools(kit),
    ...sightTools(kit),

    // ---- reading

    models(_input, call) {
      return desk.on(call, async (bench) => {
        const { library, picked } = bench
        const lines = []
        if (!library.models.length) lines.push(`This project has no models yet. create makes one, in ${FOLDER}/.`)
        else {
          lines.push(`${count(library.models.length, 'model')}:`)
          for (const model of library.models.slice(0, 40)) {
            const { text, scene, wrong } = await tried(library.bytes(model.file).then((bytes) => new TextDecoder().decode(bytes)).then((text) => ({ text, ...readScene(text) })))
            const own = library.exports(model).map((file) => `; ${file.path}, ${sized(file.size)}${library.isCopy(file) ? ', a copy that somebody made' : ''}${text && library.isOlder(file, text) ? ', made before the model was changed' : ''}`)
            lines.push(`- ${wrong ? `${model.name}: does not read, ${wrong}` : headOf(model.name, scene)}${own.join('')}${picked?.open === model.path ? '; the user has it open' : ''}`)
          }
          if (library.models.length > 40) lines.push(`… and ${listed(library.models.slice(40).map((one) => one.name), 200)}`)
        }
        const { others } = library
        if (others.length) lines.push(`${count(others.length, '3D file')} beside them, which look and read take by their path, and bring puts into a model: ${listed(others.map((one) => `${one.path} (${sized(one.size)})`), 30)}`)
        if (library.late) lines.push('This project takes long to look through: some of its 3D files may be missing here. Those are taken by their path as well.')
        lines.push(`A new one can begin as ${STARTERS.map((one) => one.id).join(', ')}, or empty.`)
        return cut(lines.join('\n'), '')
      })
    },

    read({ model, objects, as = 'outline', depth }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model, { reads: true, broken: as === 'file', files: true })
        const { scene } = doc
        if (as === 'file') return cut(doc.text, 'Read some objects as json.')
        const picked = objects?.length ? known(scene, objects).map((name) => find(scene, name).object) : null
        if (as === 'json') return cut(jsonOf(picked ?? scene.objects), 'Name some objects.')
        if (as === 'materials') {
          const own = Object.keys(scene.materials).map((name) => `- ${lookSay(scene, name)}`)
          const brought = broughtSay(scene, (object) => bench.builder.of(object, scene)?.looks)
          return cut([worldSay(scene.world), own.length ? 'Its materials:' : 'It has no materials of its own.', ...own, ...(brought.length ? ['From its 3D files, on what has no material of the scene:', ...brought.map((one) => `- ${one}`)] : [])].join('\n'), '')
        }
        if (as === 'clips') return cut(Object.entries(scene.clips).flatMap(([name, clip]) => [clipSay(name, clip), JSON.stringify(clip.tracks)]).join('\n') || 'Nothing moves in it yet: motion and animate make a clip.', '')
        const space = bench.space(doc)
        const lines = outline(picked ?? scene.objects, space.where, { depth })
        if (picked) return cut(lines.join('\n'), 'Name fewer objects.')
        return cut(
          [
            headOf(doc.name, scene, bench.measured(scene)),
            ...(doc.file ? ['This is a 3D file as it is: create makes a model of its parts with from, and bring puts it into one.', ...leftSay(doc.left)] : [scene.about ?? '', worldSay(scene.world)]),
            ...(lines.length ? lines : ['It is empty: add puts something in.']),
            Object.keys(scene.materials).length ? `Materials: ${Object.keys(scene.materials).map((name) => lookSay(scene, name)).join(' | ')}` : '',
            ...Object.entries(scene.clips).map(([name, clip]) => `Clip ${clipSay(name, clip)}`),
            doc.problems.length ? `Left out when it was read: ${doc.problems.slice(0, 8).map(({ where, message }) => `${where}: ${message}`).join('; ')}` : '',
          ].filter(Boolean).join('\n'),
          'Read some objects by name.',
        )
      })
    },

    guide({ about = 'objects' }) {
      return TOPICS[about]?.().join('\n') ?? craft(about)
    },

    selection(_input, call) {
      return desk.on(call, async (bench) => {
        const { picked, library } = bench
        if (picked?.open) {
          const model = library.model(picked.open)
          if (!model) return `The user had ${picked.open} open, which is not there any more.`
          const doc = await bench.doc(model.path, { reads: true })
          return cut([`The user has a model open. ${headOf(doc.name, doc.scene, bench.measured(doc.scene))}`, ...pickedSay(bench, doc)].join('\n'), 'Read one of them by name.')
        }
        if (picked?.place === 'file') {
          if (!library.file(picked.file)) return `The user looked at ${picked.file}, which is not there any more.`
          const doc = await bench.fileDoc(picked.file)
          return cut([`The user looks at a 3D file of the project, not at a model. ${headOf(doc.name, doc.scene, bench.measured(doc.scene))}`, ...leftSay(doc.left), ...pickedSay(bench, doc), 'To change it, make a model of its parts: create, with from.'].join('\n'), 'Read one of them by name.')
        }
        if (picked?.place === 'run') {
          const own = library.model(picked.model)
          return `The user looks at the model ${picked.model} as it was ${picked.side} the run ${quoted(picked.run)}, which nobody changes. ${picked.picked?.length ? `Picked in it: ${listed(picked.picked)}. ` : ''}${own ? `The project's own file is the model ${own.name}, and may say something else.` : 'The project itself has no such model now.'}`
        }
        const marked = (picked?.marked ?? []).map((path) => library.model(path)?.name ?? library.file(path)?.path).filter(Boolean)
        return marked.length ? `No model is open. Marked among the models: ${listed(marked, 60)}` : 'The user has no model open and none marked.'
      })
    },

    look({ model, views, turn, lift, objects, only = false, names = false, mode, clip, times, grid = false }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model, { reads: true, files: true })
        const { scene } = doc
        if (!bench.painter) return blind(bench)
        const fit = objects?.length ? known(scene, objects) : null
        const free = turn !== undefined || lift !== undefined ? { turn: turn ?? 34, lift: lift ?? 22 } : null
        const person = bench.person(doc)?.view ?? null
        const said = clip === undefined ? null : clipIn(scene, clip)
        let shots
        if (said) {
          const moments = times?.length ? times : timesOf(scene.clips[said], FRAMES)
          const side = free ?? (views?.length ? sidesFor(scene, views.slice(0, 1), { user: person })[0].view : sideFor(scene, bench.builder, said, moments))
          shots = momentsFor(said, moments, side)
        } else {
          shots = views?.length ? sidesFor(scene, views, { user: person }) : free ? [] : sidesFor(scene, names ? ['corner'] : fit ? ['corner', 'front'] : ['corner', 'front', 'right', 'top'])
          if (free) shots.push({ caption: `turn ${plain(free.turn)}, lift ${plain(free.lift)}`, view: free })
        }
        const space = bench.space(doc)
        const lines = [headOf(doc.name, scene, bench.measured(scene))]
        if (fit) lines.push(...fit.map((name) => `- ${lineOf(find(scene, name).object, space.where(name))}`))
        if (said) lines.push(`Clip ${clipSay(said, scene.clips[said])}`)
        return seen(lines, await taken(bench, scene, shots, { mode, fit, only, names, grid }))
      })
    },

    measure({ model, objects }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model, { reads: true, files: true })
        const names = known(doc.scene, objects)
        const space = bench.space(doc)
        const lines = names.map((name) => {
          const { box, pivot } = space.where(name)
          return `${name}: ${isNothing(box) ? 'no body' : `${sizeSay(boxSize(box))}, ${boxSay(box)}, its middle at ${point(boxCentre(box))}`}, it turns about ${point(pivot)}`
        })
        const pairs = names.flatMap((one, i) => names.slice(i + 1).map((other) => [one, other])).slice(0, 15)
        for (const [one, other] of pairs) {
          const [a, b] = [space.around([one]), space.around([other])]
          if (isNothing(a) || isNothing(b)) {
            lines.push(`${one} and ${other}: ${plain(distance(space.pivot(one), space.pivot(other)))} m from place to place`)
            continue
          }
          const gap = space.gap(one, other)
          const middles = `from the middle of ${one} to that of ${other} it is ${point(sub(boxCentre(b), boxCentre(a)))}`
          if (gap.far < 1e-5) lines.push(`${one} and ${other} touch or run into one another; ${middles}`)
          else if (gap.inside) lines.push(`${gap.inside === 'one' ? one : other} lies inside ${gap.inside === 'one' ? other : one}, ${plain(gap.far)} m below its surface; ${middles}`)
          else lines.push(`${one} and ${other} are ${plain(gap.far)} m apart${gap.from ? `, between ${point(gap.from)} and ${point(gap.to)}` : ''}; ${middles}`)
        }
        return lines.join('\n')
      })
    },

    check({ model }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model, { reads: true, files: true })
        const found = bench.found(doc.scene)
        if (!found.length) return `${doc.name} is fine: the check finds nothing. It does not see how it looks: look does.`
        return [`${doc.name}: ${count(found.length, 'thing')} to look at. Some of it may be meant.`, ...found.map((one) => `- ${one.say}`)].join('\n')
      })
    },

    // ---- new models, new objects

    create({ name, title, about, objects = [], materials, clips, world, from, replace = false, look = true }, call) {
      return desk.on(call, async (bench) => {
        const there = replace ? bench.library.find(name) : null
        const { scene: base, left, files = [] } = await begun(bench, from, there?.path ?? acts.NEW)
        const made = take(edit.worded(base, { title, ...(about === undefined ? {} : { about }) }), { objects, materials, clips }, { strict: true })
        const scene = world ? edit.changeWorld(made.scene, world) : made.scene
        if (there) {
          const doc = await bench.doc(there.path, { broken: true })
          if (doc.problem) {
            if (files.length) await bench.act((on, by) => acts.put(on, files, by, `Pictures of ${there.name}`))
            await bench.act((on, by) => acts.rewrite(on, there.path, scene, by, `Write ${there.name} anew`))
            await doc.follow()
          } else await doc.change(`Write ${there.name} anew`, bench.by, () => acts.titled(scene, there.path), { files })
        } else bench.last.set(bench.by, await bench.act((on, by) => acts.create(on, name, scene, by, undefined, files)))
        const doc = await bench.doc(there?.path ?? bench.last.get(bench.by))
        bench.tell(there ? `Write ${doc.name} anew` : `New model: ${doc.name}`, { path: doc.folder, show: true })
        const head = there ? `${doc.name} is written anew. undo brings back what was there.` : `${doc.path} is there now.${slugOf(name) !== doc.name ? ` There was a model of that name: this one is ${doc.name}. replace true writes over one.` : ''}`
        return tell(bench, doc, { names: [], fresh: bench.found(doc.scene) }, { head: [head, ...(left ? looksSay(Object.keys(base.materials)) : []), ...leftSay(left), ...takenSay(made)], look })
      })
    },

    add({ model, objects, materials, clips, into, before, after, look = true }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        let made
        const done = await bench.change(doc, `Add ${called(objects.map((one) => one?.name ?? one?.shape ?? 'an object'))}`, (scene) => {
          made = take(scene, { objects, materials, clips }, { where: { into: into ?? null, before, after }, strict: true })
          return made.scene
        }, { names: () => made.objects.map((one) => one.name) }) // prettier-ignore
        return tell(bench, doc, done, { head: takenSay(made), look })
      })
    },

    // ---- changing what is there

    change({ model, objects, look = true }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        const names = known(doc.scene, objects.map(({ name }) => name))
        const done = await bench.change(doc, `Change ${called(names)}`, (scene) => {
          const wrong = []
          const next = objects.reduce((out, { name, ...fields }, i) => {
            try {
              return edit.change(out, names[i], fields)
            } catch (error) {
              if (!(error instanceof edit.Cannot)) throw error
              wrong.push(error.message.startsWith(name) ? error.message : `${name}: ${error.message}`)
              return out
            }
          }, scene)
          if (wrong.length) throw new edit.Cannot(`Nothing was changed. ${wrong.join('; ')}`)
          return next
        }, { names: () => names }) // prettier-ignore
        return done ? tell(bench, doc, done, { look }) : nothing
      })
    },

    place({ model, objects, turn, about, beside: target, side = 'top', gap = 0, align = 'center', to, point: at = 'bottom', by, ground = false, look = true }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        const names = edit.outermost(doc.scene, known(doc.scene, objects))
        if (!turn && target === undefined && !to && !by && !ground) throw new Error('Say how they go: by, to, beside, turn or ground.')
        const notes = []
        const done = await bench.change(doc, `${turn && !to && !by && target === undefined ? 'Turn' : 'Place'} ${called(names)}`, (scene) => {
          let next = scene
          const space = () => new Space(next, bench.builder)
          const own = () => {
            const box = space().around(names)
            return isNothing(box) ? { min: space().pivot(names[0]), max: space().pivot(names[0]) } : box
          }
          if (turn) {
            const middle = about === undefined ? boxCentre(own()) : Array.isArray(about) ? about : space().pivot(known(next, [about])[0])
            next = turnBy(next, names, turn, middle)
          }
          if (target !== undefined) {
            const [other] = known(next, [target])
            const found = beside(space(), names, other, { side, gap, align })
            if (!found.met) notes.push(`Nothing of ${other} is on their way there, so they do not touch it: they stand level with its ${side}.`)
            next = goBy(next, names, found.by)
          }
          if (to) next = goBy(next, names, sub(to, pointOf(own(), at)))
          if (by) next = goBy(next, names, by)
          if (ground) next = goBy(next, names, [0, -own().min[1], 0])
          return next
        }, { names: () => names }) // prettier-ignore
        return done ? tell(bench, doc, done, { head: notes, look }) : nothing
      })
    },

    group({ model, objects, name, join, blend, detail, material, pivot, look = true }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        const names = known(doc.scene, objects)
        const alone = names.length === 1 && ['group', 'join'].includes(kindOf(find(doc.scene, names[0]).object)) && (join !== undefined || pivot !== undefined || name === undefined)
        const fields = Object.fromEntries(Object.entries({ join: join === 'none' ? null : join, blend, detail, material }).filter(([, value]) => value !== undefined))
        const word = { union: 'Join', subtract: 'Cut', intersect: 'Overlap of', hull: 'Wrap' }[join] ?? 'Group'
        let own = names[0]
        const done = await bench.change(doc, `${word} ${called(names)}`, (scene) => {
          const middle = (of) => {
            if (pivot === undefined) return null
            return Array.isArray(pivot) ? pivot : pointOf(new Space(of, bench.builder).around(names), pivot)
          }
          // One that is a group already becomes a join, or gets another pivot.
          if (alone) {
            const next = Object.keys(fields).length || name !== undefined ? edit.change(scene, own, { ...fields, ...(name === undefined ? {} : { name }) }) : scene
            if (name !== undefined) own = [...namesOf(next)].find((one) => !namesOf(scene).has(one)) ?? own
            return pivot === undefined ? next : edit.repivot(next, own, middle(scene))
          }
          const { material: worn, ...rest } = fields
          const made = edit.group(scene, names, { name: name ?? { union: 'Joined', subtract: 'Cut', intersect: 'Shared', hull: 'Wrapped' }[join] ?? 'Group', pivot: middle(scene) ?? pointOf(new Space(scene, bench.builder).around(names)), ...Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== null)) })
          own = made.name
          return worn === undefined ? made.scene : edit.paint(made.scene, [own], worn)
        }, { names: () => [own] }) // prettier-ignore
        return done ? tell(bench, doc, done, { look }) : nothing
      })
    },

    ungroup({ model, object, look = true }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        const [name] = known(doc.scene, [object])
        const notes = []
        let came = []
        const files = []
        const done = await bench.change(doc, `Take ${name} apart`, async (scene) => {
          const { object: one } = find(scene, name)
          if (one.repeat || one.mirror) {
            const made = edit.separate(scene, name)
            came = [made.name]
            return made.scene
          }
          if (one.shape === 'file') {
            const made = await unpack(bench.shelf, scene, name, doc.folder)
            files.push(...made.files)
            came = made.names
            notes.push(...apartSay(name, made))
            return made.scene
          }
          const made = edit.ungroup(scene, name)
          came = made.names
          return made.scene
        }, { names: () => came, files }) // prettier-ignore
        return tell(bench, doc, done, { head: [`${name} is taken apart: ${listed(came)}.`, ...notes], look })
      })
    },

    reparent({ model, objects, into, before, after, look = false }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        const names = known(doc.scene, objects)
        const where = { into: into ? known(doc.scene, [into])[0] : null, before: before && known(doc.scene, [before])[0], after: after && known(doc.scene, [after])[0] }
        const done = await bench.change(doc, `Move ${called(names)} ${where.into ? `into ${where.into}` : where.before || where.after ? 'in the list' : 'out of its group'}`, (scene) => edit.move(scene, names, where), { names: () => names })
        return done ? tell(bench, doc, done, { look }) : nothing
      })
    },

    copy({ model, objects, by, count: many = 1, to_model: other, look = true }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        const names = edit.outermost(doc.scene, known(doc.scene, objects))
        if (other !== undefined) {
          const part = { objects: names.map((name) => find(doc.scene, name).object), materials: looksOf(doc.scene, names) }
          const to = await bench.doc(other)
          let made
          const done = await bench.change(to, `Copy ${called(names)} from ${doc.name}`, (scene) => {
            made = take(scene, part, {})
            return by ? goBy(made.scene, made.objects.map((one) => one.name), by) : made.scene
          }, { names: () => made.objects.map((one) => one.name) }) // prettier-ignore
          return tell(bench, to, done, { head: takenSay(made), look })
        }
        const fresh = []
        const done = await bench.change(doc, `Copy ${called(names)}`, (scene) => {
          let next = scene
          let last = names
          for (let i = 0; i < many; i++) {
            const made = edit.duplicate(next, last)
            next = by ? goBy(made.scene, made.names, by) : made.scene
            last = made.names
            fresh.push(...made.names)
          }
          return next
        }, { names: () => fresh }) // prettier-ignore
        return tell(bench, doc, done, { look })
      })
    },

    remove({ model, objects = [], materials = [], clips = [], whole = false, look = false }, call) {
      return desk.on(call, async (bench) => {
        if (whole) {
          const { path, name } = bench.model(model)
          await bench.act((on, by) => acts.remove(on, [path], by))
          bench.last.delete(bench.by)
          bench.tell(`Delete ${name}`)
          return `${name} is deleted, with all in its folder. undo brings it back.`
        }
        if (!objects.length && !materials.length && !clips.length) throw new Error('Say what goes: objects, materials or clips; whole true deletes the model.')
        const doc = await bench.doc(model)
        const names = known(doc.scene, objects)
        const done = await bench.change(doc, `Delete ${called([...names, ...materials, ...clips])}`, (scene) => {
          const less = edit.remove(scene, names)
          const plainer = materials.reduce((out, name) => edit.removeLook(out, name), less)
          return clips.reduce((out, name) => edit.removeClip(out, clipIn(out, name)), plainer)
        })
        return tell(bench, doc, done, { head: `Gone: ${listed([...names, ...materials, ...clips], 30)}. undo brings ${names.length + materials.length + clips.length === 1 ? 'it' : 'them'} back.`, look })
      })
    },

    rename({ model, what = 'object', from, to }, call) {
      return desk.on(call, async (bench) => {
        if (what === 'model') {
          const { path, name } = bench.model(model ?? from)
          const now = await bench.act((on, by) => acts.rename(on, path, to, by))
          bench.last.set(bench.by, now)
          bench.tell(`Rename ${name} to ${baseOf(now)}`, { path: now })
          return `${name} is ${baseOf(now)} now: ${now}/scene.json.`
        }
        if (from === undefined) throw new Error(`Say from: the ${what} that gets another name.`)
        const doc = await bench.doc(model)
        const work = { object: edit.rename, material: edit.renameLook, clip: (scene, one, name) => edit.renameClip(scene, clipIn(scene, one), name) }[what]
        const done = await bench.change(doc, `Rename ${from} to ${to}`, (scene) => work(scene, what === 'object' ? known(scene, [from])[0] : from, to))
        return done ? `${from} is ${to} now, wherever it was named.` : nothing
      })
    },

    // ---- looks

    material({ model, name, set = {}, base, objects = [], look = true }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        const users = known(doc.scene, objects)
        let own = null
        const done = await bench.change(doc, users.length ? `${name} on ${called(users)}` : `Material ${name}`, (scene) => {
          const has = Object.keys(scene.materials).find((one) => one.toLowerCase() === name.trim().toLowerCase())
          let next = scene
          if (has && base === undefined) {
            own = has
            if (Object.keys(set).length) next = edit.relook(scene, has, set)
          } else {
            const plainly = Object.fromEntries(Object.entries(set).filter(([, value]) => value !== null))
            const made = Object.keys(plainly).length || base !== undefined ? edit.made(scene, { ...plainly, name: has ?? name, ...(base === undefined ? {} : { base }) }) : edit.made(scene, name)
            ;({ scene: next, name: own } = made)
          }
          return users.length ? edit.paint(next, users, own) : next
        }, { names: () => users }) // prettier-ignore
        if (!done) return nothing
        return tell(bench, doc, done, { head: `Material ${lookSay(doc.scene, own)}`, look: look && edit.usersOf(doc.scene, own).length > 0 })
      })
    },

    world({ model, set = {}, title, about, look = true }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        const words = Object.fromEntries(Object.entries({ title, about }).filter(([, value]) => value !== undefined))
        const done = await bench.change(doc, Object.keys(set).length ? `Light and ground of ${doc.name}` : `Words about ${doc.name}`, (scene) => acts.titled(edit.worded(edit.changeWorld(scene, set), words), doc.folder))
        return done ? tell(bench, doc, done, { head: worldSay(doc.scene.world), look: look && Object.keys(set).length > 0, shots: [{ caption: 'from a corner', view: { turn: 34, lift: 22 } }] }) : nothing
      })
    },

    // ---- movement

    animate({ model, clip, tracks = {}, length, play, stretch = false, look = true }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        let own = null
        const names = known(doc.scene, Object.keys(tracks))
        const done = await bench.change(doc, `Movement ${clip}`, (scene) => {
          let next = scene
          own = Object.keys(scene.clips).find((one) => one.toLowerCase() === clip.trim().toLowerCase()) ?? null
          if (!own) ({ scene: next, name: own } = edit.addClip(scene, clip, { length, play, tracks: {} }))
          else if (length !== undefined) next = edit.setLength(next, own, length, stretch)
          if (play !== undefined) next = edit.withClip(next, own, replayed(next.clips[own], play))
          Object.entries(tracks).forEach(([, fields], i) => {
            if (fields === null) for (const field of Object.keys(next.clips[own].tracks[names[i]] ?? {})) next = edit.track(next, own, names[i], field, null)
            else for (const [field, keys] of Object.entries(fields)) next = edit.track(next, own, names[i], field, keys)
          })
          return next
        }, { names: () => names, clip: clip.trim() }) // prettier-ignore
        if (!done) return nothing
        return moved(bench, doc, done, own, look)
      })
    },

    motion({ model, objects, kind, clip, length, amount, axis, count: times, from = 0, lasts, look = true }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        const names = known(doc.scene, objects)
        const space = bench.space(doc)
        const { label, play } = MOTIONS[kind]
        const wanted = clip ?? kind
        let own = null
        const done = await bench.change(doc, `${label}: ${called(names)}`, (scene) => {
          let next = scene
          own = Object.keys(scene.clips).find((one) => one.toLowerCase() === wanted.trim().toLowerCase()) ?? null
          if (!own) ({ scene: next, name: own } = edit.addClip(scene, wanted, { length: length ?? Math.max(2, from + (lasts ?? 0)), play, tracks: {} }))
          else if (length !== undefined) next = edit.setLength(next, own, length)
          const whole = next.clips[own].length
          for (const name of names) {
            const long = lasts ?? whole - from
            if (!(long > 0)) throw new edit.Cannot(`the clip ${own} ends at ${plain(whole)} s: say from before that, or a length`)
            const far = amount ?? amountFor(kind, boxSize(space.around([name])))
            const made = motionFor(kind, find(next, name).object, { length: long, axis, amount: far, count: times })
            for (const [field, keys] of Object.entries(made)) next = edit.track(next, own, name, field, keys.map(([time, ...rest]) => [time + from, ...rest]))
          }
          return next
        }, { names: () => names, clip: wanted.trim() }) // prettier-ignore
        return done ? moved(bench, doc, done, own, look) : nothing
      })
    },

    // ---- files

    bring({ model, file, svg, name, part, apart = false, size, depth, into, position, look = true }, call) {
      return desk.on(call, async (bench) => {
        if ((file === undefined) === (svg === undefined)) throw new Error('Say a file of the project, or give the text of an svg.')
        const doc = await bench.doc(model)
        const path = file === undefined ? null : bench.file(file, [...FILES, 'svg'])
        const label = name ?? (path ? titleOf(path) : 'Drawing')
        const whole = Math.max(...boxSize(bench.measured(doc.scene).box), 0) || 1
        const notes = []
        let brought
        let opens = false
        if (svg !== undefined || path.toLowerCase().endsWith('.svg')) {
          const text = svg ?? new TextDecoder().decode(await bench.library.bytes(path))
          brought = bodiesOf(text, { height: size ?? whole / 2, depth: depth ?? (size ?? whole / 2) * 0.08, bevel: (size ?? whole / 2) * 0.004, name: label })
          if (!brought.objects.length) throw new Error('There is nothing in the drawing that can be given a thickness.')
        } else {
          const open = await bench.shelf.open(path)
          const parts = partsOf(open).map((one) => one.name)
          if (part !== undefined && !parts.includes(part)) throw new Error(`${path} has no part ${part}: it has ${listed(parts, 60)}.`)
          opens = apart && splits(open, part)
          if (apart && !opens) notes.push(`${part ?? baseOf(path)} is all one piece: it is one object.`)
          else if (!apart && parts.length > 1 && part === undefined) notes.push(`Its parts: ${listed(parts, 60)}. part brings one of them by itself, and apart each as an object of its own.`)
          brought = { objects: [{ name: label, shape: 'file', file: path, ...(part === undefined ? {} : { part }), ...(size === undefined ? {} : { size }) }] }
        }
        if (position) brought.objects = brought.objects.length === 1 ? [{ ...brought.objects[0], position }] : [{ name: label, position, children: brought.objects }]
        let made
        const files = []
        const done = await bench.change(doc, `Bring in ${path ? baseOf(path) : label}`, async (scene) => {
          made = take(scene, brought, { where: { into: into ? known(scene, [into])[0] : null } })
          if (!opens) return made.scene
          const [{ name: own }] = made.objects
          const parted = await unpack(bench.shelf, made.scene, own, doc.folder)
          files.push(...parted.files)
          notes.push(...apartSay(own, parted))
          return parted.scene
        }, { names: () => made.objects.map((one) => one.name), files }) // prettier-ignore
        return tell(bench, doc, done, { head: [...notes, ...takenSay(made)], look })
      })
    },

    export({ model, as = 'glb', file, view = 'corner', clip, round = false, clear = false, width, height }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model, { reads: true })
        const { scene, folder, name, text } = doc
        const title = scene.title ?? wordsOf(name)
        if (!bodied(bench, scene)) throw new Error(`${name} has no bodies yet: there is nothing to export.`)
        if (as !== 'glb' && as !== 'stl' && !bench.painter) throw new Error(blind(bench))
        const clips = Object.keys(scene.clips)
        const moves = as !== 'gif' || round ? null : clip === undefined ? (clips[0] ?? null) : clipIn(scene, clip)
        const kind = as === 'gif' && clear ? 'png' : as
        const own = as === 'gif' ? `${name}-${(moves && slugOf(moves)) || 'round'}` : name
        const paths = file !== undefined ? [fileFor(file, kind, folder)] : as === 'glb' ? bench.library.goesTo({ path: folder, name }) : [`${folder}/${own}.${kind}`]
        const [path] = paths
        const from = () => sidesFor(scene, [view], { user: bench.person(doc)?.view ?? null })[0]
        let bytes
        let what
        if (as === 'glb') {
          const pictures = await picturesOf(scene, (one) => bench.library.bytes(one))
          await bench.coats.packed(scene)
          bytes = glbOf(scene, bench.builder, { title, pictures, stamp: stampFor(text, folder) })
          what = `a binary glTF 2.0 that browsers, game engines and other modellers open, with its objects by name${clips.length ? ` and ${clips.length === 1 ? 'the clip' : 'the clips'} ${listed(clips)}` : ''}`
        } else if (as === 'stl') {
          bytes = stlOf(scene, bench.builder, { title })
          what = 'an STL in millimetres with z up, as printers take it'
        } else if (as === 'gif') {
          const [wide, high] = [width ?? 480, height ?? 360]
          if (Math.max(wide, high) > WIDEST) throw new Error(`A picture that moves is at most ${WIDEST} pixels wide and high.`)
          await bench.pictures.ready(scene)
          await bench.coats.ready(scene)
          bytes = (await filmed(bench, scene, { clip: moves, from: from().view, width: wide, height: high, clear, room: roomFor(scene.world) })).data
          const moments = momentsOf(moves && scene.clips[moves])
          const others = clip === undefined && !round ? clips.slice(1) : []
          what = `${moves ? `the movement ${moves}` : 'once round the model'} in ${moments.length} pictures of ${wide} by ${high}, ${plain(secondsOf(moments))} s, which ${clear ? 'every browser plays, with nothing behind the model' : 'every page, chat and mail plays'}. In a README it is ![${title}](${path})${others.length ? `. There ${others.length === 1 ? 'is' : 'are'} also ${listed(others)}: clip says which` : ''}`
        } else {
          const [wide, high] = [width ?? 1600, height ?? 1200]
          const canvas = await taken(bench, scene, [{ ...from(), caption: '' }], { width: wide, height: high, clear })
          bytes = new Uint8Array(await (await new Promise((done) => canvas.toBlob(done, 'image/png'))).arrayBuffer())
          what = `a picture of ${wide} by ${high}${clear ? ' with nothing behind the model' : ''}`
        }
        await bench.act((on, by) => acts.out(on, paths, bytes, by))
        bench.tell(`Export ${baseOf(path)}`, { path: folder })
        const left = as === 'glb' && file === undefined ? copiesSay(bench.library.copiesOf({ path: folder })) : ''
        return `${listed(paths)} ${paths.length > 1 ? 'are' : 'is'} written: ${sized(bytes.length)}, ${what}.${left && ` ${left} With file you write there too.`}`
      })
    },

    // ---- back, and before the person

    undo({ model, steps: n = 1 }, call) {
      return desk.on(call, async (bench) => {
        const folder = model === undefined ? null : bench.model(model).path
        const done = await bench.undo(folder, n)
        if (!done.length) throw new Error(bench.steps.undoes() ? 'You have no step to undo here. What the user did, only they take back.' : 'There is nothing to undo.')
        const path = done.at(-1).files.map((one) => folderOf(one.path)).find((one) => bench.library.model(one)) ?? null
        bench.tell(`Undo ${done.length > 1 ? count(done.length, 'step') : done[0].title}`, { path })
        return `Undone: ${done.map((step) => quoted(step.title, 80)).join(', ')}.`
      })
    },

    show({ model, objects, clip, view }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model, { reads: true, files: true })
        const { scene, folder, name, file } = doc
        const names = objects?.length ? known(scene, objects) : []
        const own = clip === undefined ? null : clipIn(scene, clip)
        const from = view === undefined ? null : sidesFor(scene, [view], { user: bench.person(doc)?.view })[0].view
        const what = names.length ? called(names) : name
        if (await shown(call, { ...bench.done(`shows ${what}`, { path: folder, names, clip: own }), view: from })) return `The user has ${what} before them now${own ? `, and ${own} plays` : ''}.`
        const context = { [file ? 'file' : 'model']: folder, ...(names.length ? { objects: names } : {}), ...(own ? { clip: own } : {}), ...(from ? { view: from } : {}) }
        await call.ui.open({ panel: 'studio', document: folder, tab: false, context })
        return 'The user has a key in the app that brings it before them.'
      })
    },
  }

  // ---- parts of the above

  // moved answers what was done to a clip, with pictures of some of its moments.
  async function moved(bench, doc, done, clip, look) {
    const { scene } = doc
    const pivots = done.names.filter((name) => scene.clips[clip].tracks[name]?.rotation).map((name) => `${name} turns about ${point(bench.space(doc).pivot(name))}`)
    return tell(bench, doc, done, { head: [`Clip ${clipSay(clip, scene.clips[clip])}`, ...pivots], look, shots: look && bench.painter ? moving(bench, scene, clip) : null })
  }
}

// takenSay tells which objects got another name than they came with, and what else was not as it was written.
const takenSay = ({ names, notes }) => {
  const other = [...names].filter(([from, to]) => from !== to)
  return [...notes, ...(other.length ? [`Of another name now, as theirs was taken: ${other.map(([from, to]) => `${from} is ${to}`).join(', ')}.`] : [])]
}

// leftSay is what a 3D file has that is not in the model, looksSay the materials that came of it, and apartSay all that
// came of one that was taken apart.
const leftSay = (left) => (left?.length ? [`Not in it, as Model has nothing for them or cannot read them: ${listed(left)}.`] : [])
const looksSay = (looks) => (looks?.length ? [`Its materials are the scene's now, and a change of one is on all that have it: ${listed(looks)}.`] : [])
const apartSay = (name, { names, clips, looks, left }) => [`${name} is a group of its parts now: ${listed(names)}.`, ...(clips.length ? [`It brought ${clips.length === 1 ? 'the clip' : 'the clips'} ${listed(clips)}.`] : []), ...looksSay(looks), ...leftSay(left)]

// clipIn is the clip that a name means.
function clipIn(scene, said) {
  const key = String(said).trim()
  const found = scene.clips[key] ? key : Object.keys(scene.clips).find((one) => one.toLowerCase() === key.toLowerCase())
  if (found) return found
  edit.clipNamed(scene, key) // says which there are
  return key
}

const replayed = ({ play: _, ...clip }, play) => (play === 'loop' ? clip : { ...clip, play })

// looksOf are the materials that some objects say, by name.
function looksOf(scene, names) {
  const out = {}
  walk({ objects: names.map((name) => find(scene, name).object) }, (object) => {
    for (const name of saidIn(object, 'material')) out[name] = scene.materials[name] ?? {}
  })
  return out
}

const bodied = (bench, scene) => !isNothing(bench.measured(scene).box)

// fileFor is where an export goes: a .glb anywhere in the project, all else beside the model. In a folder it is called as the
// model is.
function fileFor(said, kind, folder) {
  const plainly = placeOf(/[\\/]\s*$/.test(said) ? `${said.trim()}${baseOf(folder)}` : said)
  const path = plainly.toLowerCase().endsWith(`.${kind}`) ? plainly : `${plainly}.${kind}`
  if (kind === 'glb' || path.startsWith(`${FOLDER}/`)) return path
  if (path.includes('/')) throw new Error(`Only a .glb goes anywhere in the project: say a name, and the .${kind} lies in ${folder}/.`)
  return `${folder}/${path}`
}
