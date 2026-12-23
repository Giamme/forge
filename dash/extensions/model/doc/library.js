// library.js: what a project has of 3D: its models, each a folder in models/ with a scene.json, and the .glb, .gltf
// and .obj files it keeps, wherever they are.
import { FILE } from './doc.js'
import { EMPTY, readScene } from './scene.js'
import { FOLDER, at } from './steps.js'

export const FILES = ['glb', 'gltf', 'obj']
const FULL = 2000 // entries the app lists at once

export const baseOf = (path) => path.slice(path.lastIndexOf('/') + 1)
export const folderOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')
export const stemOf = (path) => baseOf(path).replace(/\.[^.]+$/, '')

// slugOf is a name as a folder: "Desk lamp!" is desk-lamp.
export const slugOf = (words) =>
  String(words)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '')

// wordsOf is a folder's or a file's name as a person would write it: desk-lamp is Desk lamp, and DeskLamp is Desk Lamp.
export const wordsOf = (name) => {
  const words = name.replace(/[-_]+/g, ' ').replace(/(\p{Ll})(?=\p{Lu})/gu, '$1 ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : name
}

export class Library {
  constructor(bridge) {
    this.bridge = bridge
    this.models = [] // { path: 'models/desk-lamp', name, file, size, modified }
    this.files = [] // { path, name, kind, size, modified, href }
    this.told = ''
  }

  // load reads what is there. It answers whether something is another than before.
  async load() {
    const [models, files] = await Promise.all([this.findModels(), this.findFiles()])
    const told = JSON.stringify([models, files].map((list) => list.map(({ path, size, modified }) => [path, size, modified])))
    const changed = told !== this.told
    Object.assign(this, { models, files, told })
    return changed
  }

  async findModels() {
    const { entries, truncated } = await this.list({ folder: FOLDER, deep: true })
    let found = entries.filter((one) => !one.dir && new RegExp(`^[^/]+/${FILE}$`).test(one.path))
    if (truncated || entries.length >= FULL) {
      // A folder of that name may hold much else, such as weights: each folder in it is looked into by itself.
      const { entries: top } = await this.list({ folder: FOLDER })
      const inside = []
      for (const { path } of top.filter((one) => one.dir).slice(0, 300)) inside.push(...(await this.list({ folder: FOLDER, path })).entries)
      found = inside.filter((one) => !one.dir && baseOf(one.path) === FILE)
    }
    return found
      .map(({ path, size, modified }) => ({ path: `${FOLDER}/${folderOf(path)}`, name: folderOf(path), file: `${FOLDER}/${path}`, size, modified }))
      .sort((a, b) => b.modified - a.modified || (a.name < b.name ? -1 : 1))
  }

  async findFiles() {
    const { entries } = await this.list({ folder: '.', kinds: FILES })
    return entries
      .filter((one) => !one.dir)
      .map(({ path, size, modified, href }) => ({ path, name: baseOf(path), kind: path.slice(path.lastIndexOf('.') + 1).toLowerCase(), size, modified, href }))
      .sort((a, b) => b.modified - a.modified || (a.path < b.path ? -1 : 1))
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

  // exported is the .glb that a model was saved as beside its scene, if it was.
  exported = (model) => this.file(`${model.path}/${model.name}.glb`)

  // others are the 3D files that no model of this project made.
  get others() {
    const own = new Set(this.models.map((model) => `${model.path}/${model.name}.glb`))
    return this.files.filter((one) => !own.has(one.path))
  }

  // freshPath is a folder for a new model that is not there yet.
  freshPath(name) {
    const slug = slugOf(name) || 'model'
    const used = new Set(this.models.map((one) => one.name))
    let own = slug
    for (let i = 2; used.has(own); i++) own = `${slug}-${i}`
    return `${FOLDER}/${own}`
  }

  // find is the model that somebody means by a path or a name.
  find(words) {
    const key = String(words).trim().replace(/^\.?\//, '').replace(/\/(scene\.json)?$/, '')
    const slug = slugOf(key.replace(/^models\//, ''))
    return this.models.find((one) => one.path === key || one.name === key) ?? this.models.find((one) => one.name === slug) ?? null
  }

  // bytes reads a file of any size, or as many bytes of its beginning.
  async bytes(path, many = null) {
    const known = this.file(path)
    let href = known?.href
    if (!href) {
      const told = await this.bridge.files.read(at(path))
      if (told.data !== undefined && !told.href) return typeof told.data === 'string' ? Uint8Array.from(atob(told.data), (c) => c.charCodeAt(0)) : new Uint8Array(told.data)
      if (told.text !== undefined && !told.href) return new TextEncoder().encode(told.text)
      href = told.href
    }
    const answer = await fetch(new URL(href, document.baseURI), many ? { headers: { Range: `bytes=0-${many - 1}` } } : undefined)
    if (!answer.ok) throw new Error(`${path} cannot be read (${answer.status})`)
    return new Uint8Array(await answer.arrayBuffer())
  }

  // whole reads a model of the library, with what of it does not read: { scene, problems }. Of another 3D file it makes a
  // scene that has it in it, with the floor under it.
  async whole(one) {
    if (one.file) return readScene(new TextDecoder().decode(await this.bytes(one.file)))
    return { scene: { ...EMPTY, floor: null, objects: [{ name: wordsOf(stemOf(one.path)), shape: 'file', file: one.path }] }, problems: [] }
  }

  scene = async (one) => (await this.whole(one)).scene
}
