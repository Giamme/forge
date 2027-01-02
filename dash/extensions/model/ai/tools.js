// tools.js: what an AI can do with the project's models. Each tool is in forge-extension.json under its name, with what
// it takes; here is what it does. A tool that changes something makes one step of it, in the AI's name, which the
// person sees at once and can take back; it answers what stands where now, what the check newly finds, and a picture.
import * as acts from '../doc/acts.js'
import * as edit from '../doc/edit.js'
import { BAKED, FILES, baseOf, folderOf, placeOf, slugOf, titleOf, wordsOf } from '../doc/library.js'
import { EMPTY, fieldsOf, find, kindOf, namesOf, readScene, walk } from '../doc/scene.js'
import { aged } from '../doc/check.js'
import { forGame, leftWithout, lightsIn, lightsOut, needsOf } from '../doc/pair.js'
import { saidIn } from '../doc/refs.js'
import { FOLDER } from '../doc/steps.js'
import { take } from '../doc/take.js'
import { boxCentre, boxSize, isNothing, sub } from '../geo/vec.js'
import { bends, modelFrom, splits, unpack } from '../in/apart.js'
import { bodiesOf } from '../in/drawing.js'
import { partsOf } from '../in/files.js'
import { glbOf, stlOf } from '../out/glb.js'
import { stampFor } from '../out/stamp.js'
import { STARTERS } from '../starter/list.js'
import { meshTools } from './mesh.js'
import { moveTools } from './move.js'
import { SAID } from './desk.js'
import { layerTools } from './layers.js'
import { keptIn, ungrouped } from './frozen.js'
import { lightTools } from './light.js'
import { gameSay, paintKit, paintTools, pathsIn } from './paint.js'
import { at, saidOf } from '../paint/stack.js'
import { rigTools } from './rig.js'
import { sculptTools } from './sculpt.js'
import { flowTools } from './flow.js'
import { planLine, planSay, planTools, wantsIn, wantsSay } from './plan.js'
import { reviewTools } from './review.js'
import { sightTools, tilesSay } from './sight.js'
import { filmed, momentsOf, secondsOf } from '../view/film.js'
import { SHOWN, sheetOf, shotsOf } from '../view/sheet.js'
import { picturesOf } from '../view/pictures.js'
import { isWorn } from '../view/world.js'
import { liftOnto, ontoTools, setAll } from './onto.js'
import { Space, beside, goBy, pointOf, turnBy } from './place.js'
import { aloneIn, bared, hidSay, momentsFor, pictured, roomFor, sideFor, sidesFor, timesOf } from './look.js'
import { isAspect } from '../paint/coats.js'
import { clip as clipped, TOPICS, broughtSay, clipSay, copiesSay, count, headOf, jsonOf, lineOf, listed, lookSay, outline, plain, quoted, unreadSay, worldSay } from './words.js'

const MOST = 60_000 // characters of one answer
const LINES = 14 // objects told of after a change
const JPEG = { type: 'image/jpeg', quality: 0.88 }
const FRAMES = 6 // moments of a movement on one sheet
const WIDEST = 1000 // pixels of a picture that moves

