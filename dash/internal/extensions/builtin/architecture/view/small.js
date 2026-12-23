// small.js: the small map in the corner: the whole project, and where in it one is. A press or a drag goes there.

const ROOM = 5

export class Small {
  constructor(studio, canvas) {
    this.studio = studio
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    const go = (event) => {
      const at = this.at(event)
      const { map } = studio
      const [x, y] = map.middle
      const { zoom } = map.stage.at
      map.halt({ hand: true })
      map.stage.set({ x: x - at.x * zoom, y: y - at.y * zoom })
    }
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !studio.scene) return
      event.preventDefault()
      canvas.setPointerCapture(event.pointerId)
      // From far inside a press first goes out, to where there is something to see.
      const whole = studio.map.viewOf([''])
      if (studio.map.stage.at.zoom > whole.zoom * 5) studio.map.stage.set({ zoom: whole.zoom * 2.4 })
      go(event)
      const move = (e) => go(e)
      const up = () => {
        canvas.removeEventListener('pointermove', move)
        canvas.removeEventListener('pointerup', up)
        canvas.removeEventListener('pointercancel', up)
      }
      canvas.addEventListener('pointermove', move)
      canvas.addEventListener('pointerup', up)
      canvas.addEventListener('pointercancel', up)
    })
  }

  get frame() {
    const { width, height } = this.studio.scene.whole
    const [w, h] = [this.canvas.clientWidth, this.canvas.clientHeight]
    const unit = Math.min((w - ROOM * 2) / width, (h - ROOM * 2) / height)
    return { unit, x: (w - width * unit) / 2, y: (h - height * unit) / 2, w, h }
  }
  at(event) {
    const box = this.canvas.getBoundingClientRect()
    const { unit, x, y } = this.frame
    return { x: (event.clientX - box.left - x) / unit, y: (event.clientY - box.top - y) / unit }
  }

  draw() {
    const { studio, canvas, ctx } = this
    const { scene, view, map } = studio
    // With the whole project in view it would say nothing.
    const away = !scene || !view.minimap || this.sees()
    canvas.toggleAttribute('data-away', away)
    if (away || !canvas.clientWidth) return
    const { colours } = map
    const scale = window.devicePixelRatio || 1
    const { unit, x, y, w, h } = this.frame
    if (canvas.width !== Math.round(w * scale)) Object.assign(canvas, { width: Math.round(w * scale), height: Math.round(h * scale) })
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const changes = !!studio.compare
    for (const id of scene.atlas.root.parts) {
      const part = scene.atlas.get(id)
      const box = scene.at(id)
      ctx.fillStyle = changes && part.was ? { new: colours.addInk, gone: colours.delInk, changed: colours.amber }[part.was] : colours.rule2
      ctx.globalAlpha = !changes ? 1 : !part.was ? 0.5 : part.was === 'changed' ? 0.55 : 0.9
      ctx.beginPath()
      ctx.roundRect(x + box.x * unit, y + box.y * unit, Math.max(2, box.width * unit), Math.max(1.5, box.height * unit), 1.5)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    const seen = map.stage.seen()
    const [width, height] = [Math.max(7, seen.width * unit), Math.max(6, seen.height * unit)]
    const [cx, cy] = [x + (seen.x + seen.width / 2) * unit, y + (seen.y + seen.height / 2) * unit]
    ctx.beginPath()
    ctx.roundRect(Math.max(1, cx - width / 2), Math.max(1, cy - height / 2), Math.min(width, w - 2), Math.min(height, h - 2), 2)
    ctx.lineWidth = 1.5
    ctx.strokeStyle = colours.uses
    ctx.stroke()
  }

  // sees tells whether the map shows all, or nearly.
  sees() {
    const { map, scene } = this.studio
    const { width, height } = scene.whole
    const seen = map.stage.seen()
    return seen.width >= width * 0.96 && seen.height >= height * 0.9 && seen.x < width * 0.1 && seen.y < height * 0.1
  }
}
