// voice.js: the model at work, in a thread of its own (worker.js). It is Kale TTS 1 tiny with the library that comes with
// it (vendor/kale), and says two things more than that does: when each word is spoken, which the model knows and its
// library keeps to itself, and which words are in no list, so that it guessed how to say them.
import { EttinTokenizer } from '../vendor/kale/frontend/ettin.js'
import { BritishG2p, britishNormalizer } from '../vendor/kale/frontend/words/enGb.js'
import { G2p, G2pModel, normalizer, readTable, sentences } from '../vendor/kale/frontend/words/kaleTts.js'
import { KaleTTS, termsReplacer } from '../vendor/kale/js/kale-tts.mjs'
import { FILES, RATE } from './about.js'
import { align } from './align.js'
import { wordsOf } from './pieces.js'
import { isAddress, plain, sayAs, USUAL } from './words.js'

// The model works out how many frames each sound lasts on its way, in a tensor that is not among its outputs. A graph is
// a protobuf message, and two that follow one another are read as one: these bytes are a graph with nothing in it but one
// more output, of that name, so that the file on the disk stays the one its makers published.
const LENGTHS = '/Clip_output_0'
const more = (name) => {
  const field = (tag, bytes) => [tag, bytes.length, ...bytes]
  const type = field(0x12, field(0x0a, [0x08, 0x01])) // type: a tensor of floats
  return Uint8Array.from(field(0x3a, field(0x62, [...field(0x0a, [...new TextEncoder().encode(name)]), ...type])))
}
const FRAME = 600 // samples
const END = 0 // the sound that begins and ends a sentence
const SPACE = 16 // the one that stands between two words
const GAP = 0.12 // seconds of silence between two sentences

