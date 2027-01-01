// turning.js: the ways in which an open change shows, between which a person turns: held against how it was when they sent
// their comments, against the specs as they are, or as it will read. What is another since the comments shows by itself
// once there is anything, until somebody turns to another way.
import { deltasOf } from '../read/change.js'
import { Commenting } from './commenting.js'
import { focusOn } from './keys.js'
import { isSince } from './since.js'

export class Turning extends Commenting {
  startOver() {
    super.startOver()
    this.unfolded = new Set() // names of requirements that stood in one line, and that somebody opened
  }

  // since is what of the change is another since the comments on it were sent, or null (desk.js).
  get since() {
    return this.shown?.kind === 'change' && this.thing ? this.desk.since(this.thing) : null
  }
  // how is the way in which it shows: since, what or after.
  get how() {
    const { since, kept } = this
    return since && kept.turned !== since.at ? 'since' : kept.after ? 'after' : 'what'
  }
  // ways are those that the open tab has: [{value, title}].
  get ways() {
    const { since, tab, thing, shown } = this
    if (shown?.kind !== 'change' || !thing || tab === 'tests') return []
    const isPaper = tab === 'tasks' || thing.papers.includes(tab)
    const then = since && (!isPaper || isSince(since, tab))
    return [
      then && { value: 'since', title: 'Since your comments' },
      isPaper ? then && { value: 'what', title: 'As it is' } : deltasOf(thing).length > 0 && { value: 'what', title: 'What changes' },
      !isPaper && deltasOf(thing).length > 0 && { value: 'after', title: 'As it will read' },
    ].filter(Boolean)
  }
  // next is the way after that which shows, in turn.
  get next() {
    const all = this.ways.map(({ value }) => value)
    return all[(all.indexOf(this.how) + 1) % all.length]
  }

  turnTo(how) {
    const { since } = this
    this.keep(how === 'since' ? { turned: null } : { after: how === 'after', ...(since && { turned: since.at }) })
  }
  unfold(name) {
    this.unfolded.add(name)
    this.draw(() => focusOn([...document.querySelectorAll('.req')].find(({ dataset }) => dataset.requirement === name)))
  }
}
