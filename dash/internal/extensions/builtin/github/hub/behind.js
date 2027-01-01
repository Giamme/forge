// behind.js: what GitHub merged is not in this computer's own branch until somebody brings it there, and a run that
// starts before that does not see it.
import { readLacks } from './read.js'

const AGAIN = 5_000 // ms: the line that brings it runs in a terminal

const PLAIN = /^[\w][\w./+@-]*$/ // a name that means nothing else to any shell

// pullLine is the line for a terminal that brings a branch of this computer up to date with GitHub's, null for one whose
// name a shell would read as more than a name. One that is not checked out takes what goes on top of it.
export function pullLine({ name, here, upstream }) {
  const [, remote = 'origin', theirs = name] = /^([^/]+)\/(.+)$/.exec(upstream ?? '') ?? []
  if (here && upstream) return 'git pull'
  if (![name, remote, theirs].every((one) => PLAIN.test(one))) return null
  return here ? `git pull ${remote} ${theirs}` : `git fetch ${remote} ${theirs}:${name}`
}

export class Behind {
  // shown says whether a pull request is still before somebody.
  constructor(draw, shown, again = AGAIN) {
    Object.assign(this, { draw, shown, again })
    this.forget()
  }

  // forget is for what else is opened: the same pull request may be that of another folder of the same repository.
  forget(of = null) {
    clearTimeout(this.timer)
    Object.assign(this, { of, own: null, looks: false, round: {} })
  }

  // branch is the one of this computer that lacks what a merged pull request brought, null when it has it, when there is
  // none of that name, and until git said. While one lacks it git is asked again and again.
  branch(gh, pull) {
    const of = pull.mergedAs && `${pull.base} ${pull.mergedAs}`
    if (of !== this.of) this.forget(of)
    if (of && !this.looks) this.look(gh, pull)
    return this.own
  }

  async look(gh, pull) {
    const { round } = this
    this.looks = true
    const own = await readLacks(gh, pull.base, pull.mergedAs, { soon: true }).catch(() => null)
    if (round !== this.round) return
    const other = !own !== !this.own || own?.here !== this.own?.here
    this.own = own
    if (other) this.draw()
    if (own) this.timer = setTimeout(() => (this.shown(pull) ? this.look(gh, pull) : (this.looks = false)), this.again)
  }
}
