// stage.js: a surface that pans and zooms, for a canvas, a map or a picture: import { stage } from
// './~kit/stage.js'. It moves one element (the world) inside another (the view) and says where things
// are; what is on it is the page's own.
//
//   const s = stage(view, world, { least: 0.05, most: 16, changed: ({ x, y, zoom }) => … })
//   s.fit({ x, y, width, height }), s.zoomTo(1), s.world(event) -> { x, y }, s.view(x, y) -> { x, y }
//
// changed is told a second thing: true for what a page has over the world, as names and outlines, to be drawn at once: where it
// goes somewhere by itself, a picture at a time, and where somebody pans or zooms it. Later it would trail behind: WebKit gives
// a frame that nobody has pressed yet only every second picture to draw in (requestAnimationFrame).
//
// The wheel pans, and zooms with Ctrl or Cmd (a pinch on a trackpad is that too); the middle button and
// the space bar drag, and s.drag(event) from a pointerdown does, for a hand tool. Keys the page may bind:
// s.zoomIn(), s.zoomOut(), s.zoomTo(1), s.fit(…). They go by the middle of the view, or by what about: () => a
// rectangle says one is at, such as what is picked, while that is in sight. When the view changes its size, what was
// fitted into it stays whole, and anything else stays where it is on the screen. head is the room over what is fitted in,
// in pixels of the window: for its name. A page that brings somebody back to where they were keeps s.place and calls
// s.back(place): the window can have another size by then.
//
// heavy: true is for a world that takes long to draw, as a board of pages does. While it moves it is a picture of itself then, which
// the graphics card moves, and it is drawn anew where it rests. The world gets an element around it for that.

const NEARER = 2.5 // how much nearer a picture of the world is taken until it is drawn anew: it gets soft
const FURTHER = 0.6 // as much further away: more of the world shows then, and all of that is drawn larger than it is seen
const SOON = 7 // ms between two steps of a hand that are drawn at once: a mouse can say a thousand times a second where it is
const RESTS = 160 // ms without a step after which the world is drawn as it is seen now
const LEFT = 1200 // ms after which it is no picture any more: somebody who pans does so many times over

const clamp = (value, least, most) => Math.min(most, Math.max(least, value))
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

const spot = ({ x, y, zoom }) => `translate(${x}px, ${y}px) scale(${zoom})`

// pictured answers what puts a heavy world in its place. The picture is a layer, and a layer is drawn once, and then only moved. WebKit
// draws one as large as its own element is, whatever scale that has: a world that is a layer itself and seen at a tenth of its size
// would be drawn with a hundred times the dots that show. So the layer is an element around it, the lens. The world in it has the scale
// at which it was drawn last, and the lens has what came since.
function pictured(world) {
  const lens = document.createElement('div')
  lens.style.cssText = 'position: absolute; top: 0; left: 0; transform-origin: 0 0'
  world.before(lens)
  lens.append(world)
  let drawn = null // the place that the world was drawn at
  let at = null // the one it is to be at
  let resting = 0
  let leaving = 0
  const whole = (n) => Math.round(n * devicePixelRatio) / devicePixelRatio // a picture between two dots of the screen is soft

  function renew() {
    drawn = { ...at }
    world.style.transform = spot(drawn)
    lens.style.transform = ''
  }
  function rest() {
    if (at.zoom !== drawn.zoom) renew()
    leaving = setTimeout(() => {
      lens.style.willChange = ''
      renew()
    }, LEFT - RESTS)
  }
  return (to) => {
    at = { ...to }
    clearTimeout(resting)
    clearTimeout(leaving)
    const nearer = drawn && at.zoom / drawn.zoom
    const jumps = !(nearer >= FURTHER && nearer <= NEARER)
    if (jumps) renew()
    else {
      const [x, y] = [at.x - drawn.x * nearer, at.y - drawn.y * nearer]
      lens.style.willChange = 'transform'
      lens.style.transform = nearer === 1 ? `translate(${whole(x)}px, ${whole(y)}px)` : spot({ x, y, zoom: nearer })
    }
    if (lens.style.willChange) resting = setTimeout(rest, RESTS)
  }
}

