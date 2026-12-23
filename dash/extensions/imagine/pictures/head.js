// head.js: what the first bytes of a picture's file say of it, so that a list of many need not open each: {kind, width,
// height, moves (it has more than one frame)}. null for a file that is none of the kinds that pages show.
export const FIRST = 65_536 // bytes that are enough, but for a photograph with much written before it

const text = (bytes, from, long) => String.fromCharCode(...bytes.subarray(from, from + long))

export function headOf(bytes) {
  const at = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  try {
    if (text(bytes, 1, 3) === 'PNG') return { kind: 'png', width: at.getUint32(16), height: at.getUint32(20), moves: text(bytes, 0, Math.min(bytes.length, 4096)).includes('acTL') }
    if (text(bytes, 0, 3) === 'GIF') return { kind: 'gif', width: at.getUint16(6, true), height: at.getUint16(8, true), moves: true }
    if (text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 4) === 'WEBP') return webp(bytes, at)
    if (at.getUint16(0) === 0xffd8) return jpeg(bytes, at)
    if (text(bytes, 4, 4) === 'ftyp' && /avi[fs]/.test(text(bytes, 8, Math.min(at.getUint32(0), 64)))) return avif(bytes, at)
  } catch (error) {
    if (!(error instanceof RangeError)) throw error // else it is shorter than it says
  }
  return null
}

function webp(bytes, at) {
  const form = text(bytes, 12, 4)
  if (form === 'VP8X') {
    const three = (from) => at.getUint8(from) | (at.getUint8(from + 1) << 8) | (at.getUint8(from + 2) << 16)
    return { kind: 'webp', width: three(24) + 1, height: three(27) + 1, moves: (at.getUint8(20) & 2) !== 0 }
  }
  if (form === 'VP8L') {
    const bits = at.getUint32(21, true)
    return { kind: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1, moves: false }
  }
  return { kind: 'webp', width: at.getUint16(26, true) & 0x3fff, height: at.getUint16(28, true) & 0x3fff, moves: false }
}

function jpeg(bytes, at) {
  for (let i = 2; i < bytes.length; ) {
    const mark = at.getUint16(i)
    if (mark >> 8 !== 0xff) return null
    // The mark of the frame, by any of the ways a JPEG is coded in: not DHT (c4), JPG (c8) and DAC (cc).
    if (mark >= 0xffc0 && mark <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(mark)) return { kind: 'jpg', width: at.getUint16(i + 7), height: at.getUint16(i + 5), moves: false }
    i += 2 + at.getUint16(i + 2)
  }
  return { kind: 'jpg', width: null, height: null, moves: false }
}

// An AVIF keeps its size in a box called ispe; the largest one is that of the picture, the others are its parts.
function avif(bytes, at) {
  let best = null
  for (let i = 4; i + 16 <= bytes.length; i++) {
    if (bytes[i] !== 0x69 || text(bytes, i, 4) !== 'ispe') continue
    const [width, height] = [at.getUint32(i + 8), at.getUint32(i + 12)]
    if (!best || width * height > best.width * best.height) best = { width, height }
  }
  return { kind: 'avif', width: best?.width ?? null, height: best?.height ?? null, moves: text(bytes, 8, 4) === 'avis' }
}
