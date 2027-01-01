// press.js: a press counts where the mouse goes down and up on the same thing. What the app answers can come in between, and what
// is drawn then moves that thing away: the press would be lost, or go to its neighbour. So the page waits with drawing until
// the press is over. It is drawn in the same turn as its click then, for what a key does next goes by what is drawn; a
// timer would not do, as the browser puts those off until its next picture.

const PRESSED = 'a[href], button, input, label, summary, [role="option"]'
const AFTER = 'label, summary, [type="checkbox"], [type="radio"]' // here the browser does its part once the click is over
const LONGEST = 1000 // ms: who holds it for longer changed their mind
const SOON = 50 // ms: when it is over where no click comes

export class Press {
  constructor() {
    this.waits = null // what is done once it is over, while there is one
    const first = { capture: true }
    addEventListener('pointerdown', (event) => event.button === 0 && this.begin(event.composedPath().find((el) => el.matches?.(PRESSED))), first)
    // Who moves on to something else drags.
    addEventListener('pointermove', (event) => this.waits && !event.composedPath().includes(this.on) && this.end(), first)
    for (const up of ['pointerup', 'pointercancel']) addEventListener(up, () => this.waits && this.endIn(SOON), first)
    // The window is the last to hear a click or a change: all that it is for has heard it.
    addEventListener('click', () => this.waits && !this.on.matches(AFTER) && this.end())
    addEventListener('change', () => this.waits && this.on.matches(AFTER) && this.end())
    addEventListener('blur', () => this.end())
  }

  begin(on) {
    if (!on) return
    this.on = on
    this.waits ??= []
    this.endIn(LONGEST)
  }

  endIn(ms) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.end(), ms)
  }

  end() {
    const { waits } = this
    this.waits = null
    clearTimeout(this.timer)
    for (const does of waits ?? []) queueMicrotask(does)
  }

  // over does something at the end of this turn, or once the press under way is over.
  over(does) {
    if (this.waits) this.waits.push(does)
    else queueMicrotask(does)
  }
}
