// press.js: a press counts where the mouse goes down and up on the same thing. What gh answers can come in between, and what
// is drawn then moves that thing away: the press would be lost, or go to its neighbour. So the page waits with drawing until
// the press is over.

const PRESSED = 'a[href], button, input, label, summary, [role="option"]'
const LONGEST = 1000 // ms: who holds it for longer drags something, or changed their mind

export class Press {
  constructor() {
    this.waits = null // what is done once it is over, while there is one
    addEventListener('pointerdown', (event) => event.button === 0 && event.composedPath().some((el) => el.matches?.(PRESSED)) && this.begin(), { capture: true })
    // The click comes in the same turn as the mouse goes up.
    for (const end of ['pointerup', 'pointercancel']) addEventListener(end, () => this.waits && setTimeout(() => this.end()), { capture: true })
    addEventListener('blur', () => this.end())
  }

  begin() {
    this.waits ??= []
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.end(), LONGEST)
  }

  end() {
    const { waits } = this
    this.waits = null
    clearTimeout(this.timer)
    for (const does of waits ?? []) does()
  }

  // over does something at the end of this turn, or once the press under way is over.
  over(does) {
    if (this.waits) this.waits.push(does)
    else queueMicrotask(does)
  }
}