const text = (bytes) => new TextDecoder().decode(bytes)
const letters = (word) => word.toLowerCase().replaceAll('’', "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')

// How English is read, as they say it in America or in Britain: a text as sentences of plain words ("87%" is "eighty
// seven percent"), and those as sounds. guesses has the words that no list has.
const ACCENTS = {
  'en-us': { folder: 'frontend/words/', G2p, normalizer },
  'en-gb': { folder: 'frontend/words/en-gb/', G2p: BritishG2p, normalizer: britishNormalizer },
}

async function reading(accent, read) {
  const { folder, G2p: Sounds, normalizer: plainly } = ACCENTS[accent]
  const [model, list, own, terms] = await Promise.all(['g2p.bin', 'lexicon.tsv', 'override.public.tsv', 'terms.tsv'].map((name) => read(folder + name)))
  const words = readTable(text(own), readTable(text(list)))
  const sounds = new Sounds(words, new G2pModel(model))
  const guesses = new Set()
  const guess = sounds.fallback.bind(sounds)
  sounds.fallback = (word) => (guesses.add(word), guess(word))
  const [inWords, named] = [plainly(words), termsReplacer(text(terms))]
  const fe = {
    own: plain, // what is said for what is written, the project's own words among it (words.js)
    said: (part) => inWords(named(fe.own(part))),
    sentences: (part) => sentences(part, fe.said),
    ipa: (sentence) => sounds.phonemes(sentence),
    guesses,
  }
  return fe
}

export class Voice {
  // open reads the model: read answers a file of it as an ArrayBuffer, by its path; ort is the ONNX runtime.
  static async open(ort, read) {
    const [voices, letters, words, graph] = await Promise.all([FILES.voices, FILES.letters, FILES.words, FILES.graph].map(read))
    const tail = more(LENGTHS)
    const bytes = new Uint8Array(graph.byteLength + tail.length)
    bytes.set(new Uint8Array(graph))
    bytes.set(tail, graph.byteLength)
    const session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], logSeverityLevel: 3 })
    const tts = new KaleTTS(ort, session, '', '', JSON.parse(text(voices)), JSON.parse(text(letters)).model.vocab)
    tts.ettinTok = new EttinTokenizer(JSON.parse(text(words)))
    return new Voice(tts, read)
  }

  constructor(tts, read) {
    this.tts = tts
    this.read = read
    this.readings = {} // accent -> a promise of how it is read
    this.sheets = {} // a voice's id -> a promise of what makes the model speak so
  }

  sheet(id) {
    return (this.sheets[id] ??= this.load(id).catch((error) => {
      delete this.sheets[id]
      throw error
    }))
  }

  async load(id) {
    const { voices, voiceInputs, ort } = this.tts
    const meta = voices.find((one) => one.id === id)
    if (!meta) throw new Error(`There is no voice ${id}`)
    const accent = meta.accent in ACCENTS ? meta.accent : 'en-us'
    this.readings[accent] ??= reading(accent, this.read)
    const [style, extra, fe] = await Promise.all([this.read(`voices/${id}.bin`), this.read(`voices/${id}.extra.bin`), this.readings[accent]])
    const feeds = {}
    const numbers = new Float32Array(extra)
    let at = 0
    for (const { name, dims } of voiceInputs) {
      const size = dims.reduce((all, n) => all * n, 1)
      feeds[name] = new ort.Tensor('float32', numbers.slice(at, at + size), dims)
      at += size
    }
    // As the library keeps a voice, which it would otherwise look for by an address of its own.
    this.tts._voice[id] = Promise.resolve({ meta, style: new Float32Array(style), feeds, fe })
    return fe
  }

  // say speaks a text, sentence by sentence: {samples (floats), marks: [{at, end, from, to, guess}]}. A mark is a word as it
  // was written, from character `at` to `end` of the text, said from second `from` to `to` of the sentence's sound. own has
  // the words that the project says its own way.
  async *say(written, id, own = {}) {
    const fe = await this.sheet(id)
    fe.own = sayAs({ ...USUAL, ...own })
    const { session } = this.tts
    // First how all of it is read, for each written word to find the sentence it is in.
    const read = fe.sentences(written)
    const spoken = read.flatMap((sentence, s) => sentence.split(/\s+/).filter(Boolean).map((word) => ({ word, s })))
    const words = align(written, spoken.map(({ word }) => word), fe.said)
    let [s, prev] = [-1, null]
    let one = null
    const whole = () => {
      const from = spoken.findIndex((word) => word.s === s)
      const times = timesOf(read[s], one.pieces, fe)
      const marks = []
      for (const { at, end, first, last } of words) {
        if (first < from) continue
        const heard = times.slice(first - from, last + 1 - from).filter(Boolean)
        if (!heard.length) continue
        const text = written.slice(at, end)
        const guess = !isAddress(text) && fe.own(text) === plain(text) && heard.some(({ word }) => word.split('-').some((part) => fe.guesses.has(letters(part))))
        marks.push({ at, end, from: heard[0].from, to: heard.at(-1).to, ...(guess && { guess }) })
      }
      return { samples: joined(one.sounds, s < read.length - 1 ? GAP * RATE : 0), marks }
    }
    for await (const part of this.tts._parts(written, id)) {
      // A very long sentence comes in more than one part, and only its first begins with its first word.
      if (prev !== part.text || part.feeds.widx.data[0] === 0n) {
        if (one) yield whole()
        s = read.indexOf(part.text, s + 1)
        one = { sounds: [], pieces: [], length: 0 }
        prev = part.text
      }
      const out = await session.run(part.feeds)
      const samples = out[session.outputNames[0]].data
      const ids = Array.from(part.feeds.input_ids.data, Number)
      let at = one.length
      let piece = null
      out[LENGTHS].data.forEach((frames, i) => {
        const [from, to] = [at / RATE, (at + frames * FRAME) / RATE]
        at += frames * FRAME
        if (ids[i] === END) return
        if (!piece || ids[i] === SPACE) one.pieces.push((piece = { from: ids[i] === SPACE ? to : from, to }))
        else piece.to = to
      })
      one.sounds.push(samples)
      one.length += samples.length
    }
    if (one) yield whole()
  }

  // reads answers how a text is read out: its sentences in plain words, and those of the written words that it guessed.
  async reads(written, id, own = {}) {
    const fe = await this.sheet(id)
    fe.own = sayAs({ ...USUAL, ...own })
    const guessed = new Set()
    for (const word of plain(written).split(/\s+/)) {
      if (!letters(word) || isAddress(word) || fe.own(word) !== word) continue
      const said = fe.said(word).split(/[\s-]+/)
      fe.ipa(said.join(' '))
      if (said.some((part) => fe.guesses.has(letters(part)))) guessed.add(word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    }
    return { text: fe.sentences(written).join(' '), guessed: [...guessed] }
  }
}

// timesOf answers when each word of a sentence is said, {word, from, to}, by when each piece of its sounds is.
function timesOf(sentence, pieces, fe) {
  const cut = (sounds) => sounds.split(' ').filter(Boolean)
  const names = sentence.split(/\s+/).filter(Boolean)
  const times = []
  wordsOf(cut(fe.ipa(sentence)), names.map((name) => cut(fe.ipa(name)))).forEach((words, i) => {
    const piece = pieces[i]
    if (!piece) return
    for (const { word, from, to } of words) {
      const [start, end] = [from, to].map((part) => piece.from + (piece.to - piece.from) * part)
      times[word] ??= { word: names[word], from: start, to: end }
      times[word].to = end
    }
  })
  return times
}

function joined(sounds, silence) {
  const all = new Float32Array(sounds.reduce((n, one) => n + one.length, 0) + Math.round(silence))
  let at = 0
  for (const one of sounds) {
    all.set(one, at)
    at += one.length
  }
  return all
}
