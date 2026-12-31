// look.js: "Begin with this project's look", in the forms of a new board and of a new design system: the project is looked over while
// somebody fills in the form (doc/project.js), and what makes up its look is named there, to be left out.
import { html, live, nothing } from '../~kit/html.js'
import { begin, beginWith, lookIn } from '../doc/project.js'
import { bytesThere } from './files.js'

export const named = (paths, most = 2) => (paths.length > most + 1 ? `${paths.slice(0, most).join(', ')} and ${paths.length - most} more` : paths.length > 1 ? `${paths.slice(0, -1).join(', ')} and ${paths.at(-1)}` : paths[0])
const count = (n, one) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : `${one}s`}`

// ownLook looks for it at once: draw is called once it is known. It answers {row, isOn, take}: row is a line of the form, and take(name)
// has the board of that name look so, once it is made.
export function ownLook(studio, draw) {
  const { own } = studio
  const said = { found: null, isOn: true }
  // A form without it is as good: what goes wrong here is no matter of the person's.
  const looking = lookIn(own).then((all) => all.filter(({ take }) => take), () => []).then((found) => {
    said.found = found
    draw()
  })
  return {
    get isOn() {
      return said.isOn && !!said.found?.length
    },
    row() {
      const { found } = said
      if (!found) return html`<p class="fd-caption" role="status">Looking for this project’s colours and type…</p>`
      if (!found.length) return nothing
      return html`<div class="look"><fd-switch label="Begin with this project’s look" ?checked=${live(said.isOn)} @change=${({ detail }) => ((said.isOn = detail.value), draw())}></fd-switch><p class="fd-caption">${count(found.reduce((sum, one) => sum + one.count, 0), 'token')} from ${named(found.map(({ path }) => path))}.</p></div>`
    },
    async take(name) {
      await looking
      if (!said.isOn || !said.found.length) return
      // The board is there by now: it opens without the look, and says why.
      try {
        const begun = await beginWith(own, said.found, bytesThere)
        await begin(own, name, begun)
        const left = [...begun.look.problems.map(({ where, text }) => `${where} ${text}`), ...begun.left.map((one) => `${one.name.slice(2)}: ${one.why}`)]
        if (left.length) studio.bridge.ui.toast({ title: `${count(left.length, 'token')} of the project ${left.length === 1 ? 'is' : 'are'} left out`, description: `${left.slice(0, 2).join('. ')}${left.length > 2 ? '. Bring in tokens has them all' : ''}.`, lamp: 'amber' }).catch(() => {})
      } catch (error) {
        studio.fail(new Error(`The project’s look did not come: ${error.message}`))
      }
    },
  }
}
