// zip.js: several files as one, a ZIP archive: they are stored as they are, since pictures are packed already.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc = (data) => {
  let c = 0xffffffff
  for (const byte of data) c = TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const UTF8 = 0x0800 // that names are

// zipOf is the archive of files, {name, data: Uint8Array}; two of one name both stay: b.png, b-2.png.
export function zipOf(files, when = new Date()) {
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1)
  const day = (Math.max(0, when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate()
  const names = new Set()
  const [parts, list] = [[], []]
  let at = 0
  const push = (to, bytes) => (to.push(bytes), bytes.length)
  for (const { name, data } of files) {
    let own = name
    for (let n = 2; names.has(own); n++) own = name.replace(/(\.\w+)?$/, `-${n}$1`)
    names.add(own)
    const said = new TextEncoder().encode(own)
    const fields = [[20, 2], [UTF8, 2], [0, 2], [time, 2], [day, 2], [crc(data), 4], [data.length, 4], [data.length, 4], [said.length, 2], [0, 2]]
    const start = at
    at += push(parts, words([[0x04034b50, 4], ...fields])) + push(parts, said) + push(parts, data)
    push(list, words([[0x02014b50, 4], [20, 2], ...fields, [0, 2], [0, 2], [0, 2], [0, 4], [start, 4]]))
    push(list, said)
  }
  const long = list.reduce((sum, one) => sum + one.length, 0)
  return joined([...parts, ...list, words([[0x06054b50, 4], [0, 2], [0, 2], [names.size, 2], [names.size, 2], [long, 4], [at, 4], [0, 2]])])
}

// words are numbers of 2 or 4 bytes, the lowest first.
function words(list) {
  const bytes = new Uint8Array(list.reduce((sum, [, size]) => sum + size, 0))
  const view = new DataView(bytes.buffer)
  let at = 0
  for (const [n, size] of list) {
    if (size === 2) view.setUint16(at, n, true)
    else view.setUint32(at, n, true)
    at += size
  }
  return bytes
}

function joined(parts) {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return all
}
