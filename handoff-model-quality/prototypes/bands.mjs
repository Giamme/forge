// node bands.mjs <png> x y w h : how much there is at each width in a part of a picture, by light alone
import { execFileSync } from 'node:child_process'
export function read(file, crop) {
  const [W, H] = execFileSync('magick', ['identify', '-format', '%w %h', file]).toString().split(' ').map(Number)
  const [x, y, w, h] = crop ?? [0, 0, W, H]
  const raw = execFileSync('magick', [file, '-crop', `${w}x${h}+${x}+${y}`, '+repage', '-alpha', 'off', '-colorspace', 'Gray', '-depth', '8', 'gray:-'], { maxBuffer: 1 << 28 })
  return { w, h, data: Float32Array.from(raw, (n) => n) }
}
const blurred = ({ w, h, data }, r) => {
  const pass = (src, n, m, a, b) => { // box of 2r+1 along a
    const out = new Float32Array(src.length)
    for (let j = 0; j < m; j++) { let sum = 0
      const get = (i) => src[Math.min(n - 1, Math.max(0, i)) * a + j * b]
      for (let i = -r; i <= r; i++) sum += get(i)
      for (let i = 0; i < n; i++) { out[i * a + j * b] = sum / (2 * r + 1); sum += get(i + r + 1) - get(i - r) } }
    return out }
  let d = data
  for (let k = 0; k < 2; k++) d = pass(pass(d, w, h, 1, w), h, w, w, 1)
  return { w, h, data: d }
}
export function bands(pic, radii = [1, 2, 4, 8, 16]) {
  let last = pic; const out = []
  for (const r of radii) { const b = blurred(pic, r); out.push(last.data.map((n, i) => n - b.data[i])); last = b }
  return out
}
export function told(pic, cell = 24) {
  const list = bands(pic); const { w, h } = pic
  return list.map((d) => { // rms, and share of cells that have something
    let all = 0; for (const n of d) all += n * n
    const cells = []
    for (let y = 0; y + cell <= h; y += cell) for (let x = 0; x + cell <= w; x += cell) { let s = 0; for (let j = 0; j < cell; j++) for (let i = 0; i < cell; i++) s += d[(y + j) * w + x + i] ** 2; cells.push(Math.sqrt(s) / cell) }
    cells.sort((a, b) => a - b)
    return { rms: Math.sqrt(all / d.length), low: cells[Math.floor(cells.length * 0.25)], mid: cells[cells.length >> 1], high: cells[Math.floor(cells.length * 0.9)] } })
}
if (process.argv[1].endsWith('bands.mjs')) {
  const [file, ...c] = process.argv.slice(2)
  const pic = read(file, c.length ? c.map(Number) : null)
  told(pic).forEach((b, k) => console.log(`${[2, 4, 8, 16, 32][k]} px: rms ${b.rms.toFixed(2)}  quiet quarter ${b.low.toFixed(2)}  median ${b.mid.toFixed(2)}  busy tenth ${b.high.toFixed(2)}`))
}
