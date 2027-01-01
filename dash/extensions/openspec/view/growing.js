// growing.js: a change that is being written while somebody reads it. What came since the last look is marked for a moment,
// and who reads at its end stays there, unless they write something by hand meanwhile.
import { deltasOf } from '../read/change.js'

const MARKED = 1600 // ms
const NEAR = 48 // px from the end that still are the end

export class Growing {
  constructor(page) {
    this.page = page
    this.seen = { name: '', says: new Map() }
  }

  // before is called when the page is about to be drawn, and after once it stands.
  before() {
    const el = document.getElementById('reading')
    this.isAtEnd = !!el && el.scrollTop > 0 && el.scrollTop + el.clientHeight > el.scrollHeight - NEAR
  }

  after() {
    const { shown, thing, tab, desk, typing } = this.page
    if (shown?.kind !== 'change' || !thing) return
    const before = this.seen
    const says = new Map(deltasOf(thing).map(({ spec, name, raw }) => [`${spec}\n${name}`, raw]))
    this.seen = { name: shown.name, says }
    if (before.name !== shown.name || tab !== 'what') return
    const fresh = [...says].filter(([key, raw]) => before.says.get(key) !== raw).map(([key]) => key)
    if (!fresh.length) return
    for (const el of document.querySelectorAll('.of-spec > .req')) {
      if (!fresh.includes(`${el.parentElement.getAttribute('aria-label')}\n${el.dataset.requirement}`)) continue
      el.toggleAttribute('data-found', true)
      setTimeout(() => el.removeAttribute('data-found'), MARKED)
    }
    const el = document.getElementById('reading')
    if (this.isAtEnd && !typing && desk.writer.on(shown.name).works) el.scrollTop = el.scrollHeight
  }
}
