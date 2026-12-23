// mark.js: writes into a picture's file that a model made it, in the words that IPTC has for that (Digital Source Type:
// trained algorithmic media) and that search engines and news rooms look for. It says no more: the words that somebody
// drew it from are theirs.
const TYPE = 'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia'

const sheet = (tool) =>
  `<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmp:CreatorTool="${tool.replace(/[<>&"]/g, '')}"><Iptc4xmpExt:DigitalSourceType>${TYPE}</Iptc4xmpExt:DigitalSourceType></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`

const encoder = new TextEncoder()
const bytesOf = (...parts) => {
  const all = parts.map((part) => (typeof part === 'string' ? encoder.encode(part) : Uint8Array.from(part)))
  const whole = new Uint8Array(all.reduce((sum, { length }) => sum + length, 0))
  let at = 0
  for (const part of all) {
    whole.set(part, at)
    at += part.length
  }
  return whole
}
const big = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const little = (n) => big(n).toReversed()

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc = (bytes) => (bytes.reduce((c, byte) => CRC[(c ^ byte) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0

// A PNG is a row of chunks: the text goes right after the first, which says how large it is.
function png(file, text) {
  const chunk = bytesOf('iTXt', 'XML:com.adobe.xmp', [0, 0, 0, 0, 0], text)
  const from = 8 + 25
  return [file.slice(0, from), bytesOf(big(chunk.length - 4), chunk, big(crc(chunk))), file.slice(from)]
}

// A JPEG begins with segments: the text is one of them, after the one that says it is a JPEG.
function jpg(file, text, head) {
  const from = head[2] === 0xff && head[3] === 0xe0 ? 4 + head[4] * 256 + head[5] : 2
  const own = bytesOf('http://ns.adobe.com/xap/1.0/', [0], text)
  return [file.slice(0, from), bytesOf([0xff, 0xe1, (own.length + 2) >> 8, (own.length + 2) & 255], own), file.slice(from)]
}

// A WebP is a row of chunks too. Only the long form has room for a text: a short one gets its head.
function webp(file, text, head, { width, height }) {
  const form = String.fromCharCode(...head.subarray(12, 16))
  const long = form === 'VP8X'
  const three = (n) => little(n).slice(0, 3)
  const alpha = form === 'VP8L' && (head[24] & 0x10) !== 0
  const first = long ? bytesOf(head.subarray(12, 20), [head[20] | 4], head.subarray(21, 30)) : bytesOf('VP8X', little(10), [4 | (alpha ? 16 : 0), 0, 0, 0], three(width - 1), three(height - 1))
  const own = encoder.encode(text)
  const last = bytesOf('XMP ', little(own.length), own, own.length % 2 ? [0] : [])
  const rest = file.slice(long ? 30 : 12)
  return [bytesOf('RIFF', little(4 + first.length + rest.size + last.length), 'WEBP'), first, rest, last]
}

const WRITES = { 'image/png': png, 'image/jpeg': jpg, 'image/webp': webp }

// marked is a file that a canvas wrote, a Blob of size (width, height), with the mark in it.
export async function marked(file, size, tool = 'Imagine') {
  const head = new Uint8Array(await file.slice(0, 64).arrayBuffer())
  return new Blob(WRITES[file.type](file, sheet(tool), head, size), { type: file.type })
}