// craft is one of the Modeller's skills, for an AI that does not have them: beside what a model may say, how it is made
// well.
export const CRAFT = ['build', 'form', 'looks', 'smart', 'motion', 'game']
// skillOf is the folder in which the skill of a craft lies. That of smart materials has a name that is a topic of the guide already.
export const skillOf = (craft) => (craft === 'smart' ? 'materials' : craft)
async function craft(name) {
  const folder = skillOf(name)
  const answer = await fetch(new URL(`../skills/${folder}/SKILL.md`, import.meta.url))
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

  const seen = async (lines, ...sheets) => {
    const text = lines.flat().filter(Boolean).join('\n')
    const shown = []
    for (const canvas of sheets) if (canvas) shown.push(await picture(canvas, JPEG))
    return shown.length ? { content: [text, ...shown] } : text
  }

  // taken is a sheet of pictures of a scene, or null where there is no WebGL to take them with. how.of is the folder of the
  // model: then the desk knows afterwards what was seen in it (bench.sheets), so that probe can be asked about a dot of it.
  // how.told hears what else there is to say of the pictures (look.js).
  async function taken(bench, scene, shots, how) {
    const { painter, builder, pictures, coats } = bench
    if (!painter) return null
    // What a picture is to show by itself is in it also where the model has it hidden.
    const bare = [] // scenes with some of their objects shown, each once: pictures of the same are of one world then (look.js)
    const all = shots.map((shot) => {
      const names = shot.alone ?? (how?.only ? how.fit : null)
      const own = shot.scene ?? scene
      const isThat = (one) => one.own === own && String(one.names) === String(names)
      const shows = names ? (bare.find(isThat) ?? bare[bare.push({ own, names, ...bared(own, names) }) - 1]) : null
      return shows?.hid.length ? { ...shot, scene: shows.scene } : shot
    })
    const askedOf = (shot, key) => (shot[key] === undefined ? how?.[key] : shot[key]) ?? null
    const aspectOf = (map) => (isAspect(map) ? map : null)
    // The scene of the sheet comes last: what the desk has at hand is that of it.
    for (const one of new Set([...all.map((shot) => shot.scene ?? scene), scene])) {
      await builder.ready(one)
      await pictures.ready(one)
      // Paint on a million faces takes minutes: only what shows it waits for it.
      const worn = all.filter((shot) => (shot.scene ?? scene) === one && isWorn({ mode: shot.mode ?? how?.mode, map: askedOf(shot, 'map'), weights: askedOf(shot, 'weights') }))
      for (const map of new Set(worn.map((shot) => aspectOf(askedOf(shot, 'map'))))) await coats.ready(one, map)
    }
    const made = (how?.make ?? pictured)({ painter, builder, pictures }, scene, all, how)
    how?.told?.(made)
    if (how?.of) bench.sheets.set(bench.by, { folder: how.of, tiles: made.tiles, plane: how.plane ?? null })
    return made.canvas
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
    if (older > 0) {
      const was = all.filter((one) => !done?.fresh.some(({ say }) => say === one.say))
      lines.push(`The check still finds ${count(older, 'thing')} from before: ${was.slice(0, 3).map(({ say }) => JSON.stringify(clipped(say, 90))).join('; ')}${older > 3 ? '; check tells the rest' : ''}.`)
    }
    lines.push(planLine(scene))
    if (!look) return seen(lines, null)
    const { hid } = bared(scene, [...new Set([...names, ...(shots ?? []).flatMap((shot) => (shot.scene ? [] : (shot.alone ?? [])))])])
    const alone = hid.filter((name) => shots?.some((shot) => shot.alone?.includes(name)))
    const gone = hid.filter((name) => !alone.includes(name))
    if (bench.painter) lines.push(...hidSay(alone), ...(gone.length ? [`${listed(gone, 8)} ${gone.length === 1 ? 'is' : 'are'} hidden, so the pictures do not have ${gone.length === 1 ? 'it' : 'them'}: look with objects shows ${gone.length === 1 ? 'it' : 'them'}.`] : []))
    const canvas = await taken(bench, scene, shots ?? around(space, scene, names.filter((name) => !gone.includes(name)), at), { ...how, of: doc.folder })
    return seen([...lines, blind(bench), canvas && tilesSay(bench.sheets.get(bench.by).tiles)], canvas)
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
    lines.push(...textureSay(picked, scene))
    if (picked.view) lines.push(`They look at it from turn ${plain(picked.view.turn)}, lift ${plain(picked.view.lift)}: look with the view "user" shows it.`)
    return lines
  }

  // textureSay is what the person has before them in the Texture workspace: the body, the layer or its mask, and which map.
  function textureSay({ texture, map }, scene) {
    const lines = map ? [`Of its texture they see one map alone: ${map}. look with map shows it.`] : []
    if (!texture?.object || !find(scene, texture.object)) return lines
    const { object, look, layer, name, mask } = texture
    const stack = look ? `material ${JSON.stringify(look)}` : `object ${JSON.stringify(object)}`
    const layers = (look ? scene.materials[look]?.layers : find(scene, object).object.paint?.layers) ?? []
    lines.push(`They are painting on ${object}, in the Texture workspace${layer ? `, and have ${mask ? 'the mask of ' : ''}layer ${layer} (${name}) of ${look ? `the material ${look}` : 'its paint'} picked: layers, mask, texture and shelf take ${stack}, layer "${layer}", and brush the object, too` : look && scene.materials[look] ? `, and have the whole material ${look} picked: layers, mask, texture and shelf take ${stack}` : ''}.`)
    if (layer) {
      const own = at(layers, layer.split('.').map((n) => Number(n) - 1))
      if (own) lines.push(clipped(JSON.stringify(own), 1500))
    }
    return lines
  }

  // textureShown is what the Texture workspace opens on: { object, look, layer, mask }.
  async function textureShown(bench, scene, names, { material, layer, mask }) {
    let [object] = names
    let look = null
    if (material !== undefined) {
      look = Object.keys(scene.materials).find((one) => one.toLowerCase() === material.trim().toLowerCase())
      if (!look) throw new Error(`there is no material called ${material}: the scene has ${Object.keys(scene.materials).join(', ') || 'none'}`)
      const bodies = painting.wearing(bench, await painting.seenIn(bench, scene, look), look)
      if (!bodies.length) throw new Error(`nothing is made of ${look}, so there is no body to show it on`)
      if (!bodies.some(({ name }) => name === object)) object = bodies.reduce((a, b) => (a.long >= b.long ? a : b)).name
    }
    if (!object) throw new Error('say on which body: objects, or the material whose layer it is')
    if (mask && layer === undefined) throw new Error('mask shows that of a layer: say which, by layer')
    if (layer === undefined) return { object, look, layer: null, mask: false }
    const layers = (look ? scene.materials[look].layers : find(scene, object).object.paint?.layers) ?? []
    return { object, look, layer: saidOf(pathsIn(layers, layer, look ? `the material ${look}` : `the paint on ${object}`)[0]), mask }
  }

  // What the tools of a kind of their own work with (mesh.js, sculpt.js, paint.js, rig.js, sight.js).
  const kit = { desk, seen, taken, blind, tell, known, nothing, moving, clipIn, called, FRAMES }
  const painting = paintKit(kit)

  const tools = {
    ...meshTools(kit),
    ...sculptTools(kit),
    ...flowTools(kit),
    ...paintTools(kit, painting),
    ...layerTools(kit, painting),
    ...lightTools(kit, painting),
    ...rigTools(kit),
    ...sightTools(kit),
    ...planTools(kit),
    ...ontoTools(kit),
    ...reviewTools(kit),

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
            ...(doc.file ? ['This is a 3D file as it is: create makes a model of its parts with from, and bring puts it into one.', ...leftSay(doc.left)] : [scene.about ?? '', ...planSay(scene), worldSay(scene.world)]),
            ...(lines.length ? lines : ['It is empty: add puts something in.']),
            Object.keys(scene.materials).length ? `Materials: ${Object.keys(scene.materials).map((name) => lookSay(scene, name)).join(' | ')}` : '',
            ...Object.entries(scene.clips).map(([name, clip]) => `Clip ${clipSay(name, clip)}`),
            ...unreadSay(doc),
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

    check({ model }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model, { reads: true, files: true })
        const found = [...unreadSay(doc), ...bench.found(doc.scene).map((one) => one.say)]
        // A file of somebody else has no plan, and is as they made it.
        const wants = doc.file ? [] : wantsSay(doc.scene, wantsIn(bench, doc.scene))
        const head = found.length ? [`${doc.name}: ${count(found.length, 'thing')} to look at. Some of it may be meant.`, ...found.map((one) => `- ${one}`)] : [`The check finds nothing wrong with ${doc.name}.`]
        return [...head, ...wants, 'It does not see how it looks: review shows that, from far and from near.'].join('\n')
      })
    },

    // ---- new models, new objects

    create({ name, title, about, plan, objects = [], materials, clips, world, from, replace = false, look = true }, call) {
      return desk.on(call, async (bench) => {
        const there = replace ? bench.library.find(name) : null
        const { scene: begins, left, files = [] } = await begun(bench, from, there?.path ?? acts.NEW)
        const base = await bench.stocked(begins)
        const { objects: bare, sets } = liftOnto(objects)
        const made = take(edit.worded(base, { title, ...(about === undefined ? {} : { about }) }), { objects: bare, materials, clips }, { strict: true })
        if (sets.length) await bench.made(made.scene)
        const stood = setAll(made.scene, bench.builder, made, sets)
        const lit = world ? edit.changeWorld(stood.scene, world) : stood.scene
        const scene = plan ? edit.planned(lit, plan) : lit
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
        return tell(bench, doc, { names: [], fresh: bench.found(doc.scene) }, { head: [head, ...(left ? looksSay(Object.keys(base.materials)) : []), ...leftSay(left), ...takenSay(made), ...stood.notes], look })
      })
    },

    add({ model, objects, materials, clips, into, before, after, look = true }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        let made
        let notes = []
        const { objects: bare, sets } = liftOnto(objects)
        const done = await bench.change(doc, `Add ${called(objects.map((one) => one?.name ?? one?.part ?? one?.shape ?? 'an object'))}`, async (scene) => {
          made = take(scene, { objects: bare, materials, clips }, { where: { into: into ?? null, before, after }, strict: true })
          if (sets.length) await bench.made(made.scene)
          const stood = setAll(made.scene, bench.builder, made, sets)
          notes = stood.notes
          return stood.scene
        }, { names: () => made.objects.map((one) => one.name) }) // prettier-ignore
        return tell(bench, doc, done, { head: [...takenSay(made), ...notes], look })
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
              const was = find(out, names[i]).object
              return edit.change(out, names[i], eachWith(was, 'forms' in fields ? { ...fields, forms: formsWith(was.forms, fields.forms) } : fields))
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
          if (to) next = goBy(next, names, sub(space().spotted(to), pointOf(own(), at)))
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
            const next = Object.keys(fields).length || name !== undefined ? edit.unite(scene, own, { ...fields, ...(name === undefined ? {} : { name }) }) : scene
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
          await bench.seen(scene)
          const made = ungrouped(bench, scene, name, bakedIn(bench, doc))
          came = made.names
          files.push(...made.files)
          if (made.kept.length) notes.push(keptSay(made.kept, made.files))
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
          const to = await bench.doc(other)
          // A light body whose sculpt stays behind takes its form along as a file.
          const kept = Object.entries(needsOf(doc.scene, names))
          if (kept.length) await bench.made(doc.scene)
          const { scene: whole, files } = keptIn(bench, doc.scene, kept.map(([name]) => name), bakedIn(bench, to))
          const alone = edit.unpaired(whole, new Set(Object.values(needsOf(doc.scene, names, { looks: true })).flat()))
          const part = { objects: names.map((name) => find(alone, name).object), materials: looksOf(doc.scene, names) }
          let made
          const done = await bench.change(to, `Copy ${called(names)} from ${doc.name}`, (scene) => {
            made = take(scene, part, {})
            return by ? goBy(made.scene, made.objects.map((one) => one.name), by) : made.scene
          }, { names: () => made.objects.map((one) => one.name), files }) // prettier-ignore
          return tell(bench, to, done, { head: [...takenSay(made), ...kept.map(([name, of], i) => `${name} has its form from ${listed(of)}, which stays in ${doc.name}: here it is a file with that form, ${files[i][0]}.`)], look })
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
        // A light version goes on without its sculpt: as a file, since it has its form from there.
        const keep = leftWithout(doc.scene, names)
        const files = []
        const done = await bench.change(doc, `Delete ${called([...names, ...materials, ...clips])}`, (scene) => {
          const kept = keptIn(bench, scene, keep, bakedIn(bench, doc))
          files.push(...kept.files)
          const less = edit.remove(kept.scene, names)
          const plainer = materials.reduce((out, name) => edit.removeLook(out, name), less)
          return clips.reduce((out, name) => edit.removeClip(out, clipIn(out, name)), plainer)
        }, { files }) // prettier-ignore
        const head = [`Gone: ${listed([...names, ...materials, ...clips], 30)}. undo brings ${names.length + materials.length + clips.length === 1 ? 'it' : 'them'} back.`, ...(keep.length ? [keptSay(keep, files)] : [])]
        return tell(bench, doc, done, { head, look })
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
        const on = users.length ? users : edit.usersOf(doc.scene, own)
        // Where nothing that shows has it, it is seen on what has it all the same.
        const isHid = on.length > 0 && bared(doc.scene, on).hid.length === on.length
        return tell(bench, doc, done, { head: `Material ${lookSay(doc.scene, own)}`, look: look && on.length > 0, shots: isHid ? aloneIn(doc.scene, on[0], null) : null })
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

    ...moveTools(kit),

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
          if (!opens && part === undefined && (bends(open) || open.clips?.length)) notes.push(`It stands still: ${[bends(open) && 'its bones', open.clips?.length && `its ${count(open.clips.length, 'movement')}`].filter(Boolean).join(' and ')} come along with apart.`)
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

    export({ model, as = 'glb', for: whom, objects, size, high = false, file, view = 'corner', views, title: heading, light, frame = true, clip, round = false, clear = false, width, height }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model, { reads: true })
        const { scene, folder, name, text } = doc
        const title = scene.title ?? wordsOf(name)
        const game = await gameOf(bench, doc, as, high)
        if (whom !== undefined) {
          if (as !== 'glb' || file !== undefined) throw new Error('for writes pictures and a .glb into the folder of the model: leave out as and file')
          return (await painting.given(bench, doc, objects && known(scene, objects), { whom, size, high })).join('\n')
        }
        if (objects !== undefined || size !== undefined) throw new Error('objects and size are for textures: say for which program, by for')
        if (as !== 'sheet' && (views !== undefined || heading !== undefined || light !== undefined)) throw new Error('views, title and light are for a sheet: say as: "sheet"')
        if (as !== 'glb' && as !== 'stl' && !bench.painter) throw new Error(blind(bench))
        const clips = Object.keys(scene.clips)
        const moves = as !== 'gif' || round ? null : clip === undefined ? (clips[0] ?? null) : clipIn(scene, clip)
        const kind = (as === 'gif' && clear) || as === 'sheet' ? 'png' : as
        const own = as === 'gif' ? `${name}-${(moves && slugOf(moves)) || 'round'}` : as === 'sheet' ? `${name}-sheet` : name
        const paths = file !== undefined ? [fileFor(file, kind, folder)] : as === 'glb' ? bench.library.goesTo({ path: folder, name }) : [`${folder}/${own}.${kind}`]
        const [path] = paths
        const from = () => sidesFor(scene, [view], { user: bench.person(doc)?.view ?? null })[0]
        let bytes
        let what
        let sheet = null
        if (as === 'glb') {
          const pictures = await picturesOf(game.scene, (one) => bench.library.bytes(one))
          await bench.coats.packed(game.scene)
          bytes = glbOf(game.scene, bench.builder, { title, pictures, stamp: stampFor(text, folder) })
          what = `a binary glTF 2.0 that browsers, game engines and other modellers open, with its objects by name${clips.length ? ` and ${clips.length === 1 ? 'the clip' : 'the clips'} ${listed(clips)}` : ''}`
        } else if (as === 'stl') {
          bytes = stlOf(game.scene, bench.builder, { title })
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
        } else if (as === 'sheet') {
          const user = bench.person(doc)?.view ?? null
          let made
          sheet = await taken(bench, scene, shotsOf(scene, views ?? SHOWN, { user }), { make: (tools) => (made = sheetOf(tools, scene, { views: views ?? SHOWN, user, width, height, light, title: heading ?? title, frame, captions: frame, facts: frame })) })
          bytes = await pngOf(sheet)
          what = `a sheet of ${count(made.shots.length, 'view')}, ${sheet.width} by ${sheet.height}, for whoever is to see the model`
        } else {
          const [wide, high] = [width ?? 1600, height ?? 1200]
          const canvas = await taken(bench, scene, [{ ...from(), caption: '' }], { width: wide, height: high, clear })
          bytes = await pngOf(canvas)
          what = `a picture of ${wide} by ${high}${clear ? ' with nothing behind the model' : ''}`
        }
        await bench.act((on, by) => acts.out(on, paths, bytes, by))
        bench.tell(`Export ${baseOf(path)}`, { path: folder })
        const left = as === 'glb' && file === undefined ? copiesSay(bench.library.copiesOf({ path: folder })) : ''
        const said = `${listed(paths)} ${paths.length > 1 ? 'are' : 'is'} written: ${sized(bytes.length)}, ${what}.${left && ` ${left} With file you write there too.`}${gameSay(game.left, game.back, as === 'glb' ? aged(scene, lightsOut(game.scene), bench.library.sign) : []).map((one) => ` ${one}`).join('')}`
        return sheet ? seen([said], sheet) : said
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

    show({ model, objects, clip, view, material, layer, mask = false, map }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model, { reads: true, files: true })
        const { scene, folder, name, file } = doc
        const names = objects?.length ? known(scene, objects) : []
        const own = clip === undefined ? null : clipIn(scene, clip)
        const from = view === undefined ? null : sidesFor(scene, [view], { user: bench.person(doc)?.view })[0].view
        const what = names.length ? called(names) : name
        const texture = [material, layer].some((one) => one !== undefined) || mask || map !== undefined ? await textureShown(bench, scene, names, { material, layer, mask }) : null
        if (texture && !names.length) names.push(texture.object)
        if (await shown(call, { ...bench.done(`shows ${what}`, { path: folder, names, clip: own }), view: from, ...(texture ? { texture, map: map ?? null } : {}) })) return `The user has ${what} before them now${own ? `, and ${own} plays` : ''}.`
        const context = { [file ? 'file' : 'model']: folder, ...(names.length ? { objects: names } : {}), ...(own ? { clip: own } : {}), ...(from ? { view: from } : {}) }
        await call.ui.open({ panel: 'studio', document: folder, tab: false, context })
        return 'The user has a key in the app that brings it before them.'
      })
    },
  }
  // What each is asked with is noted for the bench, which looks in it for names that only the shelf knows.
  const noted = (name, input) => (name === 'material' ? { ...input, material: input?.name } : input)
  return Object.fromEntries(Object.entries(tools).map(([name, tool]) => [name, (input, call) => (call && SAID.set(call, noted(name, input)), tool(input, call))]))
}

