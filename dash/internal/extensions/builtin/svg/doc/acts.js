// acts.js: what a person or an AI does to the project's drawings as files: each act is one step, over as many files as it
// takes, and is taken back as one.
import { check, inTurn } from './check.js'
import { colorKey, colorsOf, recolor } from './colors.js'
import { Draft, Drawing } from './drawing.js'
import { apart, traits } from './family.js'
import { forGround } from './inks.js'
import { folderOf, free, nameOf, pathOf, plainName, spelling } from './library.js'

const many = (paths, word = 'drawing') => (paths.length === 1 ? nameOf(paths[0]) : `${paths.length} ${word}s`)
const invalid = (message) => Object.assign(new Error(message), { kind: 'invalid' })

// change makes the same change to many drawings: fn gets a draft of each, and its path. Files that do not read stay as
// they are. title is words, or answers them for the paths that were changed. It answers {step, changed: [paths]}.
export async function change({ steps }, paths, { title, by }, fn) {
  const changed = []
  const step = await steps.run({ title: typeof title === 'function' ? () => title(changed) : title, by }, async (work) => {
    for (const path of paths) {
      const text = await work.read(path)
      const drawing = text === null ? null : new Drawing(text)
      if (!drawing?.root || drawing.problem) continue
      const draft = new Draft(drawing)
      const next = (await fn(draft, path)) ?? draft
      const now = next instanceof Drawing ? next.text : next.drawing.text
      if (now === text) continue
      await work.write(path, now, text)
      changed.push(path)
    }
  })
  return { step, changed }
}

// recolorAll puts one colour in another's place in many drawings. color is a key of colorsOf.
export const recolorAll = (at, paths, color, to, by) =>
  change(at, paths, { title: (changed) => `Colour ${many(changed)}`, by }, (draft) =>
    draft.do((change, drawing) => {
      const own = colorsOf(drawing).find((one) => one.key === color)
      if (own && colorKey(to) !== color) recolor(change, own, to)
    }),
  )

// mended does on a draft what a check offers to do about some problems, by their ids, or about every one that is wrong.
// set is the family it should be like.
export function mended(draft, ids, { name = '', set = null } = {}) {
  const wanted = ({ id, lamp }) => (ids ? [ids].flat().includes(id) : lamp !== 'info')
  const find = () => inTurn([...check(draft.drawing, { name }), ...(set ? apart(traits(draft.drawing), set) : [])])
  // One fix can change what the next finds: each is looked for again.
  const done = new Set()
  for (let next; (next = find().find((one) => one.fix && !done.has(one.id) && wanted(one))); ) {
    done.add(next.id)
    next.fix.run(draft)
  }
}

export const mend = (at, paths, id, by, { set = null } = {}) =>
  change(at, paths, { title: id ? 'Mend a problem' : (changed) => `Mend ${many(changed)}`, by }, (draft, path) => mended(draft, id, { name: nameOf(path), set }))

// create makes files of texts: [{name, text, folder, over}], in a folder unless one has its own, each with a name nobody
// has, written as the others there are. over is the path of a file that one takes the place of. With some, one that the
// app refuses, which does not read as a drawing or is too large, does not keep the others out. It answers their paths, and
// what is left out: {name, error} each.
export async function create({ steps, library }, folder, files, by, title = null, { some = false } = {}) {
  const paths = []
  const left = []
  const as = (of) => spelling(library.namesIn(of))
  const added = () => `Add ${files.length === 1 ? as(files[0].folder ?? folder).write(files[0].name) : many(paths)}`
  const step = await steps.run({ title: title ?? added, by }, async (work) => {
    for (const { name, text, folder: own = folder, over = null } of files) {
      const path = over ?? free(own, as(own).write(name), (one) => library.has(one) || paths.includes(one), as(own))
      try {
        await (over ? work.write(path, text) : work.create(path, text))
        paths.push(path)
      } catch (error) {
        if (!some || !/^(invalid|permission|too_large)$/.test(error.kind)) throw error
        left.push({ name, error })
      }
    }
    if (!paths.length) throw left[0].error
  })
  return { step, paths, left }
}

// put makes files of texts and of bytes, {path, content} each, in the place of those that are there.
export async function put({ steps }, files, { title, by }) {
  const step = await steps.run({ title, by }, async (work) => {
    for (const { path, content } of files) {
      const there = await work.has(path)
      if (there && typeof content === 'string') {
        await work.write(path, content)
        continue
      }
      if (there) await work.remove(path)
      await work.create(path, content)
    }
  })
  return { step, paths: files.map(({ path }) => path) }
}

// rename gives a file another name in its folder: the one that was given, where a file can have it.
export async function rename({ steps, library }, path, name, by) {
  const plain = name.trim().replace(/\.svg$/i, '')
  const to = pathOf(folderOf(path), /^\w[\w.-]{0,99}$/.test(plain) ? plain : spelling(library.namesIn(folderOf(path))).write(plain))
  if (to === path) return path
  if (library.has(to) && to.toLowerCase() !== path.toLowerCase()) throw invalid(`${nameOf(to)} is there already`)
  await steps.run({ title: `Rename ${nameOf(path)}`, by }, (work) => work.move(path, to))
  return to
}

// moveTo puts files into another folder; one whose name is taken there gets a number.
export async function moveTo({ steps, library }, paths, folder, by) {
  const out = []
  const as = spelling(library.namesIn(folder))
  await steps.run({ title: `Move ${many(paths)}`, by }, async (work) => {
    for (const path of paths) {
      if (folderOf(path) === folder) {
        out.push(path)
        continue
      }
      const to = free(folder, nameOf(path), (one) => library.has(one) || out.includes(one), as)
      await work.move(path, to)
      out.push(to)
    }
  })
  return out
}

export const removeAll = ({ steps }, paths, by) =>
  steps.run({ title: `Delete ${many(paths)}`, by }, async (work) => {
    for (const path of paths) await work.remove(path)
  })

// copyOf is a file's name and text for a copy of it. One for a ground, light or dark, is seen there, and is called so.
export function copyOf({ name, text }, as, ground = null) {
  if (!ground) return { name: as.after(name, 'copy'), text }
  const draft = new Draft(new Drawing(text))
  forGround(draft, ground)
  return { name: as.after(as.after(plainName(name), 'on'), ground), text: draft.drawing.text }
}

// copyAll puts a copy of each file beside it, or with a ground one that is seen on it.
export async function copyAll({ steps, library }, paths, by, { ground = null } = {}) {
  const out = []
  await steps.run({ title: ground ? `Make ${many(paths)} for a ${ground} ground` : `Copy ${many(paths)}`, by }, async (work) => {
    // As the files are now: what the library has of one is from its last look, before a change just made in the editor.
    const files = await Promise.all(paths.map(async (path) => ({ path, text: (await work.look(path))?.text ?? (await library.text(library.entry(path))) })))
    for (const { path, text } of files) {
      const as = spelling(library.namesIn(folderOf(path)))
      const copy = copyOf({ name: nameOf(path), text }, as, ground)
      const to = free(folderOf(path), copy.name, (one) => library.has(one) || out.includes(one), as)
      await work.create(to, copy.text)
      out.push(to)
    }
  })
  return out
}
