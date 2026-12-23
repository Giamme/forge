// door.js: what the studio's pages ask, in any window of the app, of the one that runs unseen, where the small model is
// (room.js). All that it draws is drawn there, one picture after the other, so the graphics card has the model once. The
// kit's background.js says how they talk; a picture goes as a file that the extension keeps for itself.
//   stands                                       whether the model can run there: {why, card}, and what it is at (now)
//   draw {id, picture, take, freedom, project}   draws a picture, a path among its own files; take is what the page knows of
//                                                the result. Answers the result's id once it is kept, or null
//   stop {id}                                    no more of it: what is there is the drawing
// Every page is told {now}: what it is at, as room.js says it, or null.
import { answers } from '../~kit/background.js'
import { Takes } from '../doc/takes.js'
import { whyNot } from './about.js'

export const OWN = '~own'
const FOLDER = 'asked' // of the pictures that are to be drawn
const KINDS = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' }
const OLD = 24 * 60 * 60_000 // ms after which nobody waits for one of them any more

// placeOf is where a page puts the picture, a Blob, that it wants drawn.
export const placeOf = (id, blob) => `${FOLDER}/${id}.${KINDS[blob.type] ?? 'png'}`

async function open(path) {
  const answer = await fetch(`${OWN}/${path}`)
  if (!answer.ok) throw new Error('The picture that was to be drawn is gone.')
  const bitmap = await createImageBitmap(await answer.blob())
  return { bitmap, width: bitmap.width, height: bitmap.height }
}

export class Door {
  // read makes a picture of one of the extension's own files: {bitmap, width, height}.
  constructor(bridge, room, read = open) {
    Object.assign(this, { bridge, room, read })
    this.takes = new Takes(bridge)
    this.stops = new Map()
    this.waits = [] // results of a project that the app does not show now: {project, take, done, failed}
    this.tell = answers(bridge, { stands: () => this.stands(), draw: (asked) => this.draw(asked), stop: ({ id }) => this.stops.get(id)?.abort() })
    bridge.on('project.changed', () => this.keep())
    this.tidy().catch(() => {}) // what is left of an old one takes little room
  }

  async stands() {
    const device = await this.bridge.models.device()
    return { why: whyNot(device), card: device.name ?? '', now: this.room.now }
  }

  async draw({ id, picture: path, take, freedom, project }) {
    const stop = new AbortController()
    this.stops.set(id, stop)
    try {
      const picture = await this.read(path)
      const { text, tokens, seconds, why } = await this.room.draw(picture, { id, name: take.title, from: take.from, freedom, signal: stop.signal })
      picture.bitmap.close?.()
      if (!text) return null
      return await new Promise((done, failed) => {
        this.waits.push({ project, take: { ...take, text, engine: 'model', settings: { freedom }, tokens, seconds, ...(why && { why }) }, done, failed })
        this.keep()
      })
    } finally {
      this.stops.delete(id)
      this.forget(path).catch(() => {}) // tidy does it another day
    }
  }

  // keep puts what was drawn among the results of its project, once that is the one before the person.
  async keep() {
    if (!this.waits.length) return
    const project = await this.bridge.project.get().catch(() => null)
    const mine = this.waits.filter((one) => one.project === project?.id)
    this.waits = this.waits.filter((one) => !mine.includes(one))
    for (const { take, done, failed } of mine) await this.takes.add(take).then(([made]) => done(made.id), failed)
  }

  forget = (path) => this.bridge.files.remove({ folder: OWN, path, gone: true })

  // tidy forgets the pictures whose page went away before they were drawn.
  async tidy() {
    const { entries } = await this.bridge.files.list({ folder: OWN, path: FOLDER })
    for (const { path, modified } of entries) if (Date.now() - modified > OLD) await this.forget(path)
  }
}
