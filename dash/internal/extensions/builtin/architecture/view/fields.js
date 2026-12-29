// fields.js: the fields one writes in on the page: a part's name, what it is for, a layer, a flow. The page is drawn
// anew whenever a file is written or an AI says something, also in the middle of a word: what somebody typed stays in
// its field until it is kept.
import { html, live, nothing } from '../~kit/html.js'

export class Fields {
  // draw draws the page, and fail tells the person what went wrong.
  constructor({ draw, fail }) {
    Object.assign(this, { draw, fail })
    this.fresh()
  }
  // fresh forgets what was typed: the page is about another project.
  fresh() {
    this.typed = new Map() // what stands in a field and is not kept yet, by what the field is of
    this.asked = new Map() // what is on its way to be kept
    this.failed = new Set() // the fields whose text could not be
  }

  // writing tells whether somebody is in the middle of a word: then nothing else has the page go elsewhere.
  get writing() {
    return this.typed.has(document.activeElement?.dataset.field)
  }

  // field is a line to write in, or with rows a text:
  //   of: what it is the field of, a name of its own    text: what is kept of it    keep(text): keeps another
  //   needed: what was there stays when it is left empty
  field({ of, label, text, keep, rows = 0, needed = false, readOnly = false, hint = '', kind = '', title }) {
    // Where nobody can write there is no empty room for it.
    if (readOnly && !text) return nothing
    const { typed, asked, failed } = this
    const type = (event) => typed.set(of, event.target.value)
    const done = async (event) => {
      const said = event.target.value.trim()
      if (asked.get(of) === said) return
      failed.delete(of)
      if (said === text || (needed && !said)) typed.delete(of)
      else {
        // It is seen as it was typed while it is kept, and marked when it could not be: leaving the field again tries once
        // more.
        typed.set(of, said)
        asked.set(of, said)
        try {
          await keep(said)
          if (typed.get(of)?.trim() === said) typed.delete(of)
        } catch (error) {
          failed.add(of)
          this.fail(error)
        }
        if (asked.get(of) === said) asked.delete(of)
      }
      this.draw()
    }
    const left = (event) => typed.has(of) && done(event)
    const value = live(typed.get(of) ?? text)
    const unkept = failed.has(of)
    const tip = unkept ? 'Not kept yet: go into it and out again to try once more' : (title ?? nothing)
    return rows
      ? html`<textarea class=${`plain fd-words ${kind}`} rows=${rows} data-field=${of} ?data-unkept=${unkept} aria-label=${label} placeholder=${hint} title=${tip} .value=${value} ?readonly=${readOnly} @input=${type} @change=${done} @blur=${left}></textarea>`
      : html`<input class=${`plain ${kind}`} data-field=${of} ?data-unkept=${unkept} aria-label=${label} placeholder=${hint} title=${tip} .value=${value} ?readonly=${readOnly} @input=${type} @change=${done} @blur=${left} />`
  }
}
