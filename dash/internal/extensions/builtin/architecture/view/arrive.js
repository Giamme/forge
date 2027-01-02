// arrive.js: goes to what the page was opened for (view/wish.js): a comparison, a run or one of its tasks, a pull request,
// or the project as it was; and in it a part, a road, a change, a finding, a flow, a way through the code, what a change
// reaches, a file with its line, or a tab.
import { fileOf } from '../map/things.js'
import { noteKey } from '../map/told.js'
import { baseOf, dirOf } from '../read/resolve.js'
import { wishOf } from './wish.js'

// What is in a file goes by 'path#name', and has its place on the map once that file is open.
const isInside = (ref) => fileOf(ref) !== ref
const idIn = (ref) => ref.slice(fileOf(ref).length + 1)

export class Arrivals {
  // scoped says that the page is about one run; find looks for words in the list of the parts, say writes over the map.
  constructor(studio, { scoped = false, find, say }) {
    Object.assign(this, { studio, scoped, find, say: (text) => say(text, 'info', { stays: true }) })
  }

  // fits says whether this page can show what a context names: a run's page keeps to its run.
  fits({ run, compare, branch, commit, found, flow, way, past, talk, system }) {
    const { scoped, studio } = this
    return !scoped || (!talk && !system && !compare && !found && !flow && !way && !past && (run ? run === studio.home?.run : !branch && !commit))
  }

  async show(context) {
    if (!context) return undefined
    const { studio } = this
    const wish = wishOf(context)
    // A presentation says itself what each of its scenes is about.
    if (wish.talk) return studio.talks.open(wish.talk, wish.scene)
    // What is named is of the project, or of the system it belongs to.
    if (!!wish.system !== !!studio.system && !this.scoped) await studio.turn(wish.system || null)
    await this.open(wish)
    if (!studio.atlas) return undefined
    const { solid, past, tab, find, road, parts, reach, change, found, flow, step, way, file } = wish
    if (solid !== undefined && solid !== studio.view.solid) studio.set({ solid })
    if (past) await studio.film.open({ at: past })
    // What the code does is told of the project as it is.
    else if (studio.film.on && (found || flow || way || reach)) studio.film.leave()
    if (tab) studio.tab(tab)
    if (find) {
      studio.seek()
      this.find(find)
    }
    if (road) studio.pickRoad(...road.map((one) => this.partAt(one)), { show: true })
    else if (parts.length === 1 && isInside(parts[0])) await studio.into(fileOf(parts[0]), { id: idIn(parts[0]) })
    else if (parts.length) studio.pick(await this.entered(parts), { show: true })
    if (reach) await this.reach(reach)
    if (change) studio.pickChange(change)
    if (found) {
      studio.tab('health')
      studio.pickFinding(found)
    }
    if (flow) {
      studio.tab('flows')
      studio.pickStep(flow, step ?? 0)
    }
    if (way) await this.way(way, step)
    if (file) await this.file(file)
    return undefined
  }

  // open has the map show the version, or the two, that all the rest is of.
  async open(wish) {
    const { studio, scoped } = this
    const { key, compare, run, task, branch, commit } = wish
    if (key && studio.compare && noteKey(studio.compare) === key) studio.tab('changes')
    else if (compare) await studio.compareWith(compare)
    else if (run) {
      const id = `run ${run}${task ? ` ${task}` : ''}`
      if (studio.compare?.id !== id) await studio.compareWith({ id, run, task })
    } else if (!scoped && (branch || commit)) await studio.bring(wish)
  }

  partAt(path) {
    return this.studio.atlas.at(path) ?? path
  }
  // entered opens the files that some of these are in, and answers which parts of the map they are.
  async entered(refs) {
    const { studio } = this
    const files = new Set(refs.filter(isInside).map((ref) => this.partAt(fileOf(ref))))
    const shut = [...files].filter((id) => studio.atlas.get(id)?.kind === 'file' && !studio.atlas.opens(id))
    if (shut.length) await studio.enter(shut)
    return refs.map((ref) => this.partAt(ref))
  }

  // reach shows how far a change of a part would be felt, or, for true, how far the comparison is.
  async reach(what) {
    const { studio } = this
    if (what === true) {
      if (studio.compare && !studio.compare.reach) studio.reach('')
      return
    }
    const [id] = await this.entered([what])
    studio.pick([id], { show: true })
    if (studio.picked.includes(id) && studio.aimed !== id) studio.reach(id)
  }

  // way follows the code from where something comes in, or from a function.
  async way(name, step) {
    const door = await this.studio.doorFor(name)
    if (door) await this.studio.trail(door, step)
    else this.say(`Nothing that is called ${name} comes in here`)
  }

  // file goes to a file, or to one of its lines: 'path' or 'path:12'. For one the map does not show, such as a picture, it
  // goes to the folder it is in.
  async file(file) {
    const { studio } = this
    const [, path, line] = /^(.+?)(?::(\d+))?(?:[:-]\d+)*$/.exec(file) ?? []
    const states = (studio.compare ? [studio.compare.after, studio.compare.before] : [studio.state]).filter(Boolean)
    if (studio.atlas.at(path) === null && states.some((state) => state.files.get(path)?.test)) studio.set({ tests: true })
    const at = studio.atlas.at(path)
    if (at !== null) {
      if (!line || studio.atlas.get(at).kind !== 'file') studio.pick([at], { show: true })
      // The line itself is what one came for; the map shows the function it is in.
      else await studio.into(path, { line: Number(line) })
      return line ? studio.peek({ path, line: Number(line) }) : undefined
    }
    if (!states.some((state) => state.paths.has(path))) return this.say(`There is no ${path} in this version of ${studio.title}`)
    let folder = dirOf(path)
    while (folder && studio.atlas.at(folder) === null) folder = dirOf(folder)
    if (folder) studio.pick([studio.atlas.at(folder)], { show: true })
    return this.say(`${baseOf(path)} has no place of its own on the map${folder ? `: this is ${studio.nameOf(studio.atlas.at(folder))}, where it is` : ''}`)
  }
}
