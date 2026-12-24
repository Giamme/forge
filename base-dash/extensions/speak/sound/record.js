// record.js: lines made into files of the project: a sound, one for all of them or one each, with captions beside it.
import { RATE } from '../engine/about.js'
import { fileName } from '../doc/library.js'
import { srt, vtt } from './captions.js'
import { mix } from './mix.js'
import { canOgg, ogg } from './ogg.js'
import { wav } from './wav.js'

export const KINDS = ['ogg', 'wav']
export const CAPTIONS = { vtt, srt }

const cancelled = () => Object.assign(new Error('Stopped'), { kind: 'cancelled' })
export const kindOf = (path) => path.match(/\.(\w+)$/)?.[1].toLowerCase() ?? ''
export const bare = (path) => path.replace(/\.\w+$/, '')

// placesOf are the files that come of lines saved one each: voice/welcome/02-welcome-to-the-shop.ogg.
export function placesOf(lines, path) {
  const wide = Math.max(2, String(lines.length).length)
  return lines.map(({ text }, i) => `${bare(path)}/${String(i + 1).padStart(wide, '0')}-${fileName(text.split(/\s+/).slice(0, 5).join(' '))}.${kindOf(path)}`)
}

// record makes the files and answers them: [{path, seconds, size}]. A line is {id, who, voice, text, pause}; captions is
// vtt, srt or nothing; on is told how far it is, 0 to 1.
export async function record(files, sounds, lines, { path, each = false, captions = null, title = '', voices = '', on = () => {}, signal } = {}) {
  const kind = kindOf(path)
  if (!KINDS.includes(kind)) throw new Error(`A sound is saved as ${KINDS.map((one) => `.${one}`).join(' or ')}`)
  if (kind === 'ogg' && !(await canOgg())) throw new Error('This browser cannot make an .ogg: save it as .wav')
  if (!lines.length) throw new Error('There is nothing to say yet')
  // Who stops it does not wait for what is being made just then.
  const stopped = new Promise((_, reject) => {
    if (signal?.aborted) reject(cancelled())
    signal?.addEventListener('abort', () => reject(cancelled()), { once: true })
  })
  stopped.catch(() => {}) // nobody waits for it once all is made
  const unless = (work) => Promise.race([stopped, work])
  const whole = []
  const all = lines.reduce((sum, { text }) => sum + text.length, 0)
  let done = 0
  for (const line of lines) {
    whole.push({ ...line, sound: await unless(sounds.whole(line)) })
    done += line.text.length
    on((done / all) * 0.9)
  }
  const places = each ? placesOf(lines, path) : [path]
  const out = []
  for (const [i, place] of places.entries()) {
    const some = each ? [whole[i]] : whole
    const { samples, words } = mix(some, RATE)
    const about = { title: each ? some[0].text.slice(0, 200) : title, voice: `${each ? some[0].who : voices}, made with AI voices`, by: 'Speak' }
    const bytes = await unless(kind === 'wav' ? wav(samples, RATE, about) : ogg(samples, RATE, { about }))
    await files.put({ folder: '.', path: place, data: bytes })
    if (captions) await files.write({ folder: '.', path: `${bare(place)}.${captions}`, text: CAPTIONS[captions](words) })
    out.push({ path: place, seconds: samples.length / RATE, size: bytes.length })
    on(0.9 + (0.1 * (i + 1)) / places.length)
  }
  return out
}
