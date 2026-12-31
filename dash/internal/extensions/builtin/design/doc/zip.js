// zip.js: several files as one, stored as they are, for a person to save in one go.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let sum = n
  for (let i = 0; i < 8; i++) sum = sum & 1 ? (sum >>> 1) ^ 0xedb88320 : sum >>> 1
  return sum
})
const sumOf = (bytes) => (bytes.reduce((sum, byte) => TABLE[(sum ^ byte) & 255] ^ (sum >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0

// zipOf makes the bytes of a zip of files, [{name, text}], or [{name, data}] where one is no text.
export function zipOf(files) {
  const words = new TextEncoder()
  const parts = []
  const list = []
  let at = 0
  // Each number takes so many bytes, the least of them first.
  const head = (sizes) => {
    const view = new DataView(new ArrayBuffer(sizes.reduce((sum, [, size]) => sum + size, 0)))
    let i = 0
    for (const [n, size] of sizes) (size === 4 ? view.setUint32(i, n, true) : view.setUint16(i, n, true), (i += size))
    return new Uint8Array(view.buffer)
  }
  const put = (to, ...all) => all.forEach((bytes) => to.push(bytes))
  for (const { name, text, data = words.encode(text) } of files) {
    const title = words.encode(name)
    // The names are UTF-8, and all are of the first day that a zip can say.
    const same = [[20, 2], [0x0800, 2], [0, 2], [0, 2], [0x21, 2], [sumOf(data), 4], [data.length, 4], [data.length, 4], [title.length, 2], [0, 2]]
    const first = head([[0x04034b50, 4], ...same])
    put(parts, first, title, data)
    put(list, head([[0x02014b50, 4], [20, 2], ...same, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]]), title)
    at += first.length + title.length + data.length
  }
  const size = list.reduce((sum, bytes) => sum + bytes.length, 0)
  const all = [...parts, ...list, head([[0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [size, 4], [at, 4], [0, 2]])]
  const out = new Uint8Array(all.reduce((sum, bytes) => sum + bytes.length, 0))
  let i = 0
  for (const bytes of all) {
    out.set(bytes, i)
    i += bytes.length
  }
  return out
}
