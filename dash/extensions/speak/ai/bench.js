// bench.js: a project's scripts and sounds as the AI's tools have them at hand: read again for each call, and changed by
// the same means as on the page, so that what an AI does shows there at once and can be taken back there.
import { inside } from '../~kit/desk.js'
import { Steps } from '../~kit/steps.js'
import { Doc } from '../doc/doc.js'
import { fileName, FOLDER, free, Library, nameOf } from '../doc/library.js'
import { Sounds } from '../engine/sounds.js'
import { kindOf, KINDS } from '../sound/record.js'
import { listed, pathOf } from './words.js'

export class Bench {
  constructor(project, engine) {
    this.project = project
    this.library = new Library(null)
    this.steps = new Steps(null, { folder: FOLDER })
    this.sounds = new Sounds(engine, { words: () => this.library.words })
  }

  async open(call) {
    const { library, steps } = this
    this.by = call.by || 'An AI'
    for (const one of [library, steps]) one.bridge = call
    const [{ found, value }] = await Promise.all([call.store.get({ key: 'picked', scope: 'project' }), library.load(), steps.load()])
    this.picked = found ? value : null // what the person has before them, as the page writes it down
    return this
  }

  inside(said) {
    const { scripts, sounds } = this.library
    return inside(said, this.project, (folder) => (scripts.length && folder === FOLDER) || sounds.some(({ path }) => path.startsWith(`${folder}/`)))
  }

  // script is one of the project's, by its path or its name. Without one it is the one that the person has open.
  script(said) {
    const { scripts } = this.library
    if (said === undefined) {
      const open = scripts.find(({ path }) => path === this.picked?.script)
      if (open) return open
      if (scripts.length === 1) return scripts[0]
      throw new Error(scripts.length ? `Say which script: the user has none open. There are ${this.names()}.` : 'The project has no script yet: write_script makes one.')
    }
    const path = this.inside(said).replace(new RegExp(`^${FOLDER}/`), '')
    const called = [said.trim(), nameOf(path)].map((name) => name.toLowerCase())
    const found = scripts.find((one) => one.path === path || one.path === `${path}.md`) ?? scripts.filter((one) => [nameOf(one.path), one.title].some((name) => called.includes(name.toLowerCase())))
    if (found.path) return found
    if (found.length === 1) return found[0]
    if (found.length) throw new Error(`${found.length} scripts are called ${said}: ${listed(found.map((one) => pathOf(one.path)))}. Say which one, by its path.`)
    throw new Error(`There is no script ${said}. ${scripts.length ? `There are ${this.names()}.` : 'The project has none yet: write_script makes one.'}`)
  }

  names = () => listed(this.library.scripts.map(({ path }) => pathOf(path)), 20)

  sound(said) {
    const { sounds } = this.library
    const path = this.inside(said)
    const found = sounds.find((one) => one.path === path) ?? sounds.filter(({ name }) => name === path || nameOf(name) === path)
    if (found.path) return found
    if (found.length === 1) return found[0]
    throw new Error(found.length ? `${found.length} sounds are called ${said}: ${listed(found.map((one) => one.path))}. Say which one, by its path.` : `There is no sound ${said} in the project.`)
  }

  doc = ({ path }) => Doc.open(this.steps, path)

  // place is the file that a sound goes to: the one that was said, or a name beside the project's other sounds. One that is
  // there already is written over only where somebody says so, or where it is the script's own.
  place(said, { title, own = null, replace = false }) {
    const { sounds, folders } = this.library
    const taken = new Set(sounds.map(({ path }) => path.toLowerCase()))
    if (said === undefined) {
      if (own) return own
      const folder = folders[0] ?? FOLDER
      return free(`${folder ? `${folder}/` : ''}${fileName(title)}.ogg`, (path) => taken.has(path.toLowerCase()))
    }
    const path = this.inside(said)
    const file = /\.\w{2,4}$/.test(path) ? path : `${path}.ogg`
    if (!KINDS.includes(kindOf(file))) throw new Error(`${said}: a sound is saved as .ogg, small and for the web, or as .wav, to edit it further.`)
    if (taken.has(file.toLowerCase()) && file !== own && !replace) throw new Error(`${file} is there already. Say replace: true to write over it, or another file.`)
    return file
  }

  // where says in words which folder sounds go to.
  get where() {
    const [folder = FOLDER] = this.library.folders
    return folder || 'the project’s own folder'
  }
}
