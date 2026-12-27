// tools.js: what an AI can do with Imagine. Each tool is in forge-extension.json under its name, with what it takes; here is
// what it does. What changes the project is one step in the AI's name, which the person sees at once and can take back. An
// AI looks at what it drew: every answer with a picture in it has that picture.
import { engineNames } from '../engine/about.js'
import { keptIn } from '../engine/door.js'
import { fileName, made, titleOf } from '../library/names.js'
import { told } from '../looks/looks.js'
import { canvasOf, usual } from '../pictures/canvas.js'
import { fit, gains } from '../pictures/fit.js'
import { HEAVY, nameOf } from '../pictures/project.js'
import { shapeById, sized } from '../pictures/shapes.js'
import { alone, sheet, side } from './sheet.js'
import { bytes, fileSay, listed, madeSay, many, pixels, quoted, tookSay } from './words.js'

const LATE = 570_000 // ms that drawing may take: a call ends after 600 s
const JPEG = { type: 'image/jpeg', quality: 0.86 }
const SEEDS = 2 ** 32

const chance = () => crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000

export function toolsOf(desk, { forge, room, library }) {
  const blobOf = async ({ src, name }) => {
    const got = await fetch(src)
    if (!got.ok) throw new Error(`${name} cannot be read: ${got.status}`)
    return got.blob()
  }
  // shown is some words and pictures as an answer.
  const shown = async (words, ...pictures) => ({ content: [words, ...(await Promise.all(pictures.map((one) => forge.picture(one, JPEG))))] })

  // howOf is how a file is made, as the fields of a tool say it.
  const howOf = ({ width, height, shape, at, quality }, kind) => ({
    ...(width && { width }),
    ...(height && { height }),
    ...(shape && { shape: shapeById(shape), at: at ? { x: at[0], y: at[1] } : undefined }),
    kind,
    ...(quality && { quality: quality / 100 }),
  })

  // keeping writes a picture that Imagine made into the project, and answers what to say of it.
  async function keeping(bench, { ref, drawing, src }, place, input) {
    const { files, by, project } = bench
    const { file, width, height } = await fit(await blobOf({ src, name: ref }), { ...howOf(input, place.kind), tool: drawing.model })
    const piece = { path: place.path, file, old: place.old }
    await files.write([piece], { by, title: () => `Keep ${nameOf(piece.path)}` })
    await library.set([ref], (one) => keptIn(one, { project: project.id, path: piece.path }))
    return `${piece.path}: ${pixels({ width, height })}, ${bytes(file.size)}${file.size > HEAVY ? `. That is heavy for a page: format ${bench.usual}, a lower quality or a smaller width make it lighter` : ''}`
  }

  return {
    async draw(input, call) {
      const { words, count = 1, seed, engine } = input
      if ((input.width === undefined) !== (input.height === undefined)) throw new Error('Say both, width and height, or a shape.')
      const size = input.width ? sized(input) : shapeById(input.shape ?? 'square')
      // What cannot be kept is better known before minutes of drawing.
      const { bench, look, place } = await desk.on(call, (one) => ({ bench: one, look: one.look(input.look), place: input.keep === undefined ? null : one.place(input.keep, { replace: input.replace }) }))
      const { project, by } = bench
      const first = seed ?? chance()
      const order = room.order(
        { words: words.trim(), sent: told(words, look), look: look?.title ?? null, width: size.width, height: size.height, count, seed: Math.min(first, SEEDS - count), engine: engine ?? null, by, project: { id: project.id, name: project.name } },
        { signal: call.signal, until: performance.now() + LATE },
      )
      const { refs, why, wrong } = await order.done
      if (!refs.length) throw new Error(why === 'late' ? 'It took longer than a call may, and nothing came of it. Ask for a smaller shape.' : 'The user stopped it.')
      const all = refs.map((ref) => ({ ...bench.made(ref), ref }))
      const [{ drawing }] = all
      const lines = [`${all.map(({ ref, picture }) => `${ref} (seed ${picture.seed})`).join(', ')}: ${pixels(drawing)}, ${look ? `look ${look.title}, ` : ''}by ${drawing.model}, ${Math.round(drawing.took)} s each.`]
      if (size.width !== (input.width ?? size.width) || size.height !== (input.height ?? size.height)) lines.push('Both sides of a picture are multiples of 16, from 256 to 1920.')
      if (refs.length < count) lines.push(why === 'stopped' ? 'The user stopped it there.' : why === 'late' ? 'The rest took longer than a call may: draw again for more.' : `The others failed: ${wrong}`)
      if (place) lines.push(await desk.on(call, (now) => keeping(now, all[0], now.place(input.keep, { replace: input.replace }), {})))
      else lines.push('The user has them in Imagine. keep puts one into the project.')
      const blobs = await Promise.all(all.map(async (one) => ({ name: one.ref, blob: await blobOf(one) })))
      return shown(lines.join('\n'), blobs.length > 1 ? await sheet(blobs) : await alone(blobs[0]))
    },

    see({ pictures, sheet: one = false }, call) {
      return desk.on(call, async (bench) => {
        const some = pictures.map(bench.any)
        await bench.files.measure(some.flatMap(({ file }) => file ?? []))
        const blobs = await Promise.all(some.map(async (each) => ({ name: each.name, blob: await blobOf(each) })))
        const lines = some.map((each) => (each.file ? fileSay(each.file) : `${each.ref}: ${pixels(each)}, ${quoted(each.drawing.words)}`))
        return shown(lines.join('\n'), ...(one || some.length > 4 ? [await sheet(blobs)] : await Promise.all(blobs.map((blob) => alone(blob)))))
      })
    },

    keep(input, call) {
      return desk.on(call, async (bench) => {
        const made = bench.made(input.picture)
        const place = bench.place(input.path, { name: fileName(made.drawing.words), format: input.format, replace: input.replace })
        return `${await keeping(bench, made, place, input)}. For those who cannot see it, its alt text says what is on it: ${quoted(titleOf(made.drawing.words, 160), 200)}`
      })
    },

    async made({ find, starred = false, limit = 20 }) {
      await library.load()
      const words = (find ?? '').toLowerCase().split(/\s+/).filter(Boolean)
      const some = library.drawings
        .map((drawing) => (starred ? { ...drawing, pictures: drawing.pictures.filter(({ star }) => star) } : drawing))
        .filter(({ pictures, sent }) => pictures.length && words.every((word) => sent.toLowerCase().includes(word)))
      if (!some.length) return library.drawings.length ? 'None is like that.' : 'Imagine has made nothing yet. draw makes the first.'
      return `${some.slice(0, limit).map(madeSay).join('\n')}${some.length > limit ? `\nand ${some.length - limit} drawings before these` : ''}`
    },

    pictures({ folder, heavy = false, limit = 100 }, call) {
      return desk.on(call, async ({ files, inside }) => {
        const at = folder === undefined ? '' : inside(folder)
        const some = files.files.filter((one) => (!at || one.path.startsWith(`${at}/`)) && (!heavy || one.size >= HEAVY)).toSorted((a, b) => b.size - a.size)
        const goes = `New ones go to ${files.goes || 'the project’s own folder'}.`
        const missing = files.missing ? [files.missing] : []
        if (!some.length) return [`${heavy ? 'No picture there is heavy.' : `There is no picture${at ? ` in ${at}` : ' in the project'}.`} ${goes}`, ...missing].join('\n')
        await files.measure(some.slice(0, limit))
        return [`${many(some.length, 'picture')}, ${bytes(some.reduce((sum, { size }) => sum + size, 0))} together. ${goes}`, ...some.slice(0, limit).map(fileSay), ...(some.length > limit ? [`and ${some.length - limit} lighter ones`] : []), ...missing].join('\n')
      })
    },

    fit(input, call) {
      const { pictures, check = false, replace = false, format } = input
      return desk.on(call, async (bench) => {
        const { files, by } = bench
        const some = [...new Map(pictures.map((one) => bench.file(one)).map((one) => [one.key, one])).values()]
        await files.measure(some.map(({ file }) => file))
        const [pieces, lines] = [[], []]
        const taken = new Set(files.files.map(({ path }) => path.toLowerCase()))
        for (const { key, file, src, name } of some) {
          if (file.moves || !/^(png|jpg|webp|avif)$/.test(file.kind)) {
            lines.push(`${key}: ${file.moves ? 'it moves, and' : `a ${file.kind}`} stays as it is`)
            continue
          }
          const own = await canvasOf({ blob: await blobOf({ src, name }) })
          const kind = format ?? (await usual(own))
          const { file: other, width, height } = await fit(own, howOf(input, kind))
          const path = made(key, { kind, width, was: file.width, instead: replace }, (one) => taken.has(one.toLowerCase()))
          const cut = input.shape || input.width || input.height
          const how = `${fileSay({ ...file, path: key })} → ${pixels({ width, height })}, ${bytes(other.size)}`
          if (!cut && !gains(other.size, file.size)) {
            lines.push(`${how}: it would gain ${other.size < file.size ? 'little' : 'nothing'}, so it stays`)
            continue
          }
          taken.add(path.toLowerCase())
          const piece = { path, file: other, was: file.size, ...(replace && { old: key }) }
          pieces.push(piece)
          lines.push(() => `${how}${check || piece.path === key ? '' : `, as ${piece.path}`}`)
        }
        const said = () => lines.map((line) => (typeof line === 'function' ? line() : line))
        const spared = pieces.reduce((sum, { was, file }) => sum + was - file.size, 0)
        if (check) return [...said(), pieces.length ? `Nothing was written. Together they would be ${bytes(Math.max(0, spared))} lighter.` : 'Nothing was written.'].join('\n')
        if (pieces.length) await files.write(pieces, { by, title: pieces.length > 1 ? `Make ${pieces.length} pictures lighter` : `Make ${nameOf(pieces[0].path)}` })
        const moved = pieces.filter(({ path, old }) => old && old !== path)
        return [
          ...said(),
          ...(replace && pieces.length ? [`The project’s pictures weigh ${bytes(Math.max(0, spared))} less.`] : []),
          ...(moved.length ? [`These have another name now, so whatever names the old one must be changed: ${listed(moved.map(({ old, path }) => `${old} → ${path}`), 20)}`] : []),
        ].join('\n')
      })
    },

    compare({ before, after }, call) {
      return desk.on(call, async (bench) => {
        const some = [before, after].map(bench.any)
        const [one, two] = await Promise.all(some.map(async (each) => ({ name: each.name, blob: await blobOf(each) })))
        const { picture, differs } = await side(one, two)
        const how = differs === null ? 'They have not the same shape, so only looking tells them apart.' : differs === 0 ? 'Nothing differs that an eye would see.' : `${(differs * 100).toFixed(differs < 0.01 ? 2 : 0)} % of the picture differs. Below, bright is where.`
        return shown(how, picture)
      })
    },

    looks(_, call) {
      return desk.on(call, ({ looks }) => {
        const say = ({ id, title, words }) => `${id.startsWith('own-') ? title : `${id} (${title})`}: ${words}`
        const here = looks.find(looks.here)
        return [here ? `This project’s pictures are drawn in the look ${here.title}, unless look says another or none.` : 'This project has no look of its own yet; save_look with project gives it one.', '', ...(looks.own.length ? ['The user’s own:', ...looks.own.map(say), ''] : []), ...looks.all.filter((one) => !looks.own.includes(one)).map(say)].join('\n')
      })
    },

    save_look({ name, words, project = false }, call) {
      return desk.on(call, async ({ looks }) => {
        let look = looks.find(name)
        if (words !== undefined) {
          if (look && !look.id.startsWith('own-')) throw new Error(`${look.title} comes with Imagine. Give yours another name.`)
          look = await looks.save({ title: name, words })
        } else if (!look) throw new Error(`There is no look ${name}. Say its words too, to make it.`)
        if (project) await looks.use(look.id)
        return `${look.title}: ${look.words}.${project ? ' It is the look of this project now: draw uses it unless look says another or none.' : ' draw takes it as look.'}`
      })
    },

    async engines() {
      const [stands] = await Promise.all([Promise.all(room.engines.map(async (one) => ({ one, missing: await one.missing().catch((error) => error.message) }))), library.load()])
      const comfy = room.engines.find(({ ways }) => ways)
      const ready = stands.filter(({ missing }) => !missing)
      const { ways, picked } = ready.some(({ one }) => one === comfy) ? await comfy.ways() : { ways: [] }
      const [drawn, left] = [room.orders.filter(({ stage }) => stage !== 'left'), room.orders.filter(({ stage }) => stage === 'left')]
      return [
        ready.length ? `draw uses ${engineNames[ready[0].one.id]} now.` : 'Nothing can draw now.',
        ...stands.map(({ one, missing }) => `- ${engineNames[one.id]} (engine ${one.id}): ${missing ?? `ready, ${tookSay(library.pace[one.id])}`}`),
        ...(ways.length ? [`ComfyUI draws with ${ways.find(({ id }) => id === picked)?.title}; the user picks another of ${many(ways.length, 'way')} in Imagine, under what draws.`] : []),
        ...(drawn.length ? [`Being drawn, one after the other: ${listed(drawn.map(({ words, count, n, by, stage }) => `${quoted(words, 60)} (${stage === 'waits' ? 'waits' : `${n} of ${count}`}, for ${by === 'You' ? 'the user' : by})`))}`] : []),
        ...(left.length ? [`Not done, since the window that drew went away: ${listed(left.map(({ words, count, n }) => `${quoted(words, 60)} (${n - 1} of ${count} drawn)`))}. Only the user has the rest drawn, or lets go of it, in Imagine.`] : []),
      ].join('\n')
    },

    selection(_, call) {
      return desk.on(call, async (bench) => {
        const { open, picked = [] } = bench.picked ?? {}
        const keys = open ? [open] : picked
        const some = keys.flatMap((key) => {
          try {
            return [bench.any(key)]
          } catch {
            return [] // it went since, or it is in another project
          }
        })
        if (!some.length) return 'The user has no picture open or picked in Imagine.'
        await bench.files.measure(some.flatMap(({ file }) => file ?? []))
        const blobs = await Promise.all(some.slice(0, 24).map(async (each) => ({ name: each.name, blob: await blobOf(each) })))
        const lines = some.map((each) => (each.file ? fileSay(each.file) : madeSay({ ...each.drawing, pictures: [each.picture] })))
        return shown(`The user has ${open ? 'this open' : `${many(some.length, 'picture')} picked`}:\n${lines.join('\n')}`, blobs.length > 1 ? await sheet(blobs) : await alone(blobs[0]))
      })
    },

    show({ picture }, call) {
      return desk.on(call, async (bench) => {
        const one = bench.any(picture)
        await call.ui.open({ panel: 'imagine', context: one.file ? { file: one.key } : { picture: one.ref } })
        return `The user has a key in the app that opens ${one.name} in Imagine.`
      })
    },

    async delete({ pictures }) {
      await library.load()
      const refs = pictures.map((said) => library.find(said)?.ref ?? null)
      const none = pictures.filter((_, i) => !refs[i])
      if (none.length) throw new Error(`Imagine made no picture ${listed(none)}, so none was deleted. Files of the project are not deleted here.`)
      const n = await library.remove([...new Set(refs)])
      return `${many(n, 'picture')} deleted from what Imagine made. The user can take that back with undo.`
    },

    undo(_, call) {
      return desk.on(call, async ({ files: { steps }, by }) => {
        const last = steps.undoes((step) => step.by === by)
        if (!last) throw new Error(steps.undoes() ? 'You have no step to undo. What the user did, only they take back.' : 'There is nothing to undo.')
        await steps.undo((step) => step.id === last.id)
        return `Undone: ${quoted(last.title, 80)}.`
      })
    },
  }
}