// takenSay tells which objects got another name than they came with, and what else was not as it was written.
const pngOf = async (canvas) => new Uint8Array(await (await new Promise((done) => canvas.toBlob(done, 'image/png'))).arrayBuffer())

const takenSay = ({ names, notes }) => {
  const other = [...names].filter(([from, to]) => from !== to)
  return [...notes, ...(other.length ? [`Of another name now, as theirs was taken: ${other.map(([from, to]) => `${from} is ${to}`).join(', ')}.`] : [])]
}

// leftSay is what a 3D file has that is not in the model, looksSay the materials that came of it, and apartSay all that
// came of one that was taken apart.
const keptSay = (kept, files) => `${listed(kept)} had ${kept.length === 1 ? 'its' : 'their'} form from there, and ${kept.length === 1 ? 'is a file' : 'are files'} with that form now: ${listed(files.map(([path]) => path))}.`
const bakedIn = (bench, doc) => ({ folder: `${doc.folder}/${BAKED}`, taken: (path) => bench.library.now.has(path) })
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

// looksOf are the materials that some objects say, by name.
function looksOf(scene, names) {
  const out = {}
  walk({ objects: names.map((name) => find(scene, name).object) }, (object) => {
    for (const name of saidIn(object, 'material')) out[name] = scene.materials[name] ?? {}
  })
  return out
}

