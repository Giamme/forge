// Molten: what lies behind Home is a pool of metal that cools. Cold, it is thick and has a dark skin; warm, the skin cracks
// and melts, it glows, and it runs. The pointer is what warms it, also while it rests, and what stirs it; a press strikes it.
// The heat is carried by the flow, and how thick the metal is follows from its heat. On the graphics card, small passes first:
//   flow   (a sixth of the size)  how fast the metal moves: pushed by the pointer, held back where it is cold
//   heat   (a sixth)              how warm it is, and how far each part of it was carried
//   form   (half)                 its folds, its skin and the cracks in it
//   throw  (a twelfth)            the light that the hot part throws, near and far
//   show   (as large as Home)     its own light, and the light on it
// The same light falls on what stands on Home: a tiny picture of it goes to shine, which the page lays over its tiles.
import type { Effect, Hand, Look, Place } from './effect'
import { EVEN, FLOW, FORM, HEAT, PRESS, SHINE, SHOW, SPARK, SPARKS, SPREAD, THROW, VERTEX } from './molten-shaders'

// The picture of the light: as few dots as show no corner once it is stretched over the page.
export const SHINE_SIZE = { width: 64, height: 40 }

const ASKED: WebGLContextAttributes = { alpha: false, antialias: false, depth: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true }

// The names that a processor playing a graphics card gives itself. Not every browser counts that as slow.
const PLAYED = /swiftshader|llvmpipe|softpipe|software|basic render/i

