// broken.js: what stands in the place of a model whose file does not read: why, the lines where it stops, and two ways
// out of it: back to a version that reads, or an AI that mends the file.
import { html, nothing } from '../~kit/html.js'
import { putText } from '../doc/acts.js'
import { around } from '../doc/json.js'
import { wordsOf } from '../doc/library.js'
import { committed } from '../doc/run.js'
import { readScene, walk } from '../doc/scene.js'
import { YOU } from './studio.js'

const upper = (text) => text.replace(/^./, (c) => c.toUpperCase())
function objectsOf(scene) {
  let n = 0
  walk(scene, () => void n++)
  return `${n} ${n === 1 ? 'object' : 'objects'}`
}

export class Broken {
  // ask sends the Modeller some words.
  constructor(studio, ask) {
    this.studio = studio
    this.ask = ask
    this.doc = null
    this.kept = null // what the last commit has, once git has answered: { text, scene }
  }

  // older is a version that reads, with where it is from: the one this page had before the file broke, or git's.
  get older() {
    const { doc, kept } = this
    if (doc.good !== null) return { text: doc.good, from: `The model had ${objectsOf(doc.scene)} when it last read here.` }
    return kept && { text: kept.text, from: `The last commit has the model with ${objectsOf(kept.scene)}.` }
  }

  async look(doc) {
    Object.assign(this, { doc, kept: null })
    if (doc.good !== null) return
    const text = await committed(this.studio.bridge, doc.folder).catch(() => null) // no git, or no commit
    if (!text || this.doc !== doc) return
    try {
      this.kept = { text, scene: readScene(text).scene }
      this.studio.draw()
    } catch {
      // That one does not read either.
    }
  }

  page() {
    const { studio } = this
    const { doc } = studio
    if (this.doc !== doc) this.look(doc)
    const { problem, fault, path } = doc
    const older = studio.locked ? null : this.older
    const back = () => studio.act((on) => putText(on, doc.folder, older.text, YOU, `Bring back ${wordsOf(doc.name)}`))
    const mend = () => this.ask(`${path} does not read any more: ${problem}. Please mend it.`)
    return html`<section class="broken" aria-labelledby="broken">
      <button type="button" class="fd-tool" aria-label="All models" data-tip="All models" data-keys="Ctrl Backspace" @click=${() => studio.go('wall')}><fd-icon name="arrow-left" size="16"></fd-icon></button>
      <div>
        <h2 id="broken">This model does not read</h2>
        <p>${upper(fault?.says ?? problem)}.</p>
        <figure>
          <figcaption><code>${path}</code>${fault ? html`<span>line ${fault.line}</span>` : nothing}</figcaption>
          ${fault ? html`<ol tabindex="0" aria-label="The lines round it">${around(doc.text, fault.at).map(({ n, text, here }) => html`<li ?data-here=${here}><i>${n}</i><code>${text || ' '}</code></li>`)}</ol>` : nothing}
        </figure>
        ${studio.locked
          ? nothing
          : html`<div class="keys">
              ${older ? html`<button type="button" class="fd-key" data-variant="primary" @click=${() => studio.attempt(back)}>Go back to a version that reads</button>` : nothing}
              <button type="button" class="fd-key" data-variant=${older ? nothing : 'primary'} @click=${() => studio.attempt(mend)}>Ask your AI to mend it</button>
            </div>`}
        ${older ? html`<small>${older.from} Undo brings this file back.</small>` : nothing}
      </div>
    </section>`
  }
}
