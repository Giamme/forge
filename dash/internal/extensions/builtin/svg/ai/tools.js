// tools.js: what an AI can do with the project's drawings. Each tool is in forge-extension.json under its name, with
// what it takes; here is what it does. A tool that changes something makes one step of it, in the AI's name, which the
// person sees at once and can take back; it answers what is there now, what is wrong with it, and how it looks.
import { findIcons, icons, LICENCE } from '../~kit/lucide.js'
import * as acts from '../doc/acts.js'
import { colorKey, colorsOf, recolor } from '../doc/colors.js'
import { check, told } from '../doc/check.js'
import { Draft, Drawing } from '../doc/drawing.js'
import { rescale, setView } from '../doc/edit.js'
import { CODES, sprite, svgIn } from '../doc/export.js'
import { differs, joined, said as familySaid, traits } from '../doc/family.js'
import { linesFor, styleOf, writtenAs } from '../doc/icon.js'
import { folderOf, nameOf, spelling } from '../doc/library.js'
import { isLocked, lockIn } from '../doc/lock.js'
import { boxOf, grown, isShape, viewOf } from '../doc/measure.js'
import { called, selectorOf } from '../doc/names.js'
import { filesFor, foldersIn, keyOf, notesOf, remember, remembered, TARGETS, wordsFor } from '../doc/pack.js'
import { placesOf } from '../doc/places.js'
import { find as findIn } from '../doc/style.js'
import { layout } from '../doc/tidy.js'
import { Source } from '../doc/tile.js'
import { attr } from '../doc/xml.js'
import { NORMAL } from '../trace/trace.js'
import { unlike } from '../view/picture.js'
import { forget, kindOf, pixelsOf, read as readPicture } from '../view/pixels.js'
import { contentOf } from '../view/tile.js'
import { tidied } from '../view/tidied.js'
import { bytes, sizeWords } from '../view/words.js'
import { arrange, change, paintIn, shape } from './change.js'
import { beside, inPlaces, isIcon, many, one, raster } from './look.js'
import { checkSay, colorsSay, count, filesSay, foldersSay, headOf, homeOf, lineOf, listed, outline, planSay, problemsSay, quoted, takeSay, textsSay } from './words.js'

const MOST = 60_000 // characters of one answer
const LINES = 12 // elements told of after a change
const JPEG = { type: 'image/jpeg', quality: 0.86 }
const PATIENCE = 560_000 // ms that the small model may take: a call ends after 600 s
// Why it was at its end before the drawing was.
const EARLY = {
  stopped: 'The user stopped it here: this is as far as it was.',
  late: 'Its time was over here: this is as far as it was. A smaller part of the picture, or by tracer, may do.',
  loops: 'It went round in circles here and was stopped: look at how far it came. With more freedom it may get further.',
}

const cut = (text, how) => (text.length > MOST ? `${text.slice(0, MOST)}\n… cut here, ${text.length - MOST} characters more. ${how}` : text)
const ended = (text) => (text.endsWith('\n') ? text : `${text}\n`)
const pathsOf = (entries) => entries.map((entry) => entry.path)
// titleOf is what the drawing of a picture is called: as somebody said, or as the picture.
// kept refuses a drawing in the place of another whose locked elements are not in it as they were.
async function kept(library, entry, text) {
  const had = await library.drawing(entry)
  const lock = had.root && lockIn(had.root)
  if (lock && !text.includes(had.source(lock))) throw new Error(`In ${entry.path} ${selectorOf(had, lock)} is locked: the user wants it left as it is. Nothing was drawn. Keep it in the new drawing as it stands there, change the others with change and arrange, or ask them to unlock it.`)
}

const titleOf = (from, said) => (said ?? from.name.replace(/\.\w+$/, '')).split('/').at(-1).replace(/\.svg$/i, '')
const what = (drawings) => listed(drawings.map(({ name }) => name), 1)
// keptAs is the file that a result was made into, while there is one.
const keptAs = (library, { kept }) => (kept && library.entry(kept) ? kept : null)
// did is what a step is called that does the same to many drawings: it names those that it changed.
const did = (word, drawings) => (paths) => `${word} ${what(drawings.filter(({ path }) => paths.includes(path)))}`
// colorIn is the colour that a field of a tool says.
function colorIn(name, said) {
  const key = colorKey(said)
  if (key && key !== 'currentcolor') return key
  throw new Error(`${name}: ${said} is no colour. Say one such as #1d4ed8.`)
}

// near are the icons of the set that an unknown name may have meant: those with all its words, or with one of them.
function near(all, name) {
  const words = name.toLowerCase().split(/[^a-z\d]+/).filter(Boolean)
  const whole = findIcons(all, words.join(' '))
  return whole.length ? whole : [...new Set(words.flatMap((word) => findIcons(all, word).slice(0, 8)))]
}

