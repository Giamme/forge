// bench.js: what the AI's tools have at hand for a project: its pictures, its look, what the person has before them, and
// the library, which is the same for all projects. It is read again for each call.
import { inside } from '../~kit/desk.js'
import { free } from '../library/names.js'
import { Looks } from '../looks/looks.js'
import { usual } from '../pictures/canvas.js'
import { kindOf, Project, WRITTEN } from '../pictures/project.js'

export class Bench {
  constructor(project, library) {
    this.project = project
    this.library = library
    this.files = new Project(null)
    this.looks = new Looks(null)
  }

  async open(call) {
    const { files, looks, library } = this
    this.by = call.by || 'An AI'
    files.bridge = call
    files.steps.bridge = call
    looks.bridge = call
    const [{ found, value }, kind] = await Promise.all([call.store.get({ key: 'picked', scope: 'global' }), usual(), files.load(), looks.load(), library.load()])
    this.picked = found ? value : null
    this.usual = kind // of a file where nobody names one
    return this
  }

  inside = (said) => inside(said, this.project, (folder) => this.files.files.some(({ path }) => path.startsWith(`${folder}/`)))

  // made is a picture that Imagine made, by what its answers call it.
  made(said) {
    const found = this.library.find(said)
    if (found) return { key: found.ref, name: found.ref, ...found, width: found.picture.width, height: found.picture.height, size: found.picture.bytes, src: `~own/${found.picture.path}` }
    throw new Error(`Imagine made no picture ${said}. ${this.library.drawings.length ? `The newest is ${this.library.find('last').ref}; made lists them.` : 'It has made none yet: draw makes one.'}`)
  }

  // file is a picture of the project, by its path or its name.
  file(said) {
    const { files } = this.files
    const path = this.inside(said)
    const found = files.find((one) => one.path === path) ?? files.filter(({ name }) => name === path)
    const one = found.path ? found : found.length === 1 ? found[0] : null
    if (one) return { key: one.path, name: one.path, file: one, width: one.width, height: one.height, size: one.size, src: one.href }
    throw new Error(found.length ? `${found.length} pictures are called ${said}: ${found.slice(0, 8).map((each) => each.path).join(', ')}. Say which, by its path.` : `The project has no picture ${said}. pictures lists them.`)
  }

  // any is either: what looks like a path is one.
  any = (said) => (/[/.\\]/.test(said) ? this.file(said) : this.made(said))

  // look is what a field says: one by name, none, or the project's own where nothing is said.
  look(said) {
    if (said === undefined) return this.looks.find(this.looks.here)
    if (/^(none|no|)$/i.test(said.trim())) return null
    const found = this.looks.find(said)
    if (found) return found
    throw new Error(`There is no look ${said}. There are ${this.looks.all.map(({ id, title }) => (id.startsWith('own-') ? title : id)).join(', ')}; save_look makes another.`)
  }

  // place is where a new file of the project goes: the path that was said, or a name beside its other pictures. {path, kind,
  // old: whether it stands in the place of one that is there}.
  place(said, { name, format, replace = false }) {
    if (said === undefined) {
      const kind = format ?? this.usual
      return { path: this.files.open(this.files.goes, name, kind), kind }
    }
    const path = this.inside(said)
    const ending = kindOf(path)
    if (ending && !WRITTEN.includes(ending)) throw new Error(`${said}: a picture is written as .webp, .png or .jpg.`)
    if (ending && format && ending !== format) throw new Error(`${said} ends in .${ending}, and format says ${format}. Say one of them.`)
    const kind = ending || (format ?? this.usual)
    const whole = ending ? path : `${path}.${kind}`
    const there = this.files.has(whole)
    if (there && !replace) throw new Error(`${whole} is there already. Say replace: true to write over it, or another path: ${free(whole, this.files.has)} is free.`)
    return { path: whole, kind, ...(there && { old: this.files.files.find((one) => one.path.toLowerCase() === whole.toLowerCase()).path }) }
  }
}
