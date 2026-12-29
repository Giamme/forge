// about.js: the model that speaks, as the manifest has it, and what is true of its sound.
export const MODEL = 'kale'
export const RATE = 24000 // samples a second

export const FILES = {
  engine: 'ort-wasm-simd-threaded.wasm',
  graph: 'kale-tts-1-tiny.onnx',
  voices: 'voices.json',
  letters: 'tokenizer.json',
  words: 'ettin-tokenizer.json',
}
