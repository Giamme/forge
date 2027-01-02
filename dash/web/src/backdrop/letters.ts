// Pictures set in letters. Each letter is the one that looks most like what is to be seen at its place, by its six parts (two
// across, three down). Only letters that are others than before are drawn, dot by dot, and the page gets those lines that have
// some: that is several times as quick as to ask it for each letter. All but the cutting of the signs needs no page.
const SIGNS = [...' .\'`,:-_~"^()/\\<>+=*rcvxzsunoaeJLTYFVXOQ0CU#8&%$@MWBdbpqkhmw4369']
const LEVELS = 7 // of ink in one part, finer where there is little
const SHADES = 16 // of a dot between the ground and the letter
const FONT = '"JetBrains Mono", ui-monospace, monospace'

// Signs are all of them in one size: the dots of each, and how much ink it has in each of its parts.
export interface Signs {
  masks: Uint8Array
  parts: Float32Array
}

// Piece is a part of the picture, in its dots from the top left.
export interface Piece {
  x: number
  y: number
  width: number
  height: number
}

export interface Letters {
  // put says what is to be seen at one place: the ink of its six parts, each 0 to 1, and the colours of the letter and the ground,
  // each as three numbers from 0 to 255.
  put(place: number, ink: Float32Array, letter: Float32Array, ground: Float32Array): void
  // changed gives what is another than it was the last time: the dots of its pieces, one after the other, in spare where that is
  // large enough.
  changed(spare?: ArrayBuffer | null): { pieces: Piece[]; dots: Uint8ClampedArray<ArrayBuffer> }
}

// letters sets so many of them, each of wide x high dots.
export function letters({ masks, parts }: Signs, across: number, down: number, wide: number, high: number): Letters {
  const line = across * wide
  const dots = new Uint32Array(line * down * high)
  const was = new Int32Array(across * down * 2).fill(-1)
  const best = new Int8Array(LEVELS ** 6).fill(-1) // found as they are asked for
  const wants = new Float32Array(6)
  const ramp = new Uint32Array(SHADES)
  const firsts = new Int32Array(down).fill(across) // of each line: where something changed in it
  const lasts = new Int32Array(down).fill(-1)

  const like = (code: number) => {
    for (let i = 0, rest = code; i < 6; i++) {
      const level = rest % LEVELS
      wants[i] = (level / (LEVELS - 1)) ** 2
      rest = (rest - level) / LEVELS
    }
    let least = Infinity
    let found = 0
    for (let sign = 0; sign < SIGNS.length; sign++) {
      let off = 0
      for (let i = 0; i < 6; i++) {
        const by = wants[i] - parts[sign * 6 + i]
        off += by * by
      }
      if (off < least) {
        least = off
        found = sign
      }
    }
    return (best[code] = found)
  }

  return {
    put(place, ink, letter, ground) {
      let code = 0
      for (let i = 5; i >= 0; i--) code = code * LEVELS + Math.min(LEVELS - 1, Math.round(Math.sqrt(Math.max(0, ink[i])) * (LEVELS - 1)))
      const sign = best[code] < 0 ? like(code) : best[code]
      // A colour that is a shade off is the same: most of what is cold stays as it is from one picture to the next.
      const r = letter[0] & 0xf8
      const g = letter[1] & 0xf8
      const b = letter[2] & 0xf8
      const gr = (ground[0] + 0.5) & 0xfe
      const gg = (ground[1] + 0.5) & 0xfe
      const gb = (ground[2] + 0.5) & 0xfe
      const one = sign ? (sign << 24) | (r << 16) | (g << 8) | b : 0
      const two = (gr << 16) | (gg << 8) | gb
      if (was[place * 2] === one && was[place * 2 + 1] === two) return
      was[place * 2] = one
      was[place * 2 + 1] = two
      const x = place % across
      const y = (place - x) / across
      for (let i = 0; i < SHADES; i++) {
        const by = i / (SHADES - 1)
        ramp[i] = 0xff000000 | ((gb + (b - gb) * by) << 16) | ((gg + (g - gg) * by) << 8) | (gr + (r - gr) * by)
      }
      for (let row = 0, from = sign * wide * high, to = y * high * line + x * wide; row < high; row++, to += line) {
        for (let i = 0; i < wide; i++) dots[to + i] = ramp[masks[from++]]
      }
      if (x < firsts[y]) firsts[y] = x
      if (x > lasts[y]) lasts[y] = x
    },
    changed(spare) {
      // Lines that follow one another go in one piece.
      const pieces: Piece[] = []
      let many = 0
      for (let y = 0; y < down; y++) {
        if (lasts[y] < 0) continue
        let [first, last, end] = [firsts[y], lasts[y], y + 1]
        for (; end < down && lasts[end] >= 0; end++) {
          first = Math.min(first, firsts[end])
          last = Math.max(last, lasts[end])
        }
        const piece = { x: first * wide, y: y * high, width: (last + 1 - first) * wide, height: (end - y) * high }
        pieces.push(piece)
        many += piece.width * piece.height
        y = end
      }
      firsts.fill(across)
      lasts.fill(-1)
      const room = spare && spare.byteLength >= many * 4 ? spare : new ArrayBuffer(many * 4)
      const out = new Uint32Array(room, 0, many)
      let to = 0
      for (const { x, y, width, height } of pieces) {
        for (let row = y; row < y + height; row++, to += width) out.set(dots.subarray(row * line + x, row * line + x + width), to)
      }
      return { pieces, dots: new Uint8ClampedArray(room, 0, many * 4) }
    },
  }
}

// cutSigns draws every sign once, in the page's own font, and measures it.
export function cutSigns(wide: number, high: number): Signs | null {
  const sheet = document.createElement('canvas')
  sheet.width = wide * SIGNS.length
  sheet.height = high
  const pen = sheet.getContext('2d', { willReadFrequently: true })
  if (!pen) return null
  pen.fillStyle = 'black'
  pen.fillRect(0, 0, sheet.width, high)
  pen.fillStyle = 'white'
  pen.font = `600 ${high * 0.9}px ${FONT}`
  pen.textAlign = 'center'
  SIGNS.forEach((sign, i) => {
    pen.save()
    pen.beginPath()
    pen.rect(i * wide, 0, wide, high)
    pen.clip()
    pen.fillText(sign, (i + 0.5) * wide, high * 0.77)
    pen.restore()
  })
  const { data } = pen.getImageData(0, 0, sheet.width, high)
  const masks = new Uint8Array(SIGNS.length * wide * high)
  const parts = new Float32Array(SIGNS.length * 6)
  const all = new Float32Array(6)
  SIGNS.forEach((_, sign) => {
    all.fill(0)
    for (let y = 0; y < high; y++) {
      for (let x = 0; x < wide; x++) {
        const ink = data[(y * sheet.width + sign * wide + x) * 4] / 255
        const part = Math.min(2, Math.floor((y * 3) / high)) * 2 + (x * 2 >= wide ? 1 : 0)
        masks[(sign * high + y) * wide + x] = Math.round(ink * (SHADES - 1))
        parts[sign * 6 + part] += ink
        all[part]++
      }
    }
    for (let i = 0; i < 6; i++) parts[sign * 6 + i] /= all[i]
  })
  // The fullest sign stands for all the ink there is.
  let most = 0.01
  for (let sign = 0; sign < SIGNS.length; sign++) most = Math.max(most, parts.subarray(sign * 6, sign * 6 + 6).reduce((a, b) => a + b) / 6)
  for (let i = 0; i < parts.length; i++) parts[i] = Math.min(1, parts[i] / (most * 1.12))
  return { masks, parts }
}
