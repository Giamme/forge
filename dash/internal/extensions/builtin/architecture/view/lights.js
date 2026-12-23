// lights.js: small lights that run along the links one looks at, from who uses to what is used. They lie on a sheet of
// their own over the map, so that nothing of the map is drawn again for them. After a few rounds they are gone: they
// say which way a link goes, and then leave one to read.

const TIME = 5200 // ms, from the first to the last
const PACE = 0.17 // how far one goes in a millisecond, in pixels
const APART = 210 // how far one is behind the other on a long way
const MOST = 60 // ways: of more one would see a crowd, and no way in it

export class Lights {
  constructor(el) {
    this.canvas = el.appendChild(document.createElement('canvas'))
    this.canvas.setAttribute('aria-hidden', 'true')
    this.canvas.className = 'lights'
    this.ctx = this.canvas.getContext('2d')
    this.name = ''
  }

  // follow takes the ways as they lie in the window now: [{at(share) -> [x, y], long, colour}]. name says what they are
  // the ways of: with another one the lights begin anew.
  follow(trails, name, { size, scale }) {
    Object.assign(this, { trails: trails.slice(-MOST), size, scale })
    if (name !== this.name) Object.assign(this, { name, since: performance.now() })
    if (!name || !trails.length) return this.stop()
    if (!this.asked && performance.now() - this.since < TIME) this.step()
    return undefined
  }
  stop() {
    cancelAnimationFrame(this.asked)
    this.asked = 0
    if (this.drawn) this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
    this.drawn = false
  }
  step() {
    this.asked = requestAnimationFrame(() => {
      const passed = performance.now() - this.since
      if (passed > TIME) return this.stop()
      this.draw(passed)
      return this.step()
    })
  }

  draw(passed) {
    const { canvas, ctx, size, scale } = this
    const [w, h] = [Math.round(size.width * scale), Math.round(size.height * scale)]
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h })
    canvas.style.width = `${size.width}px`
    canvas.style.height = `${size.height}px`
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.clearRect(0, 0, size.width, size.height)
    this.drawn = true
    const strong = Math.min(1, passed / 260, (TIME - passed) / 900)
    for (const { at, long, colour } of this.trails) {
      if (!(long > 24)) continue
      const every = Math.max(APART, long)
      ctx.fillStyle = colour
      for (let far = (passed * PACE) % every; far < long; far += every) {
        // It comes out of one and goes into the other.
        const share = far / long
        const own = strong * Math.min(1, far / 18, (long - far) / 18)
        const [x, y] = at(share)
        for (const [r, part] of [[6.5, 0.16], [3.6, 0.38], [1.9, 1]]) {
          ctx.globalAlpha = own * part
          ctx.beginPath()
          ctx.arc(x, y, r, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }
    ctx.globalAlpha = 1
  }
}
