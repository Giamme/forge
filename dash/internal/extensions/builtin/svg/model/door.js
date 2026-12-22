// door.js: the small model as the studio's page has it: what that asks of the page that runs unseen, where the model is
// (room.js), and what it is told. All of it stays in one window of the app, which has its own model on the graphics card.
//   model.draw {id, picture (a Blob), take, freedom, project}   draw a picture; take says of the result what the page knows
//   model.stop {id}        no more of it: what is there is the drawing
//   model.tell             what is it at? A page has just been opened
// and the other way:
//   model.now {…}          what it is at, as in room.js, or null
//   model.done {id, take (the result's id), wrong (what went wrong)}
import { Takes } from '../doc/takes.js'

export class Door {
  // read makes a picture of a Blob: {bitmap, width, height}.
  constructor(bridge, room, read = (blob) => createImageBitmap(blob).then((bitmap) => ({ bitmap, width: bitmap.width, height: bitmap.height }))) {
    this.bridge = bridge
    this.room = room
    this.read = read
    this.takes = new Takes(bridge)
    this.stops = new Map()
    this.waits = [] // results of a project that the window does not show now
    bridge.on('bus.message', ({ topic, data }) => {
      if (topic === 'model.tell') this.say('model.now', room.now)
      if (topic === 'model.stop') this.stops.get(data.id)?.abort()
      if (topic === 'model.draw') this.draw(data)
    })
    bridge.on('project.changed', () => this.keep())
  }

  say(topic, data) {
    this.bridge.bus.send({ topic, data, here: true }).catch(() => {}) // the window is closing
  }

  async draw({ id, picture: blob, take, freedom, project }) {
    const stop = new AbortController()
    this.stops.set(id, stop)
    try {
      const picture = await this.read(blob)
      const { text, tokens, seconds, why } = await this.room.draw(picture, { id, name: take.title, from: take.from, freedom, signal: stop.signal })
      picture.bitmap.close?.()
      if (text) this.waits.push({ id, project, take: { ...take, text, engine: 'model', settings: { freedom }, tokens, seconds, ...(why && { why }) } })
      else this.say('model.done', { id, take: null })
      await this.keep()
    } catch (error) {
      this.say('model.done', { id, wrong: error.message })
    }
    this.stops.delete(id)
  }

  // keep puts what was drawn among the results of its project, once that is the one before the person.
  async keep() {
    if (!this.waits.length) return
    const project = await this.bridge.project.get()
    const mine = this.waits.filter((one) => one.project === project?.id)
    this.waits = this.waits.filter((one) => !mine.includes(one))
    for (const { id, take } of mine) {
      const [made] = await this.takes.add(take)
      this.say('model.done', { id, take: made.id })
    }
  }
}