// toolsOf gives the handlers, by the tools' names. desk is where the projects' drawings lie (desk.js), tracing the tracer
// (view/tracing.js), room the small model (model/room.js), picture makes a canvas a part of an answer (forge.picture),
// and shown has an open page bring something before the person (~kit/show.js).
export function toolsOf(desk, { picture, tracing, room, shown }) {
  // ---- what is told

  // problemsOf are a drawing's, among those of its folder.
  async function problemsOf({ library }, entry) {
    await library.survey(library.entries.filter((other) => other.folder === entry.folder))
    return library.problems(entry, library.known(entry))
  }

  // tell answers a change of one drawing: what is there now, what is wrong with it, and how it looks.
  async function tell(bench, { path, drawing, keys = [] }, { look = true, head = '' } = {}) {
    const nodes = keys.map((key) => drawing.get(key)).filter((node) => node && node !== drawing.root)
    const lines = [head, headOf(path, drawing), ...nodes.slice(0, LINES).map((node) => lineOf(drawing, node))]
    if (nodes.length > LINES) lines.push(`… and ${nodes.length - LINES} more`)
    const wrong = await problemsOf(bench, bench.library.entry(path))
    if (wrong.length) lines.push('The check says:', ...problemsSay(wrong))
    return seen(lines, look && (await one(drawing)))
  }

  // tellMany answers a change of many: what is wrong with them now, and all of them on a sheet.
  async function tellMany(bench, paths, head, { look = true } = {}) {
    const { library } = bench
    const entries = paths.map((path) => library.entry(path)).filter(Boolean)
    if (entries.length === 1) return tell(bench, { path: paths[0], drawing: await library.drawing(entries[0]) }, { look, head })
    const wrong = []
    for (const entry of entries) wrong.push({ path: entry.path, problems: await problemsOf(bench, entry) })
    const say = checkSay(wrong.filter((each) => each.problems.length))
    return seen([head, ...(say.length ? ['The check says:', ...say] : [])], look && entries.length && (await sheetOf(bench, entries)))
  }

  const sheetOf = async ({ library }, entries, how) => many(await Promise.all(entries.slice(0, 160).map(async (entry) => ({ name: entry.name, drawing: await library.drawing(entry) }))), how)
  const seen = async (lines, canvas) => {
    const text = lines.filter(Boolean).join('\n')
    return canvas ? { content: [text, await picture(canvas)] } : text
  }
  const missing = (list, done) => (done.length < list.length ? ` ${listed(list.filter((path) => !done.includes(path)))}: nothing to change.` : '')

  // ---- what is drawn anew

  // asFile is what an AI wrote as the text of a file: the drawing alone, whatever stands around it, and one element a
  // line where it wrote all in one.
  function asFile(bench, name, svg) {
    const whole = new Drawing(svg.trim())
    const text = !whole.problem && /^<svg[^>]*\sxmlns=/.test(whole.text.slice(whole.root.from)) ? whole.text : svgIn(svg)
    if (text) return ended(text.includes('\n') ? text : layout(new Drawing(text), { lines: true }))
    const at = svg.search(/<svg[\s>]/i)
    throw new Error(at < 0 ? `There is no <svg> in what you gave for ${name}.` : `${name} does not read. ${bench.fault(new Drawing(svg.slice(at)))}`)
  }

  // asOthers makes a text one of the drawings that a folder holds: as large, with such lines and in their colour.
  function asOthers(text, set) {
    const draft = new Draft(new Drawing(text))
    joined(draft, set)
    return draft.drawing.text
  }

  // placed is a drawing's name and its folder: a name that is a path says its own.
  function placed(bench, said, folder) {
    const path = said?.includes('/') ? bench.inside(said) : null
    return { name: (path ?? said)?.split('/').at(-1).replace(/\.svg$/i, ''), folder: path === null ? folder : folderOf(path) }
  }

  const setOf = async ({ library }, folder) => {
    await library.survey(library.entries.filter((entry) => entry.folder === folder))
    return library.set(folder) ?? null
  }
  const setFor = async (bench, folder) => {
    const set = await setOf(bench, folder)
    if (set) return set
    throw new Error(`There is no set in ${homeOf(folder)} to match: it takes four drawings or more that have something in common. Leave match out, or give a style with the tool match.`)
  }

  // put is what becomes of new drawings, {name, text, folder, over}: files of the project, or results that wait for the
  // person. more goes with each result.
  async function put(bench, folder, files, { as, title, look, more = {}, head = '' }) {
    if (as === 'results') {
      const made = await bench.takes.add(...files.map(({ name, text, folder: own = folder }) => ({ text, title: name, folder: own, engine: 'ai', by: bench.by, ...more })))
      bench.tell(title ?? `Draw ${what(files)}`, { takes: made.map((take) => take.id) })
      const read = made.map((take) => ({ name: take.title, drawing: new Drawing(take.text) }))
      const lines = [head, 'They wait under Results, where the user takes what they want. Their ids:', ...made.map((take, i) => `- ${take.id} ${headOf(take.title, read[i].drawing)}`)]
      for (const { name, drawing } of read) {
        const wrong = check(drawing, { name }).map(told)
        if (wrong.length) lines.push(`The check says of ${name}:`, ...problemsSay(wrong))
      }
      return seen(lines, look && (read.length === 1 ? await one(read[0].drawing) : await many(read)))
    }
    const { paths } = await bench.act(title ?? `Add ${what(files)}`, (at, by) => acts.create(at, folder, files, by, title))
    const numbered = files.filter((file, i) => !file.over && nameOf(paths[i]) !== spelling(bench.library.namesIn(folderOf(paths[i]))).write(file.name))
    return tellMany(bench, paths, [head, `Now in the project: ${listed(paths, 40)}`, numbered.length ? `${listed(numbered.map((file) => file.name))}: there was one of that name already, so the new one has a number. replace true writes over it.` : ''].filter(Boolean).join('\n'), { look })
  }

  // redrawn is what becomes of a drawing that was made from a picture: {text, head, more}. The answer shows both.
  async function redrawn(bench, from, { name, folder: said, as = 'files', match = false, look = true }, { text: own, head, more, type }) {
    const { name: title, folder } = placed(bench, name ?? from.name.replace(/\.\w+$/, ''), bench.folder(said))
    const text = match ? asOthers(own, await setFor(bench, folder)) : own
    const answer = await put(bench, folder, [{ name: title, text: ended(text) }], { as, title: `Draw ${title} as an SVG`, look: false, more: { from: from.path, ...more }, head })
    return look ? { content: [answer, await picture(await beside(from, new Drawing(text)), type)] } : answer
  }

  // byModel has the small model draw a picture. That takes a while, in which the project's drawings are free for others.
  async function byModel({ picture: path, freedom = 0, ...rest }, call) {
    const until = performance.now() + PATIENCE
    const why = await room.missing()
    if (why) throw new Error(`${why} by tracer draws the picture at once.`)
    const from = await desk.on(call, async (bench) => {
      if (rest.match) await setFor(bench, bench.folder(rest.folder)) // or it would draw for nothing
      return readPicture(bench.picture(path))
    })
    try {
      const settings = { freedom: freedom / 100 }
      const { text, tokens, seconds, why: early } = await room.draw(from, { name: titleOf(from, rest.name), from: from.path, ...settings, signal: call.signal, until })
      if (!text) throw new Error(early === 'late' ? 'The small model did not come to it in time: it was at another picture, or is slow here. Try it again, or use by tracer.' : 'The user stopped it before anything was drawn.')
      const drawing = new Drawing(text)
      const layers = drawing.root.kids.filter((kid) => kid.name === 'g' && attr(kid, 'id')).map((kid) => `#${attr(kid, 'id')}`)
      const head = [
        `Drawn by the small model from ${from.path}, ${sizeWords(from)}: ${count([...drawing.elements.values()].filter(isShape).length, 'shape')} in ${count(colorsOf(drawing).length, 'colour')}, ${count(tokens, 'token')} in ${Math.round(seconds)} s.`,
        layers.length ? `Its layers: ${listed(layers, 20)}.` : '',
        EARLY[early] ?? '',
      ].filter(Boolean).join('\n')
      return await desk.on(call, (bench) => redrawn(bench, from, rest, { text, head, more: { engine: 'model', settings, tokens, seconds, ...(early && { why: early }) } }))
    } finally {
      forget(from)
    }
  }

  return {
    // ---- reading

    drawings({ folder, find, pictures: all = false }, call) {
      return desk.on(call, async (bench) => {
        const { library, takes } = bench
        const { pictures } = library
        const words = (find ?? '').toLowerCase().split(/\s+/).filter(Boolean)
        const entries = (folder === undefined ? library.entries : bench.entries({ folder })).filter(({ path }) => words.every((word) => path.toLowerCase().includes(word)))
        const lines = []
        if (!library.entries.length) lines.push(`${library.late ? 'No SVG files were found.' : 'This project has no SVG files yet.'} draw makes one, in ${homeOf(library.home)} unless you say a folder.`)
        else if (!entries.length) lines.push(`No drawing is called ${quoted(find)}.`)
        else {
          const folders = new Set(entries.map((entry) => entry.folder))
          await library.survey(library.entries.filter((entry) => folders.has(entry.folder)))
          lines.push(`${count(entries.length, 'drawing')}${folder === undefined && !find ? ' in the project' : ''}. A new one goes to ${homeOf(library.home)} unless you say a folder.`, ...foldersSay(library, entries))
        }
        if (library.missing) lines.push(library.missing)
        const waiting = takes.list.filter((take) => !keptAs(library, take))
        if (waiting.length) lines.push(`${count(waiting.length, 'result waits', 'results wait')} to be kept: the tool results lists them.`)
        if (pictures.length) lines.push(`${count(pictures.length, 'picture')} that trace can draw from${all ? '' : ', such as'}: ${listed(pathsOf(pictures), all ? 400 : 6)}`)
        return cut(lines.join('\n'), 'Say a folder.')
      })
    },

    read({ drawing: which, result, element, as = 'outline', depth }, call) {
      return desk.on(call, async (bench) => {
        const take = result === undefined ? null : bench.take(result)
        const entry = take ? null : bench.entry(which)
        const text = take ? take.text : await bench.library.text(entry)
        if (as === 'svg' && !element) return cut(text, 'Read one element, by element.')
        const drawing = take ? new Drawing(text) : await bench.drawing(entry)
        const nodes = element ? bench.keys(drawing, element).map((key) => drawing.get(key)) : [drawing.root]
        if (as === 'svg') return cut(nodes.map((node) => drawing.source(node)).join('\n'), 'Read fewer elements.')
        if (as === 'colors') return colorsSay(colorsOf(drawing)).join('\n') || 'It has no colour.'
        return cut([...(element ? [] : [headOf(take ? take.title : entry.path, drawing)]), ...nodes.map((node) => outline(drawing, node, { depth }))].join('\n'), 'Read one element, by element.')
      })
    },

    selection(_input, call) {
      return desk.on(call, async (bench) => {
        const { picked, library, takes } = bench
        if (picked?.open) {
          const entry = library.entry(picked.open)
          if (!entry) return `The user had ${picked.open} open, which is not there any more.`
          const drawing = await library.drawing(entry)
          const nodes = (picked.picked ?? []).flatMap((selector) => findIn(drawing, selector) ?? [])
          const lines = [`The user has a drawing open. ${headOf(entry.path, drawing)}`]
          if (nodes.length) lines.push(`Picked in it${picked.many > nodes.length ? `, the first ${nodes.length} of ${picked.many}` : ''}:`, ...nodes.flatMap((node) => [lineOf(drawing, node), drawing.source(node)]))
          else lines.push('Nothing in it is picked.')
          return cut(lines.join('\n'), 'Read one of them, by element.')
        }
        const marked = (picked?.marked ?? []).filter((path) => library.entry(path))
        const waiting = (picked?.takes ?? []).map((id) => takes.get(id)).filter(Boolean)
        if (marked.length) return `Marked in the gallery${picked.many > marked.length ? `, the first ${marked.length} of ${picked.many}` : ''}:\n${marked.map((path) => `- ${path}`).join('\n')}`
        if (waiting.length) return `Marked among the results:\n${waiting.map(takeSay).join('\n')}`
        return `The user has no drawing open and none marked.${picked?.folder ? ` They look at the folder ${picked.folder}.` : ''}`
      })
    },

    look({ drawings, folder, results, picture: path, element, ground, size }, call) {
      return desk.on(call, async (bench) => {
        if (path !== undefined) {
          const shown = await readPicture(bench.picture(path))
          const answer = await seen([`${shown.path}: ${sizeWords(shown)}, ${bytes(shown.size)}`], null)
          const block = await picture(raster(shown), JPEG)
          forget(shown)
          return { content: [answer, block] }
        }
        const list = results?.length
          ? results.map((id) => bench.take(id)).map((take) => ({ path: take.title, name: take.title, drawing: new Drawing(take.text) }))
          : await Promise.all(bench.entries({ drawings, folder }).map(async (entry) => ({ path: entry.path, name: entry.name, drawing: await bench.library.drawing(entry) })))
        if (list.length > 1) {
          if (element) throw new Error('An element is looked at in one drawing: say which.')
          return seen([list.length > 160 ? `The first 160 of ${list.length}:` : `${list.length} drawings${ground === 'dark' ? ', on a dark ground' : ''}:`], await many(list, { ground }))
        }
        const [{ path: from, drawing }] = list
        if (drawing.problem) throw new Error(`${from} does not read. ${bench.fault(drawing)}`)
        let box = null
        if (element) {
          box = boxOf(drawing, drawing.get(bench.key(drawing, element)), { ink: true })
          if (!box) throw new Error(`${element} draws nothing.`)
        }
        return seen([headOf(from, drawing), `The numbers beside it are its own units${!element && isIcon(drawing) ? '; at the right it is as people see it at 16, 20, 24, 32 and 48 pixels, on light and on dark' : ''}.`], await one(drawing, { ground, box, long: size }))
      })
    },

    results(_input, call) {
      return desk.on(call, async ({ takes, library }) => (takes.list.length ? takes.list.map((take) => takeSay({ ...take, kept: keptAs(library, take) })).join('\n') : 'There are no results. draw and trace make them with as "results".'))
    },

    check({ drawings, folder }, call) {
      return desk.on(call, async (bench) => {
        const entries = bench.entries({ drawings, folder })
        const all = []
        for (const entry of entries) all.push({ path: entry.path, problems: await problemsOf(bench, entry) })
        const wrong = all.filter((each) => each.problems.length)
        if (!wrong.length) return `${entries.length === 1 ? `${entries[0].path} is` : `All ${entries.length} are`} fine: it finds nothing.`
        if (entries.length === 1) return [entries[0].path, ...problemsSay(wrong[0].problems)].join('\n')
        return cut([`${wrong.length} of ${entries.length} drawings have something:`, ...checkSay(wrong)].join('\n'), 'Say a folder, or fewer drawings.')
      })
    },

    // ---- new drawings

    draw({ drawings, folder: said, as = 'files', match = false, replace = false, request, look = true }, call) {
      return desk.on(call, async (bench) => {
        const { library } = bench
        const asked = request === undefined ? null : await bench.asked(request)
        const folder = bench.folder(said ?? asked?.folder)
        const files = []
        for (const { name, svg } of drawings) {
          const { name: plain, folder: own } = placed(bench, name, folder)
          let text = asFile(bench, plain, svg)
          if (match) {
            text = asOthers(text, await setFor(bench, own))
          }
          const there = library.entry(`${own ? `${own}/` : ''}${plain}.svg`) ?? library.entries.find((entry) => entry.folder === own && entry.name === spelling(library.namesIn(own)).write(plain))
          if (replace && there) await kept(library, there, text)
          files.push({ name: plain, text, folder: own, over: replace && there ? there.path : null })
        }
        return put(bench, folder, files, { as: request === undefined ? as : 'results', title: files.every((file) => file.over) ? `Draw ${what(files)} anew` : null, look, more: asked ? { about: asked.words, request } : {} })
      })
    },

    trace({ by = 'tracer', ...input }, call) {
      if (by === 'model') return byModel(input, call)
      const { picture: path, kind = 'auto', colors, detail, smooth, corners, ground, gradients, paint } = input
      return desk.on(call, async (bench) => {
        const from = await readPicture(bench.picture(path))
        try {
          const how = kind === 'auto' ? kindOf(from) : kind
          const share = (value) => (value === undefined ? undefined : value / 100)
          const told = Object.fromEntries(Object.entries({ kind: how, colors, detail: share(detail), smooth: share(smooth), corners: share(corners), ground, gradients, paint: paint && paintIn(paint) }).filter(([, value]) => value !== undefined))
          const pixels = pixelsOf(from, how)
          const done = await tracing.trace(pixels, { ...NORMAL, ...told })
          const off = ['drawing', 'photo', 'pixels'].includes(done.kind) ? await unlike(done.text, pixelsOf(from, 'photo'), done.gone) : null
          const KINDS = { drawing: 'a drawing', photo: 'a photo', ink: 'ink of one colour', lines: 'lines', pixels: 'pixel art' }
          const head = `Traced from ${from.path}, ${sizeWords(from)}, as ${KINDS[done.kind]}: ${count(done.shapes, 'shape')} in ${count(colorsOf(new Drawing(done.text)).length, 'colour')}${off === null ? '' : `. ${off < 0.0005 ? 'It looks the same' : `It differs from the picture in ${(off * 100).toFixed(1)} % of its area`}`}.`
          return await redrawn(bench, from, input, { text: done.text, head, more: { engine: 'tracer', settings: { ...NORMAL, ...told } }, type: how === 'photo' ? JPEG : undefined })
        } finally {
          forget(from)
        }
      })
    },

    async find_icons({ find, each = 8, look = true }) {
      const all = await icons()
      const lines = []
      const found = new Set()
      for (const words of [find].flat()) {
        const names = findIcons(all, words).slice(0, each)
        for (const name of names) found.add(name)
        lines.push(`${words}: ${names.length ? names.map((name) => `${name}${all.get(name)[0] ? ` (${all.get(name)[0].split(', ').slice(0, 5).join(', ')})` : ''}`).join('; ') : 'nothing'}`)
      }
      const style = styleOf(null)
      return seen(lines, look && found.size && (await many([...found].map((name) => ({ name, drawing: new Drawing(writtenAs(all.get(name)[1], style)) })))))
    },

    add_icons({ icons: asked, folder: said, size, lines, ends, corners, color, as = 'files', look = true }, call) {
      return desk.on(call, async (bench) => {
        const all = await icons()
        const folder = bench.folder(said)
        const own = styleOf(await setOf(bench, folder))
        const box = size ? { width: size, height: size } : own
        const style = { ...own, ...box, lines: lines ?? (size && size !== own.width ? Number(linesFor(box)) : own.lines), ends: ends === 'flat' ? 'butt' : (ends ?? own.ends), corners: { sharp: 'miter', cut: 'bevel' }[corners] ?? corners ?? own.corners, paint: color === undefined ? own.paint : paintIn(color) }
        const files = asked.map((each) => {
          const { icon, name = icon } = typeof each === 'string' ? { icon: each } : each
          if (!all.has(icon)) throw new Error(`The set has no icon ${icon}. ${near(all, icon).length ? `Near it: ${listed(near(all, icon), 8)}.` : 'find_icons finds one by what it stands for.'}`)
          return { ...placed(bench, name, folder), text: writtenAs(all.get(icon)[1], style, LICENCE) }
        })
        return put(bench, folder, files, { as, title: null, look, more: {}, head: '' })
      })
    },

    keep({ results, folder: said, names = [] }, call) {
      return desk.on(call, async (bench) => {
        const takes = results.map((id) => bench.take(id))
        const folder = bench.folder(said)
        const { paths } = await bench.act(`Keep ${takes.length === 1 ? takes[0].title : `${takes.length} results`}`, (at, by) => acts.create(at, folder, takes.map((take, i) => ({ ...placed(bench, names[i] ?? take.title.replaceAll('/', ' '), folder), text: ended(take.text) })), by))
        for (const [i, take] of takes.entries()) await bench.takes.set(take.id, { kept: paths[i] })
        return `In the project now: ${listed(paths, 60)}`
      })
    },

    // ---- one drawing's elements

    change({ drawing: which, changes, title, look = true }, call) {
      return desk.on(call, async (bench) => {
        const entry = bench.entry(which)
        const done = await bench.change(entry, title ?? `Change ${entry.name}`, (draft) => [...new Set(changes.flatMap((each) => change(bench, draft, each)))])
        return done ? tell(bench, done, { look }) : 'Nothing changed: it was so already.'
      })
    },

    arrange({ drawing: which, title, look = true, ...said }, call) {
      return desk.on(call, async (bench) => {
        const entry = bench.entry(which)
        const drawing = await bench.drawing(entry)
        const nodes = said.elements.flatMap((selector) => bench.keys(drawing, selector)).map((key) => drawing.get(key))
        const done = await bench.change(entry, title ?? `${said.copy ? 'Copy' : 'Arrange'} ${called(nodes)}`, (draft) => arrange(bench, draft, said))
        return done ? tell(bench, done, { look }) : 'Nothing changed: it lies there already.'
      })
    },

    combine({ drawing: which, elements, how, title, look = true }, call) {
      return desk.on(call, async (bench) => {
        const entry = bench.entry(which)
        const WORDS = { join: 'Join', cut: 'Cut', overlap: 'Keep the overlap of', exclude: 'Exclude', split: 'Take apart', path: 'Make paths of' }
        const done = await bench.change(entry, title ?? `${WORDS[how]} ${elements.length === 1 ? 'a shape' : `${elements.length} shapes`}`, (draft) => shape(bench, draft, { elements, how }))
        if (!done) return 'Nothing changed: it was so already.'
        return tell(bench, done, { look, head: done.keys.length ? '' : 'Nothing was left of them: the shapes have no part in common.' })
      })
    },

    // ---- drawings, one or many

    recolor({ drawings, folder, colors, look = true }, call) {
      return desk.on(call, async (bench) => {
        const entries = bench.entries({ drawings, folder })
        for (const { from, to } of colors) {
          if (from !== 'all' && !colorKey(from)) throw new Error(`“${from}” is no colour that a drawing could have. Say it as read gives it, or all.`)
          paintIn(to)
        }
        const met = new Set()
        // What the user locked keeps its colours.
        const loose = (color) => ({ ...color, uses: color.uses.filter(({ node }) => !isLocked(node)) })
        const own = (color) => {
          const one = colors.find(({ from }) => from === 'all' || colorKey(from) === color.key)
          if (one) met.add(one)
          return one
        }
        const { changed } = await bench.act(did('Colour', entries), (at, by) => acts.change(at, pathsOf(entries), { title: did('Colour', entries), by }, (draft) => draft.do((step, drawing) => colorsOf(drawing).map(loose).forEach((color) => color.uses.length && own(color) && recolor(step, color, own(color).to)))))
        if (!changed.length) {
          const there = [...new Set((await Promise.all(entries.slice(0, 40).map((entry) => bench.library.drawing(entry)))).flatMap((drawing) => colorsOf(drawing).map((color) => color.value)))]
          return `Nothing changed: no such colour is in ${entries.length === 1 ? 'it' : 'them'}. ${there.length ? `There ${there.length === 1 ? 'is' : 'are'} ${listed(there, 20)}.` : ''}`
        }
        const unmet = colors.filter((one) => !met.has(one)).map(({ from }) => from)
        return tellMany(bench, changed, `${count(changed.length, 'drawing')} coloured.${missing(pathsOf(entries), changed)}${unmet.length ? ` No ${listed(unmet)} ${entries.length === 1 ? 'was in it' : 'was in any'}.` : ''}`, { look })
      })
    },

    resize({ drawings, folder, width, height, margin = 0, how = 'scale', look = true }, call) {
      return desk.on(call, async (bench) => {
        const entries = bench.entries({ drawings, folder })
        if (how !== 'crop' && width === undefined && height === undefined) throw new Error('Say the width, the height, or both.')
        const { changed } = await bench.act(did('Size', entries), (at, by) =>
          acts.change(at, pathsOf(entries), { title: did('Size', entries), by }, (draft) => {
            const { drawing } = draft
            const view = viewOf(drawing)
            if (how === 'crop') {
              const box = boxOf(drawing, drawing.root, { ink: true })
              return void (box?.width > 0 && box.height > 0 && setView(draft, grown(box, margin)))
            }
            const size = { width: width ?? (view.width * height) / view.height, height: height ?? (view.height * width) / view.width }
            if (how === 'page') setView(draft, { x: view.x - (size.width - view.width) / 2, y: view.y - (size.height - view.height) / 2, ...size })
            else rescale(draft, size, margin ? { margin, tight: true } : undefined)
            return undefined
          }),
        )
        return changed.length ? tellMany(bench, changed, `${count(changed.length, 'drawing')} sized.${missing(pathsOf(entries), changed)}`, { look }) : 'Nothing changed: it was so already.'
      })
    },

    match({ drawings, folder, like, size, lines, ends, corners, color, look = true }, call) {
      return desk.on(call, async (bench) => {
        const entries = bench.entries({ drawings, folder })
        const given = { size: size && `${size} × ${size}`, lines: lines === undefined ? undefined : `${lines}`, ends: ends === 'flat' ? 'butt' : ends, corners: { sharp: 'miter', cut: 'bevel' }[corners] ?? corners, paint: color && (colorKey(color) ?? paintIn(color)) }
        const shared = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined).map(([name, value]) => [name, { value, n: 1 }]))
        const set = like === undefined && Object.keys(shared).length ? null : await likeOf(bench, like ?? entries[0].folder)
        const wanted = { many: 1, shared: { ...set?.shared, ...shared } }
        const { changed } = await bench.act(did('Match', entries), (at, by) => acts.change(at, pathsOf(entries), { title: did('Match', entries), by }, (draft) => void (differs(traits(draft.drawing), wanted).length && joined(draft, wanted))))
        const say = `To be like: ${familySaid(wanted)}.`
        return changed.length ? tellMany(bench, changed, `${count(changed.length, 'drawing')} matched. ${say}${missing(pathsOf(entries), changed)}`, { look }) : `Nothing changed: ${entries.length === 1 ? 'it is' : 'they are'} so already. ${say}`
      })
    },

    mend({ drawings, folder, what: ids, look = true }, call) {
      return desk.on(call, async (bench) => {
        const entries = bench.entries({ drawings, folder })
        const before = []
        for (const entry of entries) before.push({ path: entry.path, problems: await problemsOf(bench, entry) })
        const wrong = before.filter((each) => each.problems.length)
        if (!wrong.length) return 'Nothing to mend: the check finds nothing.'
        const { changed } = await bench.act(did('Mend', entries), (at, by) =>
          acts.change(at, pathsOf(entries), { title: did('Mend', entries), by }, (draft, path) => acts.mended(draft, ids?.length ? ids : null, { name: nameOf(path), set: bench.library.set(folderOf(path)) })),
        )
        if (!changed.length) return cut([ids?.length ? `Nothing changed: the check finds none of ${listed(ids)} there that has a fix. It says:` : 'Nothing was mended: what the check finds has no fix, or could only be better and is mended by its id. It says:', ...checkSay(wrong)].join('\n'), 'Say fewer drawings.')
        return tellMany(bench, changed, `${count(changed.length, 'drawing')} mended.`, { look })
      })
    },

    tidy({ drawings, folder }, call) {
      return desk.on(call, async (bench) => {
        const entries = bench.entries({ drawings, folder })
        const before = new Map(entries.map((entry) => [entry.path, entry.size]))
        const { changed } = await bench.act(did('Tidy', entries), (at, by) => acts.change(at, pathsOf(entries), { title: did('Tidy', entries), by }, async (draft) => (await tidied(bench.library.aside, draft.drawing)).drawing))
        if (!changed.length) return 'Tidy already.'
        const sum = (of) => changed.reduce((all, path) => all + of(path), 0)
        return `${count(changed.length, 'drawing')} tidied, and ${changed.length === 1 ? 'it looks' : 'they look'} the same: ${bytes(sum((path) => before.get(path)))} are now ${bytes(sum((path) => bench.library.entry(path)?.size ?? 0))}.`
      })
    },

    // ---- as files

    export({ drawings, folder, as }, call) {
      return desk.on(call, async (bench) => {
        const entries = bench.entries({ drawings, folder })
        const files = await Promise.all(entries.map(async (entry) => ({ path: entry.path, drawing: await bench.drawing(entry) })))
        if (as === 'sprite') return cut(sprite(files), 'Say fewer drawings.')
        const code = CODES.find((each) => each.id === as)
        const texts = files.map(({ path, drawing }) => ({ path, text: code.write(drawing, path) }))
        return cut(texts.length === 1 ? texts[0].text : texts.map(({ path, text }) => `==== ${path}\n${text}`).join('\n'), 'Say fewer drawings.')
      })
    },

    // app_icons makes the icons of an app of a drawing. What is not said is as it was when they were made last, or as it
    // seems best.
    app_icons({ drawing: which, for: asked, folders: to = {}, make = true, look = true, ...how }, call) {
      return desk.on(call, async (bench) => {
        const { library } = bench
        const entry = bench.entry(which)
        const drawing = await bench.drawing(entry)
        const last = (await remembered(call)).find(({ path }) => path === entry.path)
        const said = { ...last?.said, ...planned(how) }
        const source = new Source(drawing, said.part)
        if (source.empty) throw new Error(`Nothing is drawn in ${entry.path}.`)
        if (how.part && !source.parts) throw new Error(`${entry.path} is no mark with a name beside it that could be told apart: leave part out.`)
        const plan = source.plan(said)
        const on = asked ?? last?.on ?? ['web', 'install']
        const paths = [...library.entries, ...library.pictures].map(({ path }) => path)
        const own = { ...last?.folders, ...Object.fromEntries(Object.entries(to).map(([target, folder]) => [target, bench.folder(folder)])) }
        const folders = { ...foldersIn(paths), ...own }
        const files = filesFor(TARGETS.map(({ id }) => id).filter((id) => on.includes(id)), folders, paths, source)
        const places = placesOf(source, plan, on)
        const notes = notesOf(source, plan, on.includes('web') ? source.tab(plan).text : null)
        const lines = [planSay(source, plan), ...notes]
        const shown = async () => look && (await inPlaces(places))
        if (!make) return seen([`Nothing is written yet. This is how ${entry.path} would be as the app's icons.`, ...lines, 'The files would be:', ...filesSay(files)], await shown())
        const contents = []
        for (const file of files) contents.push({ path: file.path, content: await contentOf(file, source, plan) })
        const title = `Make the app’s icons from ${entry.name}`
        await bench.act(title, (at, by) => acts.put(at, contents, { title, by }), { icons: entry.path })
        await remember(call, { path: entry.path, said, on, folders: own, key: keyOf(source, plan, files) })
        const over = files.filter(({ path }) => paths.includes(path))
        const texts = wordsFor(files, folders, { ground: plan.ground, name: bench.project.name })
        return seen(
          [
            `${count(files.length, 'file')} made of ${entry.path}, as one step:`,
            ...filesSay(files),
            over.length ? `${count(over.length, 'file')} took the place of what was there: ${listed(over.map(({ path }) => path), 20)}. undo brings that back.` : '',
            ...lines,
            texts.length ? 'What names them is still to be written, and the studio writes no such files. Do it yourself where you can, in the files that the project has for it; or tell the user that App icons in SVG Studio can have a run do it.' : '',
            ...textsSay(texts),
          ],
          await shown(),
        )
      })
    },

    move({ drawings, folder: said, name }, call) {
      return desk.on(call, async (bench) => {
        const entries = bench.entries({ drawings })
        if (said === undefined && name === undefined) throw new Error('Say a folder to move to, or a name.')
        if (name !== undefined && entries.length > 1) throw new Error('A name is for one drawing.')
        const { name: plain, folder } = placed(bench, name, said === undefined ? undefined : bench.folder(said))
        let paths = pathsOf(entries)
        if (folder !== undefined) ({ paths } = await bench.act(`Move ${what(entries)}`, async (at, by) => ({ paths: await acts.moveTo(at, paths, folder, by) })))
        if (plain !== undefined) ({ paths } = await bench.act(`Rename ${what(entries)}`, async (at, by) => ({ paths: [await acts.rename(at, paths[0], plain, by)] })))
        return `Now ${listed(paths, 60)}. Code that names the old ${entries.length === 1 ? 'file' : 'files'} is not changed.`
      })
    },

    copy({ drawing: which, name, folder: said, ground, look = true }, call) {
      return desk.on(call, async (bench) => {
        const entry = bench.entry(which)
        const { name: plain, folder } = placed(bench, name, said === undefined ? entry.folder : bench.folder(said))
        const text = await bench.library.text(entry)
        const copy = acts.copyOf({ name: entry.name, text }, spelling(bench.library.namesIn(folder)), ground)
        if (ground && copy.text === text) throw new Error(`Nothing of ${entry.name} is lost on a ${ground} ground: it needs no other one there.`)
        const title = ground ? `Make ${entry.name} for a ${ground} ground` : `Copy ${entry.name}`
        const { paths } = await bench.act(title, async (at, by) => acts.create(at, folder, [{ name: plain ?? (ground || folder === entry.folder ? copy.name : entry.name), text: copy.text }], by, title))
        const say = `The copy is ${paths[0]}.`
        return ground && look ? seen([say], await sheetOf(bench, [bench.library.entry(paths[0])], { ground })) : say
      })
    },

    remove({ drawings = [], results = [] }, call) {
      return desk.on(call, async (bench) => {
        if (!drawings.length && !results.length) throw new Error('Say which drawings, or which results.')
        const entries = drawings.length ? bench.entries({ drawings }) : []
        const takes = results.map((id) => bench.take(id))
        if (entries.length) await bench.act(`Delete ${what(entries)}`, async (at, by) => (await acts.removeAll(at, pathsOf(entries), by), { paths: [] }))
        if (takes.length) await bench.takes.remove(...takes.map((take) => take.id))
        return [entries.length ? `Deleted: ${listed(pathsOf(entries), 40)}. undo brings ${entries.length === 1 ? 'it' : 'them'} back.` : '', takes.length ? `${count(takes.length, 'result is', 'results are')} gone.` : ''].filter(Boolean).join('\n')
      })
    },

    undo({ steps: n = 1 }, call) {
      return desk.on(call, async (bench) => {
        const { steps, by } = bench
        const done = []
        while (done.length < n) {
          const last = steps.undoes((step) => step.by === by)
          if (!last) break
          await steps.undo((step) => step.id === last.id)
          done.push(last)
        }
        if (!done.length) throw new Error(steps.undoes() ? 'You have no step to undo. What the user did, only they take back.' : 'There is nothing to undo.')
        await bench.library.load()
        bench.tell(`Undo ${done.length > 1 ? count(done.length, 'step') : done[0].title}`, { marks: [...new Set(done.flatMap((step) => step.files.map((file) => file.path)))].map((path) => ({ path, refs: [] })) })
        return `Undone: ${done.map((step) => quoted(step.title, 80)).join(', ')}.`
      })
    },

    show({ drawing: which, folder }, call) {
      return desk.on(call, async (bench) => {
        const context = folder === undefined ? { file: bench.entry(which).path } : { folder: bench.folder(folder) }
        const { file } = context
        if (context.folder && !bench.library.entries.some((entry) => `${entry.folder}/`.startsWith(`${context.folder}/`))) throw new Error(`There is no drawing in ${folder}. The tool drawings lists the folders.`)
        const what = file ? nameOf(file) : context.folder || 'all drawings'
        if (await shown(call, { project: bench.project.id, by: bench.by, title: `shows ${what}`, ...context })) return `The user has ${what} before them now.`
        await call.ui.open({ panel: 'studio', ...(file && { document: file, tab: false }), context })
        return 'The user has a key in the app that brings it before them.'
      })
    },
  }

  // planned is what a call of app_icons says of the plan, as doc/tile.js has it.
  function planned({ part, ground, ink, space, corners, own_ground: lifts, tab, tab_color: tint, tab_light: adapts, tab_thick: thick }) {
    const said = {
      part,
      ground: ground && colorIn('ground', ground),
      ink: ink && colorIn('ink', ink),
      room: space === undefined ? undefined : space / 100,
      round: corners === undefined ? undefined : corners / 100,
      lifts,
      tab,
      tint: tint === 'none' ? null : tint && colorIn('tab_color', tint),
      adapts,
      thick,
    }
    return Object.fromEntries(Object.entries(said).filter(([, value]) => value !== undefined))
  }

  // likeOf is what drawings are to be like: a folder's set, or one drawing.
  async function likeOf(bench, like) {
    const { library } = bench
    const folder = bench.inside(like)
    if (library.entries.some((entry) => entry.folder === folder)) {
      const set = await setOf(bench, folder)
      if (set) return set
      throw new Error(`The drawings in ${homeOf(folder)} have too little in common to match. Say one drawing in like, or the size, lines and colour.`)
    }
    const own = traits(await bench.drawing(bench.entry(like)))
    return { many: 1, shared: Object.fromEntries(Object.entries(own).filter(([name, value]) => name !== 'moves' && value !== undefined && value !== 'many' && value !== 'none').map(([name, value]) => [name, { value, n: 1 }])) }
  }
}
