// notes.js: what there is of a drawing until it is done, in files that the extension keeps for itself: asked/<id>.png, the
// picture, and asked/<id>.json, a note of what was asked and how far the model has come. The page that the model works on may
// end at any time, with its window or by itself: with the note, another one goes on from there.
//
// A note is {picture (its path), project, take (what is known of the result), freedom, said (the model's tokens), text (what
// they say), seconds, size (the picture's), why (what ended the drawing, as room.js says it, or failed, or gone with its
// page; none while the model is at it), made (that it is among the results), tries (pages that ended under it in a row)}.
export const OWN = '~own'
export const OLD = 24 * 60 * 60_000 // ms after which nobody goes on with a drawing any more
const FOLDER = 'asked'
const KINDS = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' }

// placeOf is where a page puts the picture, a Blob, that it wants drawn.
export const placeOf = (id, blob) => `${FOLDER}/${id}.${KINDS[blob.type] ?? 'png'}`
const noteOf = (id) => `${FOLDER}/${id}.json`
const idOf = (path) => path.slice(FOLDER.length + 1).replace(/\.\w+$/, '')

export class Notes {
  constructor(files) {
    this.files = files
    this.line = Promise.resolve() // one thing after the other: a note is never written again once it was let go of
  }

  // all are the files of all drawings. There is no folder for them before the first one.
  all = () => this.files.list({ folder: OWN, path: FOLDER }).then(({ entries }) => entries, () => [])

  // left are the drawings that there is a note of: [{id, modified (when it was written, as Date.now() has it)}].
  left = async () => (await this.all()).filter(({ path }) => path.endsWith('.json')).map(({ path, modified }) => ({ id: idOf(path), modified }))

  // read answers the note of a drawing, or null.
  read = (id) => this.files.read({ folder: OWN, path: noteOf(id) }).then(({ text }) => JSON.parse(text)).catch(() => null)

  // The others never fail: a drawing goes on without its note, and what stays is forgotten another day.
  write = (id, note) => this.turn(() => this.files.write({ folder: OWN, path: noteOf(id), text: JSON.stringify(note) }))
  forget = (id, { picture }) => this.turn(() => Promise.allSettled([picture, noteOf(id)].map(this.remove)))

  // tidy forgets the drawings that nobody was at for a day.
  tidy = () =>
    this.turn(async () => {
      const files = await this.all()
      const young = new Set(files.filter(({ modified }) => Date.now() - modified <= OLD).map(({ path }) => idOf(path)))
      for (const { path } of files) if (!young.has(idOf(path))) await this.remove(path)
    })

  remove = (path) => this.files.remove({ folder: OWN, path, gone: true })

  turn(work) {
    this.line = this.line.then(work).catch(() => {})
    return this.line
  }
}
