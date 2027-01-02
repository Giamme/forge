// survey.js: what takes a while to find out over the boards of a project, done once and kept until one of them says something else: at
// once, or in bits while the page is quiet. Until it is found out anew, what was found before stays.
import { bitByBit } from './soon.js'

const turnsOf = (boards) => boards.map((board) => `${board.name} ${board.turns}`).join()

export class Survey {
  // isWanted says whether anybody still waits for what is done in bits, and came is called once that is there.
  constructor({ isWanted, came }) {
    this.isWanted = isWanted
    this.came = came
    this.kept = new Map() // name -> {said, got, callOff}
  }

  // once is what work finds out of some boards, at once.
  once(name, boards, work) {
    const said = turnsOf(boards)
    const has = this.kept.get(name)
    if (has?.said !== said) this.kept.set(name, { said, got: work(boards) })
    return this.kept.get(name).got
  }

  // soon is what steps(boards), a generator, finds out of them: null until the first time that is done. more is what else that
  // hangs on.
  soon(name, boards, steps, more = '') {
    const said = `${turnsOf(boards)} ${more}`
    const has = this.kept.get(name) ?? { said: null, got: null, callOff: null }
    if (has.said === said) return has.got
    has.callOff?.()
    has.said = said
    has.callOff = bitByBit(
      steps(boards),
      (got) => {
        has.callOff = null
        // Nobody waited for it: it is found out when somebody does again.
        if (got === null) has.said = null
        else {
          has.got = got
          this.came()
        }
      },
      this.isWanted,
    )
    this.kept.set(name, has)
    return has.got
  }

  clear() {
    for (const { callOff } of this.kept.values()) callOff?.()
    this.kept.clear()
  }
}