export function stage(view, world, { least = 0.05, most = 16, changed = () => {}, wheel = 'pan', padding = 48, head = 0, about = () => null, heavy = false } = {}) {
  const at = { x: 0, y: 0, zoom: 1 }
  let moving = 0
  let space = false
  let whole = null // what was fitted into the view, and into which size, until somebody moves it
  let later = null // where to go once the view has a size
  world.style.transformOrigin = '0 0'
  const lay = heavy ? pictured(world) : (to) => (world.style.transform = spot(to))

  let drew = 0
  function draw(atOnce = false) {
    if (atOnce) drew = performance.now()
    lay(at)
    changed({ ...at }, atOnce)
  }

  // byHand says that it is a step of somebody who pans or zooms.
  function set(next, { smooth = false, byHand = false } = {}) {
    cancelAnimationFrame(moving)
    whole = later = null
    const to = { x: next.x ?? at.x, y: next.y ?? at.y, zoom: clamp(next.zoom ?? at.zoom, least, most) }
    if (!smooth || still() || document.hidden) {
      Object.assign(at, to)
      draw(byHand && performance.now() - drew >= SOON)
      return
    }
    const from = { ...at }
    const start = performance.now()
    const zooms = Math.abs(to.zoom / from.zoom - 1) > 1e-6 // two zooms that are a hair apart say nothing of how far it has come
    const step = (now) => {
      const t = clamp((now - start) / 220, 0, 1)
      const ease = 1 - (1 - t) ** 3
      // The zoom moves evenly to the eye when it is multiplied, not added to.
      at.zoom = from.zoom * (to.zoom / from.zoom) ** ease
      const part = zooms ? (at.zoom - from.zoom) / (to.zoom - from.zoom) : ease
      at.x = from.x + (to.x - from.x) * part
      at.y = from.y + (to.y - from.y) * part
      if (t === 1) Object.assign(at, to)
      else moving = requestAnimationFrame(step) // before the page is told: it may send it elsewhere
      draw(true)
    }
    moving = requestAnimationFrame(step)
  }

  // point is a place of the window in the view's own pixels.
  const point = (event) => {
    const box = view.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }
  const toWorld = (p) => ({ x: (p.x - at.x) / at.zoom, y: (p.y - at.y) / at.zoom })

  // zoomAt keeps what is under a point of the view where it is.
  function zoomAt(zoom, p, options) {
    const next = clamp(zoom, least, most)
    const under = toWorld(p)
    set({ zoom: next, x: p.x - under.x * next, y: p.y - under.y * next }, options)
  }
  const middle = () => ({ x: view.clientWidth / 2, y: view.clientHeight / 2 })
  // zoomBy is the zoom of a key. What one is at comes nearer to the middle as it gets larger.
  function zoomBy(zoom, options) {
    const box = about()
    const from = box && { x: (box.x + box.width / 2) * at.zoom + at.x, y: (box.y + box.height / 2) * at.zoom + at.y }
    if (!from || from.x < 0 || from.y < 0 || from.x > view.clientWidth || from.y > view.clientHeight) return zoomAt(zoom, middle(), options)
    const next = clamp(zoom, least, most)
    const { x, y } = next > at.zoom ? { x: (from.x + middle().x) / 2, y: (from.y + middle().y) / 2 } : from
    return set({ zoom: next, x: x - (box.x + box.width / 2) * next, y: y - (box.y + box.height / 2) * next }, options)
  }
  // centre puts a point of the surface into the middle of the view.
  function centre(point, zoom, options) {
    const { x, y } = middle()
    set({ zoom, x: x - point.x * zoom, y: y - point.y * zoom }, options)
  }

  function onWheel(event) {
    event.preventDefault()
    const lines = event.deltaMode === 1 ? 16 : 1
    if (event.ctrlKey || event.metaKey || (wheel === 'zoom' && !event.shiftKey)) {
      zoomAt(at.zoom * Math.exp(-clamp(event.deltaY * lines, -120, 120) * (event.ctrlKey && Math.abs(event.deltaY) < 50 ? 0.01 : 0.0025)), point(event), { byHand: true })
      return
    }
    // A plain wheel goes up and down, and sideways with Shift; a trackpad does both by itself.
    const across = event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX
    const down = event.shiftKey && !event.deltaX ? 0 : event.deltaY
    set({ x: at.x - across * lines, y: at.y - down * lines }, { byHand: true })
  }

  function drag(event) {
    event.preventDefault()
    event.stopPropagation()
    const from = { ...at }
    view.setPointerCapture(event.pointerId)
    view.toggleAttribute('data-panning', true)
    const move = (e) => set({ x: from.x + e.clientX - event.clientX, y: from.y + e.clientY - event.clientY }, { byHand: true })
    const up = () => {
      view.removeEventListener('pointermove', move)
      view.removeAttribute('data-panning')
    }
    view.addEventListener('pointermove', move)
    view.addEventListener('pointerup', up, { once: true })
    view.addEventListener('pointercancel', up, { once: true })
  }
  // Before the page's own handlers: a press with the space bar down pans, whatever it is on.
  const down = (event) => {
    if (event.button === 1 || (event.button === 0 && space)) drag(event)
  }
  const typing = (target) => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  // The space bar presses the key that has the focus only for who came there by the keyboard: after a press with the
  // pointer it is the view's again.
  let byHand = false
  const pressed = () => (byHand = true)
  const keydown = (event) => {
    if (event.code !== 'Space' || event.repeat || typing(event.target) || (!byHand && event.target instanceof HTMLElement && event.target.closest('button, a, [role="tree"]'))) {
      if (!/^(Control|Shift|Alt|Meta)$/.test(event.key)) byHand &&= event.code === 'Space'
      return
    }
    space = true
    view.toggleAttribute('data-pan', true)
    event.preventDefault()
  }
  const keyup = (event) => {
    if (event.code !== 'Space') return
    space = false
    view.removeAttribute('data-pan')
  }
  view.addEventListener('wheel', onWheel, { passive: false })
  view.addEventListener('pointerdown', down, { capture: true })
  window.addEventListener('pointerdown', pressed, { capture: true })
  window.addEventListener('keydown', keydown)
  window.addEventListener('keyup', keyup)
  window.addEventListener('blur', () => keyup({ code: 'Space' }))

  // Two fingers on a touch screen: they pan and zoom at once.
  const fingers = new Map()
  let pinch = null
  view.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'touch') return
    fingers.set(event.pointerId, point(event))
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()]
      pinch = { far: Math.hypot(a.x - b.x, a.y - b.y), zoom: at.zoom, under: toWorld({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }) }
    }
  })
  view.addEventListener('pointermove', (event) => {
    if (!fingers.has(event.pointerId)) return
    fingers.set(event.pointerId, point(event))
    if (!pinch || fingers.size !== 2) return
    const [a, b] = [...fingers.values()]
    const zoom = clamp((pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.far, least, most)
    set({ zoom, x: (a.x + b.x) / 2 - pinch.under.x * zoom, y: (a.y + b.y) / 2 - pinch.under.y * zoom }, { byHand: true })
  })
  for (const name of ['pointerup', 'pointercancel']) {
    view.addEventListener(name, (event) => {
      fingers.delete(event.pointerId)
      if (fingers.size < 2) pinch = null
    })
  }

  // fit shows a rectangle whole, in the middle; at its own size when it is small. foot is how much of the view's lower
  // end something else lies over.
  function fit(box, { smooth = true, most: top = 1, pad = padding, foot = 0 } = {}) {
    if (!box || !(box.width > 0) || !(box.height > 0)) return
    if (!view.clientWidth) return void (later = () => fit(box, { smooth: false, most: top, pad, foot }))
    const { clientWidth: width, clientHeight } = view
    const height = clientHeight - head - foot
    const zoom = clamp(Math.min((width - pad * 2) / box.width, (height - pad * 2) / box.height), least, Math.min(top, most))
    set({ zoom, x: width / 2 - (box.x + box.width / 2) * zoom, y: head + height / 2 - (box.y + box.height / 2) * zoom }, { smooth })
    whole = { box, width, height: clientHeight, options: { smooth: false, most: Math.min(top, most), pad, foot } }
  }

  // isLost says that next to nothing of a rectangle can be seen.
  function isLost({ x, y, width, height }) {
    const hides = (from, long, room) => Math.min(from + long, room) - Math.max(from, 0) < Math.min(40, long)
    return hides(x * at.zoom + at.x, width * at.zoom, view.clientWidth) || hides(y * at.zoom + at.y, height * at.zoom, view.clientHeight)
  }

  // The view gets another size: a pane beside it goes away, or the window changes.
  let corner = null
  const watch = new ResizeObserver(() => {
    const { left, top, width, height } = view.getBoundingClientRect()
    if (!width) return // it is not shown
    const from = corner
    corner = { left, top, width, height }
    if (later) return later()
    if (whole) {
      if (whole.width !== view.clientWidth || whole.height !== view.clientHeight) fit(whole.box, whole.options)
    } else if (from && (from.left !== left || from.top !== top)) set({ x: at.x + from.left - left, y: at.y + from.top - top })
  })
  watch.observe(view)

  return {
    get at() {
      return { ...at }
    },
    get panning() {
      return space || view.hasAttribute('data-panning')
    },
    // fitted says that what was fitted into the view still is: nobody has moved it since.
    get fitted() {
      return !!whole
    },
    // place is where somebody is, in what a view of any size understands: what is in the middle and how near it is, or
    // the rectangle that was fitted in and still is. A view that is hidden keeps the place it had.
    get place() {
      if (whole) return { fitted: { ...whole.box }, most: whole.options.most }
      const { width, height } = view.clientWidth || !corner ? { width: view.clientWidth, height: view.clientHeight } : corner
      return { middle: toWorld({ x: width / 2, y: height / 2 }), zoom: at.zoom }
    },
    // back goes to a place that was kept, and says whether it was one. options are those of fit; all is what there is to
    // see, for a place that shows none of it any more.
    back(place, { all = null, ...options } = {}) {
      const { fitted, most: near, middle: on, zoom } = place ?? {}
      if (!fitted && ![on?.x, on?.y, zoom].every(Number.isFinite)) return false
      const go = () => {
        if (fitted) fit(fitted, { ...options, smooth: false, most: Number.isFinite(near) ? near : options.most })
        else centre(on, clamp(zoom, least, most))
        if (all && isLost(all)) fit(all, { smooth: false, ...options })
      }
      if (view.clientWidth) go()
      // A page that has just opened is still laying itself out: it goes there again when it has its size.
      if (!view.clientWidth || !corner) later = go
      return true
    },
    set,
    drag,
    // world is the place on the surface under an event of the window; view, the other way round.
    world: (event) => toWorld(point(event)),
    view: (x, y) => ({ x: x * at.zoom + at.x, y: y * at.zoom + at.y }),
    // seen is the part of the surface in view.
    seen: () => ({ ...toWorld({ x: 0, y: 0 }), width: view.clientWidth / at.zoom, height: view.clientHeight / at.zoom }),
    zoomIn: () => zoomBy(at.zoom * 1.25, { smooth: true }),
    zoomOut: () => zoomBy(at.zoom / 1.25, { smooth: true }),
    zoomTo: (zoom, options = { smooth: true }) => zoomBy(zoom, options),
    fit,
    // show moves a rectangle into view when it is out of it, at the same zoom: into the middle, or with near no
    // further than it must. One too large for the view is fitted in.
    show(box, { smooth = true, pad = padding, near = false } = {}) {
      const a = { x: box.x * at.zoom + at.x, y: box.y * at.zoom + at.y }
      const size = { width: box.width * at.zoom, height: box.height * at.zoom }
      const inside = a.x >= 0 && a.y >= 0 && a.x + size.width <= view.clientWidth && a.y + size.height <= view.clientHeight
      if (inside) return
      const by = (from, long, room) => (long > room - pad * 2 ? (room - long) / 2 - from : clamp(0, pad - from, room - pad - long - from))
      if (size.width > view.clientWidth - pad || size.height > view.clientHeight - pad) fit(box, { smooth, pad })
      else if (near) set({ x: at.x + by(a.x, size.width, view.clientWidth), y: at.y + by(a.y, size.height, view.clientHeight) }, { smooth })
      else centre({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, at.zoom, { smooth })
    },
    stop() {
      cancelAnimationFrame(moving)
      window.removeEventListener('pointerdown', pressed, { capture: true })
      window.removeEventListener('keydown', keydown)
      window.removeEventListener('keyup', keyup)
      watch.disconnect()
      view.removeEventListener('wheel', onWheel)
      view.removeEventListener('pointerdown', down, { capture: true })
    },
  }
}