// cardOf is the graphics card's drawing on a canvas, or null where there is none that can draw this: no WebGL2, or one that the
// processor would have to play, which would take it from everything else.
export function cardOf(canvas: HTMLCanvasElement): WebGL2RenderingContext | null {
  if (typeof WebGL2RenderingContext === 'undefined') return null
  const gl = canvas.getContext('webgl2', ASKED)
  if (!gl) return null
  const named = gl.getExtension('WEBGL_debug_renderer_info')
  if (PLAYED.test(String(gl.getParameter(named?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)))) return null
  return (gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')) ? gl : null
}

const MOST_DOTS = 3.2e6 // of the picture, however large and fine the screen is
const FINEST = 1.5 // dots for a pixel
const COARSEST = 0.5 // of what it would be
const QUIET = 8 // places that the last pass knows of
const STRIKES = 4 // presses in one picture
const SPARKS_MOST = 220
const AWAY = -9999

interface Sheet {
  texture: WebGLTexture
  frame: WebGLFramebuffer
  width: number
  height: number
}

interface Program {
  id: WebGLProgram
  at(name: string): WebGLUniformLocation | null
}

interface Spark extends Place {
  vx: number
  vy: number
  left: number // seconds
}

type SheetName = 'flow' | 'flow2' | 'heat' | 'heat2' | 'press' | 'press2' | 'spread' | 'form' | 'light' | 'light2'

export function molten(gl: WebGL2RenderingContext, shine: (dots: Uint8ClampedArray) => void): Effect {
  const canvas = gl.canvas as HTMLCanvasElement
  const waits = gl.getExtension('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null

  const shader = (kind: number, text: string) => {
    const made = gl.createShader(kind)!
    gl.shaderSource(made, text)
    gl.compileShader(made)
    return made
  }
  // All are handed to the card at once, and asked for only when they are ready: it makes them side by side, and the page
  // does not stand still for them.
  const program = (fragment: string, vertex = VERTEX): Program => {
    const id = gl.createProgram()
    gl.attachShader(id, shader(gl.VERTEX_SHADER, vertex))
    gl.attachShader(id, shader(gl.FRAGMENT_SHADER, fragment))
    gl.linkProgram(id)
    const places = new Map<string, WebGLUniformLocation | null>()
    return {
      id,
      at(name) {
        if (!places.has(name)) places.set(name, gl.getUniformLocation(id, name))
        return places.get(name)!
      },
    }
  }
  const P = {
    flow: program(FLOW),
    spread: program(SPREAD),
    press: program(PRESS),
    even: program(EVEN),
    heat: program(HEAT),
    form: program(FORM),
    throw: program(THROW),
    shine: program(SHINE),
    show: program(SHOW),
    sparks: program(SPARKS, SPARK),
  }

  const plain = gl.createVertexArray()
  const lines = gl.createVertexArray()
  const lot = gl.createBuffer()
  let begun = false // what hangs on the finished programs is set
  const begin = () => {
    begun = true
    for (const { id } of Object.values(P)) {
      if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`The background was not made: ${gl.getProgramInfoLog(id)}`)
    }
    const seat = gl.getAttribLocation(P.sparks.id, 'spark')
    gl.bindVertexArray(lines)
    gl.bindBuffer(gl.ARRAY_BUFFER, lot)
    gl.enableVertexAttribArray(seat)
    gl.vertexAttribPointer(seat, 3, gl.FLOAT, false, 0, 0)
    gl.bindVertexArray(plain)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
  }

  const sheet = (width: number, height: number): Sheet => {
    const texture = gl.createTexture()
    const frame = gl.createFramebuffer()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    return { texture, frame, width, height }
  }

  let S = {} as Record<SheetName, Sheet>
  let look: Look | null = null
  let w = 0
  let h = 0
  let time = Math.random() * 400
  let breath = 1
  let finer = 1
  let cold = true // new sheets: it has not lain there yet
  let sparks: Spark[] = []

  const drop = () => {
    for (const { texture, frame } of Object.values(S)) {
      gl.deleteTexture(texture)
      gl.deleteFramebuffer(frame)
    }
    S = {} as Record<SheetName, Sheet>
    w = h = 0
  }
  const sheets = () => {
    const ratio = Math.min(FINEST, devicePixelRatio, Math.sqrt(MOST_DOTS / (w * h))) * finer
    canvas.width = Math.max(1, Math.round(w * ratio))
    canvas.height = Math.max(1, Math.round(h * ratio))
    const small = (by: number) => sheet(Math.max(8, Math.round(w / by)), Math.max(8, Math.round(h / by)))
    S = {
      flow: small(6),
      flow2: small(6),
      heat: small(6),
      heat2: small(6),
      press: small(6),
      press2: small(6),
      spread: small(6),
      form: small(Math.min(2.5, 2 / finer)),
      light: small(12),
      light2: small(12),
    }
    cold = true
  }

  // A pass draws onto a sheet, or onto the page. from: the sheets that it reads, by the names that it has for them.
  const pass = (p: Program, to: Omit<Sheet, 'texture'> | null, from: Record<string, Sheet>, set?: () => void) => {
    gl.useProgram(p.id)
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.frame ?? null)
    gl.viewport(0, 0, to?.width ?? canvas.width, to?.height ?? canvas.height)
    Object.entries(from).forEach(([name, { texture }], i) => {
      gl.activeTexture(gl.TEXTURE0 + i)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.uniform1i(p.at(name), i)
    })
    gl.uniform2f(p.at('size'), w, h)
    gl.uniform1f(p.at('time'), time)
    set?.()
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  const swap = (name: 'flow' | 'heat' | 'press') => {
    const was = S[name]
    S[name] = S[`${name}2`]
    S[`${name}2`] = was
  }

  // step is what happens to the metal in dt seconds.
  const step = (dt: number, hand: Pick<Hand, 'x' | 'y' | 'wasX' | 'wasY' | 'there'>, strikes: readonly Place[]) => {
    time += dt
    const hits = new Float32Array(STRIKES * 4)
    for (let i = 0; i < STRIKES; i++) hits.set(strikes[i] ? [strikes[i].x, h - strikes[i].y, 1, 1] : [AWAY, AWAY, 0, 0], i * 4)
    const common = (p: Program) => {
      gl.uniform1f(p.at('dt'), dt)
      gl.uniform4f(p.at('stroke'), hand.wasX, h - hand.wasY, hand.x, h - hand.y)
      gl.uniform4fv(p.at('strike'), hits)
    }
    const held = (v: number) => Math.max(-1500, Math.min(1500, v / dt)) * hand.there
    pass(P.flow, S.flow2, { flow: S.flow, heat: S.heat }, () => {
      common(P.flow)
      gl.uniform2f(P.flow.at('push'), held(hand.x - hand.wasX), held(hand.wasY - hand.y))
    })
    swap('flow')
    pass(P.spread, S.spread, { flow: S.flow })
    for (let i = 0; i < 12; i++) {
      pass(P.press, S.press2, { press: S.press, spread: S.spread })
      swap('press')
    }
    pass(P.even, S.flow2, { flow: S.flow, press: S.press })
    swap('flow')
    pass(P.heat, S.heat2, { flow: S.flow, heat: S.heat }, () => {
      common(P.heat)
      gl.uniform1f(P.heat.at('there'), hand.there)
    })
    swap('heat')
  }

  // The light of what is hot, spread near and far. Hot metal is never quite even.
  const throwLight = () => {
    breath = 1 + 0.05 * Math.sin(time * 1.3) + 0.035 * Math.sin(time * 3.1 + 1)
    const leg = (n: number, from: Sheet, to: Sheet, x: number, y: number) =>
      pass(P.throw, to, { from }, () => {
        gl.uniform2f(P.throw.at('way'), x, y)
        gl.uniform1i(P.throw.at('leg'), n)
      })
    leg(0, S.heat, S.light2, 14, 0)
    leg(1, S.light2, S.light, 0, 14)
    leg(2, S.light, S.light2, 62, 0)
    leg(3, S.light2, S.light, 0, 62)
  }

  // The tiny picture is fetched without waiting for it: it comes a picture or two later.
  const { width: tw, height: th } = SHINE_SIZE
  const dots = new Uint8ClampedArray(tw * th * 4)
  const tiny = { texture: gl.createTexture(), frame: gl.createFramebuffer(), width: tw, height: th }
  const box = gl.createBuffer()
  let asked: WebGLSync | null = null
  gl.bindTexture(gl.TEXTURE_2D, tiny.texture)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, tw, th, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  gl.bindFramebuffer(gl.FRAMEBUFFER, tiny.frame)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tiny.texture, 0)
  const fetchShine = (dark: boolean) => {
    if (asked) {
      if (gl.clientWaitSync(asked, 0, 0) === gl.TIMEOUT_EXPIRED) return
      gl.deleteSync(asked)
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, box)
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, dots)
      shine(dots)
    }
    pass(P.shine, tiny, { thrown: S.light }, () => {
      gl.uniform1f(P.shine.at('dark'), dark ? 1 : 0)
      gl.uniform1f(P.shine.at('breath'), breath)
    })
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, box)
    gl.bufferData(gl.PIXEL_PACK_BUFFER, dots.length, gl.STREAM_READ)
    gl.readPixels(0, 0, tw, th, gl.RGBA, gl.UNSIGNED_BYTE, 0)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    asked = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    gl.flush()
  }

  // Struck metal throws sparks, and so does a hand that is quick. They fall, and are gone in a second.
  const fly = ({ x, y }: Place, many: number, vx = 0, vy = 0) => {
    for (let i = 0; i < many && sparks.length < SPARKS_MOST; i++) {
      const way = -Math.PI * Math.random() * 1.16 + 0.25
      const fast = 140 + Math.random() ** 2 * 620
      sparks.push({ x, y, vx: Math.cos(way) * fast + vx * 0.35, vy: Math.sin(way) * fast + vy * 0.35 - 60, left: 0.35 + Math.random() * 0.65 })
    }
  }
  const age = (dt: number) => {
    for (const s of sparks) {
      const held = Math.exp(-dt * 1.1)
      s.left -= dt
      s.vx *= held
      s.vy += 980 * dt
      s.x += s.vx * dt
      s.y += s.vy * dt
    }
    sparks = sparks.filter((s) => s.left > 0 && s.y < h + 40)
  }
  const flares = ({ hot, dark }: Look) => {
    if (!sparks.length) return
    const corners = sparks.flatMap((s) => {
      const warm = Math.min(1, s.left * 2.2)
      const fast = Math.hypot(s.vx, s.vy) || 1
      const far = Math.min(26, 5 + fast * 0.03)
      const [dx, dy] = [s.vx / fast, s.vy / fast]
      const [px, py] = [-dy * 1.15, dx * 1.15]
      return [s.x + px, s.y + py, warm, s.x - px, s.y - py, warm, s.x - dx * far, s.y - dy * far, warm * 0.1]
    })
    gl.bindVertexArray(lines)
    gl.bindBuffer(gl.ARRAY_BUFFER, lot)
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(corners), gl.STREAM_DRAW)
    gl.useProgram(P.sparks.id)
    gl.uniform2f(P.sparks.at('size'), w, h)
    gl.uniform3fv(P.sparks.at('hot'), hot)
    gl.uniform1f(P.sparks.at('dark'), dark ? 1 : 0)
    gl.enable(gl.BLEND)
    gl.drawArrays(gl.TRIANGLES, 0, sparks.length * 3)
    gl.disable(gl.BLEND)
    gl.bindVertexArray(plain)
  }

  const dress = ({ desk, ink, dark, quiet }: Look) => {
    const places = new Float32Array(QUIET * 4).fill(AWAY)
    const depth = new Float32Array(QUIET * 2).fill(1)
    quiet.slice(0, QUIET).forEach((q, i) => {
      places.set([q.left, q.top, q.right, q.bottom], i * 4)
      depth.set([q.soft, q.least], i * 2)
    })
    gl.uniform3fv(P.show.at('desk'), desk)
    gl.uniform3fv(P.show.at('ink'), ink)
    gl.uniform1f(P.show.at('dark'), dark ? 1 : 0)
    gl.uniform1f(P.show.at('breath'), breath)
    gl.uniform4fv(P.show.at('quiet'), places)
    gl.uniform2fv(P.show.at('quietest'), depth)
  }

  return {
    ready() {
      if (begun) return true
      if (waits && !Object.values(P).every(({ id }) => gl.getProgramParameter(id, waits.COMPLETION_STATUS_KHR))) return false
      begin()
      return true
    },
    lay(next) {
      look = next
      if (next.width === w && next.height === h) return
      drop()
      w = next.width
      h = next.height
      sheets()
    },
    draw(dt, hand, strikes) {
      if (!look || !w) return
      age(dt)
      for (const at of strikes) fly(at, 46)
      const far = Math.hypot(hand.x - hand.wasX, hand.y - hand.wasY)
      if (hand.there > 0.5 && far > 26 && Math.random() < 0.5) fly(hand, far > 60 ? 2 : 1, ((hand.x - hand.wasX) / dt) * 0.5, ((hand.y - hand.wasY) / dt) * 0.5)
      if (cold) {
        cold = false
        for (let i = 0; i < 40; i++) step(0.12, { x: AWAY, y: -AWAY, wasX: AWAY, wasY: -AWAY, there: 0 }, [])
      }
      step(dt, hand, strikes)
      pass(P.form, S.form, { heat: S.heat })
      throwLight()
      fetchShine(look.dark)
      pass(P.show, null, { form: S.form, heat: S.heat, thrown: S.light }, () => dress(look!))
      flares(look)
    },
    ease() {
      if (finer <= COARSEST || !w) return false
      finer = Math.max(COARSEST, finer * 0.7)
      const size = { w, h }
      drop()
      ;({ w, h } = size)
      sheets()
      return true
    },
    rest() {
      drop()
      canvas.width = canvas.height = 1
    },
    end() {
      sparks = []
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}
