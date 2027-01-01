// codes.js: barcodes that a scanner reads: Code 128 as bars, and a QR code as a square of cells.

// How wide the three bars and three gaps of each sign of Code 128 are; the last one ends it, with a bar more.
const WIDTHS = '212222222122222221121223121322131222122213122312132212221213221312231212112232122132122231113222123122123221223211221132221231213212223112312131311222321122321221312212322112322211212123212321232121111323131123131321112313132113132311211313231113231311112133112331132131113123113321133121313121211331231131213113213311213131311123311321331121312113312311332111314111221411431111111224111422121124121421141122141221112214112412122114122411142112142211241211221114413111241112134111111242121142121241114212124112124211411212421112421211212141214121412121111143111341131141114113114311411113411311113141114131311141411131211412211214211232'
const START = 104
const STOP = [2, 3, 3, 1, 1, 1, 2]

// barsOf gives a text as the widths of bars and gaps in turn, in the smallest bar: letters, digits and the usual signs.
export function barsOf(text) {
  const known = [...text].map((one) => one.charCodeAt(0) - 32).filter((n) => n >= 0 && n < 95)
  const signs = [START, ...known]
  const check = known.reduce((sum, n, i) => sum + n * (i + 1), START) % 103
  return [...[...signs, check].flatMap((n) => [...WIDTHS.slice(n * 6, n * 6 + 6)].map(Number)), ...STOP]
}

// ---- QR codes, of 21 to 41 cells a side, that still read with a seventh of them gone

const ROOM = [0, 16, 28, 44, 64, 86, 108] // bytes that one of each size holds
const GUARD = [0, 10, 16, 26, 18, 24, 16] // bytes that guard each of its blocks
const BLOCKS = [0, 1, 1, 1, 2, 2, 4]
export const SQUARE = ROOM.at(-1) - 2 // letters at most, those with accents count twice

const times = (a, b) => {
  let out = 0
  for (let i = 7; i >= 0; i--) out = (out << 1) ^ ((out >> 7) * 0x11d) ^ (((b >> i) & 1) * a)
  return out
}

function guarding(data, count) {
  const by = new Uint8Array(count)
  by[count - 1] = 1
  let root = 1
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < count; j++) by[j] = times(by[j], root) ^ (by[j + 1] ?? 0)
    root = times(root, 2)
  }
  const out = new Uint8Array(count)
  for (const one of data) {
    const first = one ^ out[0]
    out.copyWithin(0, 1)
    out[count - 1] = 0
    for (let j = 0; j < count; j++) out[j] ^= times(by[j], first)
  }
  return out
}

const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2]

// squareOf gives a text as rows of cells, true where one is dark.
export function squareOf(text) {
  const bytes = new TextEncoder().encode(text).slice(0, SQUARE)
  const size = ROOM.findIndex((room, i) => i && room >= bytes.length + 2)
  const wide = size * 4 + 17
  const bits = []
  const put = (value, count) => {
    for (let i = count - 1; i >= 0; i--) bits.push((value >> i) & 1)
  }
  put(4, 4)
  put(bytes.length, 8)
  for (const one of bytes) put(one, 8)
  put(0, Math.min(4, ROOM[size] * 8 - bits.length))
  while (bits.length % 8) bits.push(0)
  for (let fill = 0xec; bits.length < ROOM[size] * 8; fill ^= 0xfd) put(fill, 8)
  const data = Array.from({ length: ROOM[size] }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((sum, bit) => sum * 2 + bit, 0))
  const each = ROOM[size] / BLOCKS[size]
  const blocks = Array.from({ length: BLOCKS[size] }, (_, i) => data.slice(i * each, (i + 1) * each))
  const guards = blocks.map((block) => guarding(block, GUARD[size]))
  const woven = [...Array.from({ length: each }, (_, i) => blocks.map((block) => block[i])).flat(), ...Array.from({ length: GUARD[size] }, (_, i) => guards.map((one) => one[i])).flat()]

  const cells = Array.from({ length: wide }, () => new Array(wide).fill(false))
  const fixed = Array.from({ length: wide }, () => new Array(wide).fill(false))
  const set = (x, y, dark) => {
    if (x < 0 || y < 0 || x >= wide || y >= wide) return
    cells[y][x] = Boolean(dark)
    fixed[y][x] = true
  }
  for (let i = 0; i < wide; i++) for (const [x, y] of [[6, i], [i, 6]]) set(x, y, i % 2 === 0)
  const eye = (cx, cy, far) => {
    for (let y = -far; y <= far; y++) {
      for (let x = -far; x <= far; x++) {
        const r = Math.max(Math.abs(x), Math.abs(y))
        set(cx + x, cy + y, far === 4 ? r !== 2 && r !== 4 : r !== 1)
      }
    }
  }
  for (const [x, y] of [[3, 3], [wide - 4, 3], [3, wide - 4]]) eye(x, y, 4)
  if (size > 1) eye(wide - 7, wide - 7, 2)
  const told = (mask) => {
    let rest = mask
    for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >> 9) * 0x537)
    const sign = ((mask << 10) | rest) ^ 0x5412
    const bit = (i) => (sign >> i) & 1
    for (let i = 0; i < 6; i++) set(8, i, bit(i))
    set(8, 7, bit(6))
    set(8, 8, bit(7))
    set(7, 8, bit(8))
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i))
    for (let i = 0; i < 8; i++) set(wide - 1 - i, 8, bit(i))
    for (let i = 8; i < 15; i++) set(8, wide - 15 + i, bit(i))
    set(8, wide - 8, true)
  }
  told(0)
  let n = 0
  for (let right = wide - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let row = 0; row < wide; row++) {
      const y = ((right + 1) & 2) === 0 ? wide - 1 - row : row
      for (const x of [right, right - 1]) {
        if (fixed[y][x]) continue
        cells[y][x] = n < woven.length * 8 && Boolean((woven[n >> 3] >> (7 - (n & 7))) & 1)
        n++
      }
    }
  }
  const masked = (mask) => cells.forEach((row, y) => row.forEach((_, x) => (fixed[y][x] ? 0 : (row[x] = row[x] !== (MASKS[mask](x, y) === 0)))))
  const costs = MASKS.map((_, mask) => {
    masked(mask)
    told(mask)
    const cost = costOf(cells)
    masked(mask)
    return cost
  })
  const best = costs.indexOf(Math.min(...costs))
  masked(best)
  told(best)
  return cells
}

// costOf says how hard a square is to read: long runs, blocks of one kind, what looks like one of its eyes, too much dark.
function costOf(cells) {
  const wide = cells.length
  let cost = 0
  let dark = 0
  for (const at of [(a, b) => cells[a][b], (a, b) => cells[b][a]]) {
    for (let a = 0; a < wide; a++) {
      let row = ''
      for (let b = 0; b < wide; b++) row += at(a, b) ? '1' : '0'
      for (const [run] of row.matchAll(/0{5,}|1{5,}/g)) cost += run.length - 2
      cost += 40 * [...row.matchAll(/(?=10111010000|00001011101)/g)].length
    }
  }
  for (let y = 0; y < wide; y++) {
    for (let x = 0; x < wide; x++) {
      if (cells[y][x]) dark++
      if (x && y && cells[y][x] === cells[y - 1][x] && cells[y][x] === cells[y][x - 1] && cells[y][x] === cells[y - 1][x - 1]) cost += 3
    }
  }
  return cost + Math.floor(Math.abs(dark / (wide * wide) - 0.5) * 20) * 10
}