// gameOf is what of a model goes into a file: { scene, left, back } as forGame gives it. A picture has what shows.
async function gameOf(bench, { scene, name }, as, high) {
  const isPicture = ['png', 'gif', 'sheet'].includes(as)
  if (high && isPicture) throw new Error('high is about files with bodies in them: a picture shows what is not hidden')
  const game = isPicture ? { scene, left: [], back: [] } : forGame(scene, { high, instead: as === 'stl' })
  if (game.scene !== scene) await bench.made(game.scene)
  if (bodied(bench, game.scene)) return game
  if (!game.left.length) throw new Error(`${name} has no bodies yet: there is nothing to export.`)
  const wrong = lightsIn(scene).map(({ object }) => bench.builder.of(object, game.scene)?.error).find(Boolean)
  if (wrong) throw new Error(`${name} has nothing for a game yet: ${wrong}`)
  const one = game.left.length === 1
  throw new Error(`${name} has nothing for a game yet, as ${listed(game.left)} ${one ? 'is' : 'are'} high-poly: light makes the version for it, and high true writes ${one ? 'it as it is' : 'them as they are'}.`)
}

// eachWith are the fields of a change where a field that holds many by their names, as the pieces of a part, or the form, the face and the
// folds of a person, gets what is said of some: what nobody speaks of stays, and null takes one away.
function eachWith(was, fields) {
  if ((fields.shape ?? was.shape) !== was.shape || (fields.part ?? was.part) !== was.part) return fields
  const isPlain = (value) => value && typeof value === 'object' && !Array.isArray(value)
  const known = fieldsOf(was)
  const out = { ...fields }
  for (const [key, said] of Object.entries(fields)) {
    if (!isPlain(said) || !isPlain(was[key])) continue
    if (key === 'pieces') out.pieces = { ...was.pieces, ...said }
    if (known[key]?.kind !== 'mix') continue
    const all = Object.entries({ ...was[key], ...said }).filter(([, value]) => value !== null)
    out[key] = all.length ? Object.fromEntries(all) : null
  }
  return out
}

// formsWith are the forms of an object when somebody says something of some: what is not said of one stays, as its strokes do when only its
// value is said, and null takes one away.
function formsWith(was = {}, said) {
  if (!said || typeof said !== 'object' || Array.isArray(said)) return said
  const next = { ...was }
  for (const [name, one] of Object.entries(said)) {
    if (one === null) delete next[name]
    else next[name] = typeof one === 'object' ? { ...was[name], ...one } : one
  }
  return Object.keys(next).length ? next : null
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
