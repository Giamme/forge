// ogg.js: samples as an .ogg file with Opus in it, a tenth of the size of a .wav. The browser encodes the sound; the file
// around it (RFC 3533 and 7845) is made here.
const OPUS = 48000 // Opus counts time in 48,000 parts a second, whatever the rate of the sound
const TURN = 960 // of them in each packet: 20 ms
const PAGE = 50 // packets on a page: one second

export const canOgg = async () => {
  if (typeof AudioEncoder === 'undefined') return false
  const { supported } = await AudioEncoder.isConfigSupported({ codec: 'opus', sampleRate: OPUS, numberOfChannels: 1, bitrate: 48000 }).catch(() => ({}))
  return !!supported
}

// ogg answers the file's bytes. The sound is given at a rate that divides 48,000; on is told how far it is, from 0 to 1.
export async function ogg(samples, rate, { bitrate = 48000, about = {}, on = () => {} } = {}) {
  const packets = []
  let head = null
  let wrong = null
  const encoder = new AudioEncoder({
    output: (chunk, meta) => {
      head ??= meta?.decoderConfig?.description
      const bytes = new Uint8Array(chunk.byteLength)
      chunk.copyTo(bytes)
      packets.push(bytes)
    },
    error: (error) => (wrong ??= error),
  })
  encoder.configure({ codec: 'opus', sampleRate: OPUS, numberOfChannels: 1, bitrate, opus: { application: 'audio', frameDuration: 20_000 } })
  // A second at a time: an hour of sound would not fit in the memory twice.
  const times = OPUS / rate
  for (let at = 0; at < samples.length && !wrong; at += rate) {
    const data = finer(samples, times, at, at + rate)
    encoder.encode(new AudioData({ format: 'f32', sampleRate: OPUS, numberOfFrames: data.length, numberOfChannels: 1, timestamp: (at / rate) * 1e6, data }))
    if (encoder.encodeQueueSize > 8) await new Promise((done) => encoder.addEventListener('dequeue', done, { once: true }))
    on(at / samples.length)
  }
  if (!wrong) await encoder.flush().catch((error) => (wrong ??= error))
  if (encoder.state !== 'closed') encoder.close()
  if (wrong) throw wrong
  return file(packets, { head: head && new Uint8Array(head.buffer ?? head), length: samples.length * times, rate, about })
}

const REACH = 16 // samples on each side that say what lies between two
const tables = new Map() // times -> one table for each place between two samples

const tablesOf = (times) => {
  if (!tables.has(times)) {
    tables.set(times, Array.from({ length: times }, (_, k) => {
      const table = Float32Array.from({ length: REACH * 2 }, (__, i) => {
        const x = i - REACH + 1 - k / times
        const window = 0.5 + 0.5 * Math.cos((Math.PI * x) / REACH)
        return (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * window
      })
      const sum = table.reduce((all, n) => all + n, 0)
      return table.map((n) => n / sum / 32768)
    }))
  }
  return tables.get(times)
}

// finer answers a part of the sound with so many samples for each one: Opus is given the whole rate itself, since not every
// browser's encoder takes 24,000. What lies between two samples is worked out with a windowed sinc, which adds nothing
// one could hear.
export function finer(samples, times, start = 0, end = samples.length) {
  const count = Math.min(end, samples.length) - start
  const out = new Float32Array(count * times)
  const all = tablesOf(times)
  for (let i = 0; i < count; i++) {
    out[i * times] = samples[start + i] / 32768
    for (let k = 1; k < times; k++) {
      let sum = 0
      const table = all[k]
      for (let j = 0; j < REACH * 2; j++) sum += (samples[start + i + j - REACH + 1] ?? 0) * table[j]
      out[i * times + k] = sum
    }
  }
  return out
}

// file puts packets into pages: first who speaks (OpusHead) and what it is (OpusTags), each on a page of its own.
export function file(packets, { head = null, length, rate, about = {}, serial = Math.floor(Math.random() * 2 ** 32) }) {
  const first = header(head, rate)
  const skip = first[10] | (first[11] << 8) // what the encoder put before the sound, which a player leaves out
  const pages = [page([first], { serial, number: 0, time: 0, kind: 2 }), page([tags(about)], { serial, number: 1, time: 0, kind: 0 })]
  for (let at = 0; at < packets.length; at += PAGE) {
    const some = packets.slice(at, at + PAGE)
    const last = at + PAGE >= packets.length
    const time = last ? Math.min(skip + length, packets.length * TURN) : (at + PAGE) * TURN
    pages.push(page(some, { serial, number: pages.length, time, kind: last ? 4 : 0 }))
  }
  return joined(pages)
}

function header(given, rate) {
  if (given && String.fromCharCode(...given.subarray(0, 8)) === 'OpusHead') return given
  const out = new Uint8Array(19)
  out.set(letters('OpusHead'))
  const view = new DataView(out.buffer)
  view.setUint8(8, 1)
  view.setUint8(9, 1)
  view.setUint16(10, 312, true)
  view.setUint32(12, rate, true)
  return out
}

function tags({ title, voice, by = 'Speak' }) {
  const said = Object.entries({ TITLE: title, ARTIST: voice, ENCODER: by }).filter(([, value]) => value)
  const words = [by, ...said.map(([name, value]) => `${name}=${value}`)].map((one) => new TextEncoder().encode(one))
  const count = (n) => new Uint8Array(new Uint32Array([n]).buffer)
  return joined([letters('OpusTags'), count(words[0].length), words[0], count(said.length), ...words.slice(1).flatMap((one) => [count(one.length), one])])
}

function page(packets, { serial, number, time, kind }) {
  // A packet is as many parts of 255 bytes as it fills, and one shorter, which ends it.
  const sizes = packets.flatMap(({ length }) => [...Array(Math.floor(length / 255)).fill(255), length % 255])
  const out = joined([new Uint8Array(27 + sizes.length), ...packets])
  const view = new DataView(out.buffer)
  out.set(letters('OggS'))
  view.setUint8(5, kind)
  view.setBigUint64(6, BigInt(time), true)
  view.setUint32(14, serial, true)
  view.setUint32(18, number, true)
  view.setUint8(26, sizes.length)
  out.set(sizes, 27)
  view.setUint32(22, sum(out), true)
  return out
}

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let r = n << 24
  for (let i = 0; i < 8; i++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1
  return r >>> 0
})
const sum = (bytes) => bytes.reduce((crc, byte) => ((crc << 8) ^ TABLE[((crc >>> 24) ^ byte) & 255]) >>> 0, 0)

const letters = (text) => Uint8Array.from(text, (letter) => letter.charCodeAt(0))

function joined(parts) {
  const out = new Uint8Array(parts.reduce((n, one) => n + one.length, 0))
  let at = 0
  for (const one of parts) {
    out.set(one, at)
    at += one.length
  }
  return out
}
