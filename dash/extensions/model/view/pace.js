// pace.js: how many pictures the graphics card is asked for at once, while a model that stands still gets finer. A page has
// asked in no time, also for far more than a slow card can draw, and a hand that then turns the model waits until all of
// it is done. So more is asked for once the last ones are there, and how long they took says how many.
const QUICK = 20 // ms: when the card is done as soon as this, it is asked for twice as many
const LATE = 25 // and for half as many when it was not done after so long
const MOST = 64
const LOST = 2000 // ms after which its answer is not waited for any more

export class Pace {
  constructor(gl) {
    Object.assign(this, { gl, many: 4, each: 0, asked: null }) // each is for how many ms it drew at one picture, at least
  }

  // begin is told that another picture gets finer from here: what was asked for before says nothing about this one.
  begin() {
    this.each = 0
    this.forget()
  }

  forget() {
    if (this.asked) this.gl.deleteSync(this.asked.sync)
    this.asked = null
  }

  // ask is told that the card was asked for so many.
  ask(count, now = performance.now()) {
    const { gl } = this
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    gl.flush()
    this.asked = sync && { sync, count, at: now, waits: 0 } // there is none when the card was taken away
  }

  // ready is whether the card is done with all of them.
  ready(now = performance.now()) {
    const { gl, asked } = this
    if (!asked) return true
    if (gl.getSyncParameter(asked.sync, gl.SYNC_STATUS) !== gl.SIGNALED && now - asked.at < LOST) {
      asked.waits = now - asked.at
      return false
    }
    // Nobody looked at every moment, so the time until now may be too long. The time that it was not done for is not.
    if (now - asked.at < QUICK) this.many = Math.min(this.many * 2, MOST)
    else if (asked.waits > LATE) this.many = Math.max(this.many >> 1, 1)
    this.each = asked.waits / asked.count
    this.forget()
    return true
  }
}
