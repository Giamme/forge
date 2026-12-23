// later.js: what takes a while to work out about the open drawing. It is begun once the drawing has stood still for a
// moment; until it is there, what was known of the version before stands.
export class Later {
  // work gets a version of a drawing and the document it is of, which may be closed by then; done is called when something new
  // is known, wait is how long it stands still first.
  constructor(work, done, wait) {
    this.work = work
    this.done = done
    this.wait = wait
    this.doc = null
    this.wanted = null
    this.known = null
    this.busy = false
    this.again = false // whether it stood still while an older version was at work
    this.timer = 0
  }

  // of answers what is known of a document: {value, drawing: the version it is known of}, or null.
  of(doc) {
    if (this.doc !== doc) Object.assign(this, { doc, wanted: null, known: null })
    if (this.wanted !== doc.drawing) {
      this.wanted = doc.drawing
      clearTimeout(this.timer)
      this.timer = setTimeout(() => this.begin(), this.known ? this.wait : 0)
    }
    return this.known
  }

  async begin() {
    if (this.busy) return void (this.again = true)
    const { doc, wanted: drawing } = this
    this.busy = true
    const value = await this.work(drawing, doc).catch(() => null)
    this.busy = false
    if (this.doc === doc && value) {
      this.known = { value, drawing }
      this.done()
    }
    if (!this.again) return
    this.again = false
    this.begin()
  }
}
