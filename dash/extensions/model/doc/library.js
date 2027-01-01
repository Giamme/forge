// library.js: what a project has of 3D: its models, each a folder in models/ with a scene.json, and the .glb, .gltf
// and .obj files it keeps, wherever they are.
import { fileName } from '../~kit/names.js'
import { keyOf } from '../geo/picture.js'
import { Stamps, stampOf } from '../out/stamp.js'
import { FILE } from './doc.js'
import { EMPTY, readScene } from './scene.js'
import { FOLDER, at } from './steps.js'

export const FILES = ['glb', 'gltf', 'obj']
const PARTS = ['bin', 'mtl', 'png', 'jpg', 'jpeg', 'webp'] // what lies beside them, and the pictures of materials
const FULL = 2000 // entries the app lists at once
const MOMENT = 400 // ms that the project's .glb files get to say of which model they are, before the rest goes on

export const SHELF = 'shelf'
export const baseOf = (path) => path.slice(path.lastIndexOf('/') + 1)
export const folderOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')
export const stemOf = (path) => baseOf(path).replace(/\.[^.]+$/, '')

// slugOf is a name as a folder: "Desk lamp!" is desk-lamp.
export const slugOf = (words) => fileName(words)

// wordsOf is a folder's or a file's name as a person would write it: desk-lamp is Desk lamp, and DeskLamp is Desk Lamp.
export const wordsOf = (name) => {
  const words = name.replace(/[-_]+/g, ' ').replace(/(\p{Ll})(?=\p{Lu})/gu, '$1 ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : name
}

// titleOf is what a person would call a file: by its own name, or by that of its folder where its own says nothing, as of
// a model that was downloaded. old_car/scene.gltf is Old car.
const SAYS_NOTHING = /^(scene|models?|mesh|objects?|untitled|export|source|assets|gltf|glb|obj)$/i
export const titleOf = (path) => wordsOf([stemOf(path), ...folderOf(path).split('/').reverse()].find((name) => name && !SAYS_NOTHING.test(name)) ?? stemOf(path))

// placeOf is where in the project somebody means, by a path as they write it.
export function placeOf(said) {
  const path = String(said).trim().replace(/[\\/]+/g, '/').replace(/^(\.?\/)+/, '')
  if (path.split('/').some((one) => one === '..' || !one)) throw new Error(`${said} is not in the project.`)
  return path
}

// isBaked says whether a file was made of a model as a piece of it, and lies in its folder: the frozen body of an object
// (ai/paint.js), or a .glb beside pictures for a program (out/textures.js).
export const BAKED = 'baked'
export const TEXTURES = 'textures'
export const isBaked = (path) => path.startsWith(`${FOLDER}/`) && [BAKED, TEXTURES].includes(path.split('/')[2])

// modelsIn are the models among files of models/, the last one first.
const modelsIn = (files) =>
  files
    .filter((one) => new RegExp(`^${FOLDER}/[^/]+/${FILE}$`).test(one.path))
    .map(({ path: file, size, modified }) => ({ path: folderOf(file), name: baseOf(folderOf(file)), file, size, modified }))
    .sort((a, b) => b.modified - a.modified || (a.name < b.name ? -1 : 1))

export class Library {
  // Without exports nobody asks it which files the models were written out as.
  constructor(bridge, { exports = true } = {}) {
    this.bridge = bridge
    this.stamps = exports ? new Stamps((file, many) => this.bytes(file.path, many, file.href)) : null
    this.models = [] // { path: 'models/desk-lamp', name, file, size, modified }
    this.files = [] // { path, name, kind, size, modified, href }
    this.now = new Map() // the path of each file that a model is or may be made of -> which it is: when it changed, and its size
    this.signs = new Map() // the path of each file whose content somebody asked for since it changed -> a sign of that, null where it cannot be read
    this.signing = new Map() // those that are read for it just now -> a promise
    this.late = false // whether the app took too long to look through the project, and left out what git does not know
    this.heard = () => {} // is told the paths of those that came, changed or went, as who keeps what was read has to know
    this.learned = () => {} // is told when more is known of whose the .glb files are than load waited for
    this.asked = 0 // how often it was read what is there
    this.told = 0 // and the last of those times that an answer came
  }

  // load reads what is there. It answers whether something is another than before. Where a later one was faster, it knows
  // more, and this one says nothing.
  async load() {
    const time = ++this.asked
    const [held, { files, late }] = await Promise.all([this.held(), this.findFiles(FILES)])
    const models = modelsIn(held)
    const { files: parts } = models.length || files.length ? await this.findFiles(PARTS) : { files: [] }
    if (models.length && this.stamps) await this.learn(files)
    if (time < this.told) return false
    this.told = time
    const now = new Map([...held, ...parts, ...files].map((one) => [one.path, `${one.modified} ${one.size}`]))
    const others = [...new Set([...this.now.keys(), ...now.keys()])].filter((path) => this.now.get(path) !== now.get(path))
    const changed = others.length > 0 || late !== this.late
    Object.assign(this, { models, files, now, late })
    this.forget(others)
    if (others.length) this.heard(others)
    return changed
  }

  // learn has the .glb files say of which model they are. Of very many it waits for those that do so in a moment.
  async learn(files) {
    const all = this.stamps.learn(files.filter(({ kind }) => kind === 'glb'))
    const late = await Promise.race([all, new Promise((done) => setTimeout(done, MOMENT, true))])
    if (late) all.then(() => this.learned())
  }

  // missing says why these may not be all 3D files of the project, where that is so.
  get missing() {
    return this.late ? 'This project takes long to look through: some of its 3D files may be missing here.' : ''
  }

  // held are the files in models/, as far as they are listed.
  async held() {
    let { entries, truncated } = await this.list({ folder: FOLDER, deep: true })
    if (truncated || entries.length >= FULL) {
      // A folder of that name may hold much else, such as weights: each folder in it is looked into by itself.
      const { entries: top } = await this.list({ folder: FOLDER })
      entries = []
      for (const { path } of top.filter((one) => one.dir).slice(0, 300)) entries.push(...(await this.list({ folder: FOLDER, path })).entries)
    }
    return entries.filter((one) => !one.dir).map((one) => ({ ...one, path: `${FOLDER}/${one.path}` }))
  }

  findModels = async () => modelsIn(await this.held())

  // findFiles are the project's files of some kinds, the last one first: { files, late }.
  async findFiles(kinds) {
    const { entries, late = false } = await this.list({ folder: '.', kinds })
    const files = entries
      .filter((one) => !one.dir)
      .map(({ path, size, modified, href }) => ({ path, name: baseOf(path), kind: path.slice(path.lastIndexOf('.') + 1).toLowerCase(), size, modified, href }))
      .sort((a, b) => b.modified - a.modified || (a.path < b.path ? -1 : 1))
    return { files, late }
  }

  // which says of files which they are, or were when now was at hand; same is whether they still are: false where nobody has
  // noted it.
  which = (paths, now = this.now) => Object.fromEntries(paths.map((path) => [path, now.get(path) ?? '']))
  same = (which) => !!which && Object.entries(which).every(([path, was]) => (this.now.get(path) ?? '') === was)

  // sign is a sign of what is in a file, by which one knows whether it is another since, whenever it was written and on whichever
  // computer: undefined while nobody has asked for it, null where it cannot be read. signed has those of some files at hand, and gives
  // them as a light body notes them down (doc/pair.js), each its path and then its sign.
  sign = (path) => this.signs.get(path)
  signed = async (paths) => {
    for (const path of paths) if (!this.signs.has(path)) await (this.signing.get(path) ?? this.signOf(path))
    return paths.filter((path) => this.sign(path)).map((path) => `${path} ${this.sign(path)}`)
  }
  signOf(path) {
    const coming = this.bytes(path).then(keyOf, () => null).then((sign) => {
      if (this.signing.get(path) !== coming) return // it changed meanwhile
      this.signing.delete(path)
      this.signs.set(path, sign)
    })
    this.signing.set(path, coming)
    return coming
  }

  // forget lets go of what is known of files that are others now.
  forget(paths) {
    for (const path of paths) for (const known of [this.signs, this.signing]) known.delete(path)
  }

  async list(what) {
    try {
      return await this.bridge.files.list(what)
    } catch (error) {
      if (error.kind === 'unavailable') return { entries: [], truncated: false }
      throw error
    }
  }

  model = (path) => this.models.find((one) => one.path === path) ?? null
  file = (path) => this.files.find((one) => one.path === path) ?? null

  // beside is the model whose scene a .glb of its name lies beside.
  beside(file) {
    const model = this.model(folderOf(file.path))
    return file.kind === 'glb' && model?.name === stemOf(file.path) ? model : null
  }
  // madeOf is the model that a file was written out of, null where that is none of this project: a .glb beside its scene, or
  // one that says so itself, wherever it lies.
  madeOf = (file) => (file.kind === 'glb' ? (this.beside(file) ?? this.model(this.stamps?.of(file)?.of)) : null)

  // exports are the .glb files that a model was written out as, and the copies that somebody made of them.
  exports = ({ path }) => this.files.filter((one) => this.madeOf(one)?.path === path).sort((a, b) => (a.path < b.path ? -1 : 1))
  // isCopy says that somebody made a file by hand of one that Model wrote, which is still where it was: to keep it as it was,
  // or for a page. Nobody knows which, so it stays as it is. One that was moved is none.
  isCopy(file) {
    const { at } = this.stamps?.of(file) ?? {}
    const first = at !== undefined && at !== file.path ? this.file(at) : null
    return !!first && !this.beside(file) && this.madeOf(first)?.path === this.madeOf(file)?.path
  }
  copiesOf = (model) => this.exports(model).filter((one) => this.isCopy(one)).map(({ path }) => path)
  // goesTo is where its .glb is written: where the project has it already, or else beside its scene.
  goesTo(model) {
    const paths = this.exports(model).filter((one) => !this.isCopy(one)).map(({ path }) => path)
    return paths.length ? paths : [`${model.path}/${model.name}.glb`]
  }
  // isOlder says that a .glb was made of another text of its model than this. What nobody knows is no.
  isOlder(file, text) {
    const { scene } = this.stamps?.of(file) ?? {}
    return !!scene && scene !== stampOf(text)
  }

  // others are the 3D files that no model of this project made. What a part of one was baked to is a piece of that model.
  get others() {
    return this.files.filter((one) => !this.madeOf(one) && !isBaked(one.path))
  }

  // freshPath is a folder for a new model that is not there yet, nor taken.
  freshPath(name, taken = () => false) {
    const slug = slugOf(name) || 'model'
    const used = new Set([...this.models.map((one) => one.name), SHELF]) // which holds what is no model (paint/shelf.js)
    let own = slug
    for (let i = 2; used.has(own) || taken(`${FOLDER}/${own}`); i++) own = `${slug}-${i}`
    return `${FOLDER}/${own}`
  }

  // find is the model that somebody means by a path or a name.
  find(words) {
    const key = String(words).trim().replace(/^\.?\//, '').replace(/\/(scene\.json)?$/, '')
    const slug = slugOf(key.replace(/^models\//, ''))
    return this.models.find((one) => one.path === key || one.name === key) ?? this.models.find((one) => one.name === slug) ?? null
  }

  // bytes reads a file of any size, or as many bytes of its beginning.
  async bytes(path, many = null, href = this.file(path)?.href) {
    if (!href) {
      const told = await this.bridge.files.read(at(path)).catch((error) => this.large(path, error))
      if (told.data !== undefined && !told.href) return typeof told.data === 'string' ? Uint8Array.from(atob(told.data), (c) => c.charCodeAt(0)) : new Uint8Array(told.data)
      if (told.text !== undefined && !told.href) return new TextEncoder().encode(told.text)
      href = told.href
    }
    const answer = await fetch(new URL(href, document.baseURI), many ? { headers: { Range: `bytes=0-${many - 1}` } } : undefined)
    if (!answer.ok) throw new Error(`${path} cannot be read (${answer.status})`)
    return new Uint8Array(await answer.arrayBuffer())
  }

  // large answers where a file is loaded from that the app does not read by itself, as it holds more than 2 MB: a list of what lies
  // there says that, also of one that was written just now.
  async large(path, error) {
    if (error.kind !== 'too_large') throw error
    const { folder, path: own } = at(path)
    // Across the project there may be more than one list has: it begins just before the file.
    const { entries } = await this.list({ folder, path: folderOf(own), ...(folder === '.' ? { kinds: [own.slice(own.lastIndexOf('.') + 1).toLowerCase()], after: own.slice(0, -1) } : {}) })
    const { href } = entries.find((one) => one.path === own) ?? {}
    if (!href) throw error
    return { href }
  }

  // whole reads a model of the library, with what of it does not read: { scene, problems }. Of another 3D file it makes a
  // scene that has it in it, with the floor under it.
  async whole(one) {
    if (one.file) return readScene(new TextDecoder().decode(await this.bytes(one.file)))
    return { scene: { ...EMPTY, floor: null, objects: [{ name: titleOf(one.path), shape: 'file', file: one.path }] }, problems: [] }
  }

  scene = async (one) => (await this.whole(one)).scene
}
