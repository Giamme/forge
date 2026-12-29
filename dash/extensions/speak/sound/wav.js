// wav.js: samples as a .wav file: 16 bits, one channel. about says in the file what it is, for whoever finds it later.
export function wav(samples, rate, about = {}) {
  const info = Object.entries({ INAM: about.title, IART: about.voice, ISFT: about.by }).filter(([, value]) => value)
  const texts = info.map(([name, value]) => {
    const bytes = new TextEncoder().encode(`${value}\0`)
    return { name, bytes, size: bytes.length + (bytes.length % 2) }
  })
  const list = texts.length ? 12 + texts.reduce((n, one) => n + 8 + one.size, 0) : 0
  const size = 44 + samples.length * 2 + list
  const out = new Uint8Array(size)
  const view = new DataView(out.buffer)
  let at = 0
  const word = (text) => {
    for (const letter of text) out[at++] = letter.charCodeAt(0)
  }
  const long = (n) => (view.setUint32(at, n, true), (at += 4))
  const short = (n) => (view.setUint16(at, n, true), (at += 2))
  word('RIFF'), long(size - 8), word('WAVE')
  word('fmt '), long(16), short(1), short(1), long(rate), long(rate * 2), short(2), short(16)
  if (list) {
    word('LIST'), long(list - 8), word('INFO')
    for (const { name, bytes, size: whole } of texts) {
      word(name), long(bytes.length)
      out.set(bytes, at)
      at += whole
    }
  }
  word('data'), long(samples.length * 2)
  for (let i = 0; i < samples.length; i++, at += 2) view.setInt16(at, samples[i], true)
  return out
}
