import { forge } from './~kit/forge-kit.js'
import { Players } from './~kit/sound.js'
import { graphics } from './graphics.js'

const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const within = (seconds, work) => Promise.race([work, wait(seconds * 1000).then(() => { throw new Error(`nothing in ${seconds} s`) })])
const tried = async (work, seconds = 10) => {
  try {
    return await within(seconds, Promise.resolve().then(work))
  } catch (error) {
    return { wrong: `${error?.name}: ${error?.message}`.slice(0, 240) }
  }
}

// A quarter of a second, a tone one can hardly hear.
function tone() {
  const rate = 24000
  const n = rate / 4
  const bytes = new DataView(new ArrayBuffer(44 + n * 2))
  const text = (at, words) => [...words].forEach((one, i) => bytes.setUint8(at + i, one.charCodeAt(0)))
  text(0, 'RIFF'); bytes.setUint32(4, 36 + n * 2, true); text(8, 'WAVEfmt '); bytes.setUint32(16, 16, true); bytes.setUint16(20, 1, true)
  bytes.setUint16(22, 1, true); bytes.setUint32(24, rate, true); bytes.setUint32(28, rate * 2, true); bytes.setUint16(32, 2, true); bytes.setUint16(34, 16, true)
  text(36, 'data'); bytes.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++) bytes.setInt16(44 + i * 2, 120 * Math.sin(i / 8), true)
  return new Blob([bytes], { type: 'audio/wav' })
}
const address = URL.createObjectURL(tone())
const players = new Players({ most: 1 })

const heard = async (element) => {
  element.src = address
  const over = new Promise((done) => (element.onended = () => done('heard')))
  await element.play()
  return within(5, over)
}
const say = (one) => one.wrong ?? one

async function sounds() {
  const element = players.take()
  const pooled = say(await tried(() => heard(element), 6))
  players.give(element)
  const context = new AudioContext()
  await wait(150)
  const state = context.state
  context.close()
  return { fresh: say(await tried(() => heard(new Audio()), 6)), pooled, context: state }
}

const canvasTypes = async () => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 8, height: 8 })
  canvas.getContext('2d').fillRect(0, 0, 8, 8)
  const types = ['image/png', 'image/jpeg', 'image/webp', 'image/avif']
  return Promise.all(types.map(async (type) => (await new Promise((done) => canvas.toBlob(done, type, 0.8)))?.type))
}

const there = () => ({
  idle: 'requestIdleCallback' in window, imageDecoder: 'ImageDecoder' in window, audioEncoder: 'AudioEncoder' in window, videoEncoder: 'VideoEncoder' in window,
  offscreen: 'OffscreenCanvas' in window, highlights: 'highlights' in CSS, regexpEscape: 'escape' in RegExp, fromBase64: 'fromBase64' in Uint8Array,
  iterators: typeof Iterator === 'function' && 'map' in Iterator.prototype, promiseTry: 'try' in Promise, withResolvers: 'withResolvers' in Promise,
  arrayFromAsync: 'fromAsync' in Array, setUnion: 'union' in Set.prototype, popover: 'popover' in HTMLElement.prototype, moveBefore: 'moveBefore' in Element.prototype,
  startViewTransition: 'startViewTransition' in document, activation: 'userActivation' in navigator, scheduler: 'scheduler' in window, eyedropper: 'EyeDropper' in window,
  trusted: 'trustedTypes' in window, storage: 'storage' in navigator, locks: 'locks' in navigator, shared: 'SharedArrayBuffer' in window, jspi: 'Suspending' in WebAssembly,
  selectorHas: CSS.supports('selector(:has(a))'), startingStyle: 'CSSStartingStyleRule' in window, fieldSizing: CSS.supports('field-sizing', 'content'),
  anchors: CSS.supports('anchor-name', '--a'), interpolate: CSS.supports('interpolate-size', 'allow-keywords'), textWrap: CSS.supports('text-wrap', 'balance'),
  pretty: CSS.supports('text-wrap', 'pretty'), lightDark: CSS.supports('color', 'light-dark(red, blue)'), textBox: CSS.supports('text-box', 'trim-both cap alphabetic'),
  contentVisibility: CSS.supports('content-visibility', 'auto'), scrollbarColor: CSS.supports('scrollbar-color', 'red blue'), scrollbarGutter: CSS.supports('scrollbar-gutter', 'stable'),
  cornerShape: CSS.supports('corner-shape', 'squircle'), baselineLast: CSS.supports('align-items', 'last baseline'),
})

const ogg = async () => {
  const bytes = await (await fetch('./voice.ogg')).arrayBuffer()
  const context = new OfflineAudioContext(1, 48000, 48000)
  const { duration } = await context.decodeAudioData(bytes.slice(0))
  const element = Object.assign(new Audio(), { muted: true, src: './voice.ogg' })
  await new Promise((done, failed) => Object.assign(element, { onloadedmetadata: done, onerror: () => failed(element.error) }))
  return { decoded: Math.round(duration * 100) / 100, element: Math.round(element.duration * 100) / 100, says: new Audio().canPlayType('audio/ogg; codecs=opus') }
}

const inWorker = async () => {
  const worker = forge.worker('./worker.js', { name: 'probe' })
  const answer = new Promise((done, failed) => Object.assign(worker, { onmessage: ({ data }) => done(data), onerror: (event) => failed(new Error(event.message)) }))
  worker.postMessage('go')
  try {
    return await within(12, answer)
  } finally {
    worker.terminate()
  }
}

export async function look(where, shown = () => {}) {
  const since = Date.now()
  const { read_only } = await forge.hello
  const facts = { where, at: since, agent: navigator.userAgent, secure: isSecureContext, isolated: crossOriginIsolated, cores: navigator.hardwareConcurrency, ratio: devicePixelRatio, size: [innerWidth, innerHeight],
    dark: matchMedia('(prefers-color-scheme: dark)').matches, less: matchMedia('(prefers-reduced-motion: reduce)').matches, read_only }
  const keep = async () => {
    shown(facts)
    await forge.store.set({ key: where, value: facts }).catch((error) => (facts.keep = String(error)))
  }
  facts.there = await tried(there)
  facts.canvas = await tried(canvasTypes)
  facts.opus = await tried(async () => ('AudioEncoder' in window ? (await AudioEncoder.isConfigSupported({ codec: 'opus', sampleRate: 48000, numberOfChannels: 1, bitrate: 48000 })).supported : false))
  facts.ogg = await tried(ogg)
  await keep()
  facts.kit = await tried(() => forge.models.device())
  facts.graphics = await tried(graphics, 40)
  await keep()
  facts.worker = await tried(inWorker, 15)
  facts.took = Date.now() - since
  facts.tries = []
  await keep()
  for (;;) {
    const at = Date.now()
    facts.tries = [...facts.tries, { at, pressed: window.pressed ?? 0, active: navigator.userActivation?.hasBeenActive, ...(await sounds()) }].slice(-40)
    await keep()
    await wait(Math.max(200, 2500 - (Date.now() - at)))
  }
}
