// Throwaway: says on the page itself what the 3D stage has done so far, copies what it drew into a plain picture, and draws
// a WebGL square of its own beside it.
export const steps: string[] = []
export const step = (name: string) => void steps.push(`${name} ${Math.round(performance.now())}`)
Object.assign(window, { __steps: steps })

let drawn = 0
let reads = ''
const copy = document.createElement('canvas')
copy.width = 260
copy.height = 130
const own = WebGL2RenderingContext.prototype as unknown as Record<string, (...args: unknown[]) => unknown>
for (const name of ['drawArrays', 'drawElements']) {
  const was = own[name]
  own[name] = function (this: WebGL2RenderingContext, ...args: unknown[]) {
    const answer = was.apply(this, args)
    const canvas = this.canvas as HTMLCanvasElement
    if (canvas.className === 'stage-canvas' && !this.getParameter(this.DRAW_FRAMEBUFFER_BINDING)) {
      drawn++
      const b = new Uint8Array(4)
      this.readPixels(Math.floor(this.drawingBufferWidth / 2), Math.floor(this.drawingBufferHeight / 2), 1, 1, this.RGBA, this.UNSIGNED_BYTE, b)
      reads = [...b].join(' ')
      copy.getContext('2d')!.drawImage(canvas, 0, 0, 260, 130)
    }
    return answer
  }
}

function square(options: WebGLContextAttributes, colour: [number, number, number]) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 44
  const gl = canvas.getContext('webgl2', options)
  const paint = () => {
    if (!gl) return
    gl.clearColor(...colour, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    requestAnimationFrame(paint)
  }
  paint()
  return canvas
}

setTimeout(() => {
  const box = document.createElement('div')
  box.id = 'probe'
  Object.assign(box.style, { position: 'fixed', right: '12px', bottom: '40px', width: '270px', zIndex: '9999', background: '#fff', color: '#000', font: '10px monospace', border: '1px solid red', padding: '4px', pointerEvents: 'none' })
  const text = document.createElement('div')
  const row = document.createElement('div')
  row.style.display = 'flex'
  row.style.gap = '4px'
  row.append(square({}, [1, 0.5, 0]), square({ alpha: false, antialias: true }, [0, 0.5, 1]), square({ antialias: false }, [0, 0.7, 0]))
  box.append(row, copy, text)
  document.body.append(box)
  setInterval(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.stage-canvas')
    const at = canvas?.getBoundingClientRect()
    const style = canvas && getComputedStyle(canvas)
    text.textContent = `${steps.slice(-14).join(' | ')} || drawn ${drawn} mid ${reads} || canvas ${canvas ? `${canvas.width}x${canvas.height} at ${[at!.x, at!.y, at!.width, at!.height].map(Math.round).join(',')} ${style!.display} ${style!.visibility} ${style!.opacity}` : 'none'} || ${document.visibilityState} focus ${document.hasFocus()}`
  }, 500)
}, 2500)
